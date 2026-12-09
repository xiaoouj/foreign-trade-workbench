/**
 * 外贸助手 · WhatsApp Web 网页内嵌抽屉（兼容 PWA / Web 应用独立窗口）
 * 说明：
 * - 当 WhatsApp Web 作为 Chrome/Edge Web 应用（PWA 独立窗口）打开时，浏览器原生 sidePanel 无法加载；
 * - 本脚本在网页右侧注入可折叠、可调宽的抽屉（承载同一套 sidepanel.html），
 *   并在宽屏下自动让出右侧空间，不遮挡发送按钮与聊天气泡；
 * - 与 content.js（翻译条中的「工作台」按钮）双向联动，也支持右侧边缘快捷句柄和切换会话自动刷新。
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  if (window.__WA_WORKBENCH_DRAWER_INIT__) return;
  window.__WA_WORKBENCH_DRAWER_INIT__ = true;

  var EXT_ORIGIN = '';
  try { EXT_ORIGIN = chrome.runtime.getURL('').replace(/\/$/, ''); } catch (e) {}

  var DEFAULT_WIDTH = 390;
  var MIN_WIDTH = 320;
  var MAX_WIDTH = 560;
  var PUSH_BREAKPOINT = 960;

  var isOpen = false;
  var drawerWidth = DEFAULT_WIDTH;
  var iframeLoaded = false;
  var lastChatSig = '';
  var watchTimer = null;

  // 注入布局样式（宽屏展开时让 WhatsApp #app 自动收缩，不遮挡消息与发送键）
  var layoutStyle = document.createElement('style');
  layoutStyle.id = 'wa-crm-drawer-layout-style';
  layoutStyle.textContent =
    'body.wa-crm-drawer-push #app {' +
    '  width: calc(100% - var(--wa-crm-drawer-w, 390px)) !important;' +
    '  max-width: calc(100% - var(--wa-crm-drawer-w, 390px)) !important;' +
    '  transition: width 0.16s ease;' +
    '}';
  (document.head || document.documentElement).appendChild(layoutStyle);

  // 使用 data-wa-translate 标记，避免触发 content.js 的 MutationObserver 重扫描
  var host = document.createElement('div');
  host.dataset.waTranslate = 'drawer';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483640;';
  var shadow = host.attachShadow({ mode: 'closed' });

  var style = document.createElement('style');
  style.textContent = `
    * { box-sizing: border-box; }
    .edge-tab {
      position: fixed;
      top: 50%;
      right: 0;
      transform: translateY(-50%);
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      width: 28px;
      padding: 12px 4px;
      border: 1px solid rgba(0, 168, 132, 0.28);
      border-right: none;
      border-radius: 10px 0 0 10px;
      background: rgba(255, 255, 255, 0.92);
      color: #008f72;
      font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif;
      writing-mode: vertical-rl;
      letter-spacing: 2px;
      cursor: pointer;
      box-shadow: -2px 4px 14px rgba(17, 27, 33, 0.12);
      opacity: 0.86;
      transition: opacity 0.15s ease, width 0.15s ease, background 0.15s ease;
    }
    .edge-tab:hover {
      opacity: 1;
      width: 32px;
      background: #e7f6f1;
    }
    .edge-tab.hidden { display: none; }
    .drawer {
      position: fixed;
      top: 0;
      right: 0;
      height: 100vh;
      width: 390px;
      max-width: 92vw;
      pointer-events: auto;
      background: #f0f2f5;
      border-left: 1px solid rgba(17, 27, 33, 0.12);
      box-shadow: -6px 0 24px rgba(17, 27, 33, 0.14);
      display: flex;
      flex-direction: row;
      transform: translateX(0);
      transition: transform 0.18s ease;
    }
    .drawer.closed {
      transform: translateX(100%);
      pointer-events: none;
      box-shadow: none;
    }
    .resizer {
      width: 5px;
      flex: 0 0 5px;
      cursor: col-resize;
      background: transparent;
      transition: background 0.15s ease;
    }
    .resizer:hover, .resizer.dragging {
      background: rgba(0, 168, 132, 0.45);
    }
    iframe {
      flex: 1;
      width: 100%;
      height: 100%;
      border: none;
      background: #f0f2f5;
      display: block;
    }
    .drag-shield {
      position: fixed;
      inset: 0;
      z-index: 10;
      cursor: col-resize;
      pointer-events: auto;
    }
    .drag-shield.hidden { display: none; }
  `;

  var edgeTab = document.createElement('button');
  edgeTab.type = 'button';
  edgeTab.className = 'edge-tab';
  edgeTab.textContent = '工作台';
  edgeTab.title = '打开外贸人工作台同步抽屉（适配 Web 应用窗口）';

  var drawer = document.createElement('aside');
  drawer.className = 'drawer closed';

  var resizer = document.createElement('div');
  resizer.className = 'resizer';
  resizer.title = '拖动调整抽屉宽度';

  var iframe = document.createElement('iframe');
  iframe.setAttribute('allow', 'clipboard-write');
  iframe.title = '外贸助手 · 工作台同步';

  var dragShield = document.createElement('div');
  dragShield.className = 'drag-shield hidden';

  drawer.append(resizer, iframe);
  shadow.append(style, edgeTab, drawer, dragShield);

  function mountHost() {
    if (!host.isConnected && document.documentElement) {
      document.documentElement.appendChild(host);
    }
  }
  mountHost();

  function clampWidth(w) {
    var n = Number(w) || DEFAULT_WIDTH;
    var maxAllowed = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 360));
    return Math.max(MIN_WIDTH, Math.min(maxAllowed, Math.round(n)));
  }

  function applyLayout() {
    var w = clampWidth(drawerWidth);
    drawer.style.width = w + 'px';
    document.documentElement.style.setProperty('--wa-crm-drawer-w', w + 'px');
    var shouldPush = isOpen && window.innerWidth >= PUSH_BREAKPOINT;
    if (document.body) {
      document.body.classList.toggle('wa-crm-drawer-push', shouldPush);
    }
  }

  function ensureIframe() {
    if (iframeLoaded) return;
    iframeLoaded = true;
    iframe.src = chrome.runtime.getURL('sidepanel.html') + '?embedded=1&channel=whatsapp';
  }

  function notifyToggleState() {
    try {
      window.dispatchEvent(new CustomEvent('wa-workbench-state', { detail: { open: isOpen } }));
    } catch (e) {}
  }

  function currentChatSignature() {
    var reader = window.__WA_CHAT_READER__;
    if (!reader || typeof reader.getChatSignature !== 'function') return '';
    try { return reader.getChatSignature() || ''; } catch (e) { return ''; }
  }

  function postToFrame(payload) {
    if (!iframeLoaded || !iframe.contentWindow || !EXT_ORIGIN) return;
    try {
      iframe.contentWindow.postMessage(payload, EXT_ORIGIN);
    } catch (e) {}
  }

  function startChatWatch() {
    if (watchTimer) return;
    lastChatSig = currentChatSignature();
    watchTimer = setInterval(function () {
      if (!isOpen) return;
      var sig = currentChatSignature();
      if (sig && sig !== lastChatSig) {
        lastChatSig = sig;
        postToFrame({ source: 'wa-drawer-host', type: 'WA_CHAT_CHANGED', chatSig: sig });
      }
    }, 900);
  }

  function stopChatWatch() {
    if (watchTimer) {
      clearInterval(watchTimer);
      watchTimer = null;
    }
  }

  function setOpen(next) {
    mountHost();
    isOpen = !!next;
    if (isOpen) {
      ensureIframe();
      drawer.classList.remove('closed');
      edgeTab.classList.add('hidden');
      applyLayout();
      startChatWatch();
      // 打开时触发一次最新会话读取
      setTimeout(function () {
        if (isOpen) postToFrame({ source: 'wa-drawer-host', type: 'WA_DRAWER_OPENED' });
      }, 120);
    } else {
      drawer.classList.add('closed');
      edgeTab.classList.remove('hidden');
      applyLayout();
      stopChatWatch();
    }
    notifyToggleState();
  }

  edgeTab.addEventListener('click', function () { setOpen(true); });

  // 拖拽调整抽屉宽度
  var dragging = false;
  resizer.addEventListener('mousedown', function (e) {
    e.preventDefault();
    dragging = true;
    resizer.classList.add('dragging');
    dragShield.classList.remove('hidden');
  });
  window.addEventListener('mousemove', function (e) {
    if (!dragging) return;
    drawerWidth = clampWidth(window.innerWidth - e.clientX);
    applyLayout();
  });
  window.addEventListener('mouseup', function () {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove('dragging');
    dragShield.classList.add('hidden');
    try { chrome.storage.local.set({ waDrawerWidth: drawerWidth }); } catch (e) {}
  });
  window.addEventListener('resize', function () {
    if (isOpen) applyLayout();
  });

  // 与 content.js（翻译条「工作台」按钮）联动
  window.addEventListener('wa-workbench-toggle', function () {
    setOpen(!isOpen);
  });
  window.addEventListener('wa-workbench-query', function () {
    notifyToggleState();
  });

  // 接收来自扩展后台（如 Web 应用中点击扩展图标兜底）的切换指令
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || !msg.type) return;
      if (msg.type === 'WA_DRAWER_TOGGLE') {
        setOpen(!isOpen);
        sendResponse({ ok: true, open: isOpen });
        return true;
      }
      if (msg.type === 'WA_DRAWER_OPEN') {
        setOpen(true);
        sendResponse({ ok: true, open: true });
        return true;
      }
    });
  } catch (e) {}

  // 与内嵌 sidepanel.html 通信（仅接受本扩展 origin + 当前 iframe 来源）
  window.addEventListener('message', function (event) {
    if (!iframeLoaded || event.source !== iframe.contentWindow) return;
    if (EXT_ORIGIN && event.origin !== EXT_ORIGIN) return;
    var msg = event.data;
    if (!msg || msg.source !== 'wa-drawer-frame') return;

    if (msg.type === 'WA_DRAWER_CLOSE') {
      setOpen(false);
      return;
    }

    var reader = window.__WA_CHAT_READER__;
    if (msg.type === 'WA_CS_READ') {
      var res;
      try {
        res = reader && typeof reader.buildResult === 'function'
          ? reader.buildResult()
          : { ok: false, error: 'reader-not-loaded', hint: '请刷新 WhatsApp Web 页面后重试' };
      } catch (err) {
        res = { ok: false, error: err && err.message ? err.message : 'read-failed' };
      }
      postToFrame({ source: 'wa-drawer-host', type: 'WA_FRAME_REPLY', reqId: msg.reqId, payload: res });
      return;
    }

    if (msg.type === 'WA_CS_DIAGNOSE') {
      var diag;
      try {
        diag = reader && typeof reader.diagnose === 'function'
          ? reader.diagnose()
          : { error: 'reader-not-loaded' };
      } catch (err) {
        diag = { error: err && err.message ? err.message : 'diagnose-failed' };
      }
      postToFrame({ source: 'wa-drawer-host', type: 'WA_FRAME_REPLY', reqId: msg.reqId, payload: diag });
    }
  });

  // 恢复上次记住的抽屉宽度
  try {
    chrome.storage.local.get(['waDrawerWidth'], function (res) {
      if (res && typeof res.waDrawerWidth === 'number') {
        drawerWidth = clampWidth(res.waDrawerWidth);
        if (isOpen) applyLayout();
      }
    });
  } catch (e) {}
})();
