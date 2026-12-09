(function () {
  "use strict";
  const LANGS = {
    zh: "中文",
    en: "英语",
    es: "西班牙语",
    pt: "葡萄牙语",
    fr: "法语",
    de: "德语",
    ru: "俄语",
    ar: "阿拉伯语",
    ja: "日语",
    ko: "韩语",
    nl: "荷兰语"
  };
  const isValidLang = (g) => typeof g === "string" && Object.hasOwn(LANGS, g);

  class DOMAdapter {
    snapshot() {
      const main = document.querySelector("#main");
      const editor = main?.querySelector('footer [contenteditable="true"][role="textbox"]');
      const identity = editor?.getAttribute("aria-label");
      if (!main || !editor || !identity) return null;
      const headerTitle =
        main.querySelector('header [data-testid="conversation-info-header-chat-title"]')?.textContent?.trim() ||
        main.querySelector('header span[dir="auto"][title]')?.getAttribute("title")?.trim() ||
        main.querySelector('header span[dir="auto"]')?.textContent?.trim() ||
        identity;
      return { main, editor, identity, chatName: headerTitle };
    }

    extractChatId(main, fallback) {
      const idEl = main.querySelector('[data-id*="@"]');
      const raw = idEl?.getAttribute("data-id") ?? "";
      const match = raw.match(/^(?:true|false)_([^_]+)_/);
      return match ? match[1] : fallback;
    }

    text(el) {
      return (el.innerText ?? el.textContent ?? "").replace(/\u200b/g, "").trim();
    }

    incoming(main, includeOutgoing = false) {
      const rows = [...main.querySelectorAll('[data-testid^="conv-msg-"]')];
      const getSig = (row) => {
        const containerParent = row.querySelector('[data-testid="msg-container"]')?.parentElement;
        if (!containerParent || !row.contains(containerParent)) return null;
        const style = getComputedStyle(containerParent);
        return style.display !== "flex" ||
          !["column", "column-reverse"].includes(style.flexDirection) ||
          !["flex-start", "flex-end"].includes(style.alignItems)
          ? null
          : JSON.stringify([style.alignItems, style.direction, style.flexDirection]);
      };
      const getDataId = (row) => {
        const idEl = row.hasAttribute("data-id")
          ? row
          : (row.querySelector("[data-id]") ?? row.closest("[data-id]"));
        return idEl?.getAttribute("data-id") ?? "";
      };
      const detectDir = (row) => {
        if (row.querySelector('[data-icon="tail-out"]')) return "out";
        if (row.querySelector('[data-icon="tail-in"]')) return "in";
        if (row.matches(".message-out") || row.querySelector(".message-out") || row.closest(".message-out")) {
          return "out";
        }
        if (row.matches(".message-in") || row.querySelector(".message-in") || row.closest(".message-in")) {
          return "in";
        }
        const did = getDataId(row);
        if (did.startsWith("true_")) return "out";
        if (did.startsWith("false_")) return "in";
        return null;
      };

      const inSigs = new Set();
      const outSigs = new Set();
      for (const row of rows) {
        const sig = getSig(row);
        if (!sig) continue;
        const dir = detectDir(row);
        if (dir === "in") inSigs.add(sig);
        else if (dir === "out") outSigs.add(sig);
      }

      return rows
        .map((row) => {
          if (row.closest("[data-wa-translate]")) return null;
          let dir = detectDir(row);
          if (!dir) {
            const sig = getSig(row);
            if (sig) {
              if (inSigs.has(sig) && !outSigs.has(sig)) dir = "in";
              else if (outSigs.has(sig) && !inSigs.has(sig)) dir = "out";
            }
          }
          if (dir === "out" && !includeOutgoing) return null;
          if (!dir && !includeOutgoing) return null;

          const textEl = [...row.querySelectorAll('[data-testid="selectable-text"], .selectable-text')].find(
            (el) =>
              !el.closest('[data-testid="quoted-message"]') &&
              !el.closest("[data-wa-translate]") &&
              el.tagName !== "IMG"
          );
          const mount = textEl?.closest("[data-pre-plain-text]") ?? textEl?.parentElement;
          const text = (textEl?.innerText ?? textEl?.textContent ?? "").trim();
          if (!text) return null;

          const prePlain = mount?.getAttribute?.("data-pre-plain-text") ?? "";
          const metaMatch = prePlain.match(/^\[([^\]]+)\]\s*(.*?):\s*$/);
          const timestamp = metaMatch ? metaMatch[1].trim() : "";
          const sender = metaMatch ? metaMatch[2].trim() : "";
          const dataId = getDataId(row);
          const msgId = dataId || `${dir}:${timestamp}:${sender}:${text.slice(0, 80)}`;

          return { row, mount, outgoing: dir === "out", text, msgId, sender, timestamp };
        })
        .filter(Boolean);
    }

    async fill(snap, expectedSource, replacement) {
      const stillSame = () => {
        const cur = this.snapshot();
        return !!cur && cur.editor === snap.editor && cur.identity === snap.identity;
      };
      if (!stillSame() || this.text(snap.editor) !== expectedSource) return false;
      const editor = snap.editor;
      const selectAll = () => {
        editor.focus({ preventScroll: true });
        const sel = window.getSelection();
        if (!sel) return false;
        const range = document.createRange();
        range.selectNodeContents(editor);
        sel.removeAllRanges();
        sel.addRange(range);
        return true;
      };
      const wait = () => new Promise((resolve) => setTimeout(resolve, 32));
      if (!selectAll()) return false;
      try {
        document.execCommand("insertText", false, replacement);
      } catch {}
      if ((await wait(), !stillSame())) return false;
      if (this.text(editor) === replacement.trim()) return true;
      if (this.text(editor) !== expectedSource || !selectAll()) return false;
      try {
        const dt = new DataTransfer();
        dt.setData("text/plain", replacement);
        editor.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
            composed: true
          })
        );
      } catch {
        return false;
      }
      await wait();
      return stillSame() && this.text(editor) === replacement.trim();
    }
  }

  const MOCK_DICT = {
    你好: "Hello.",
    谢谢: "Thank you.",
    "请问价格是多少？": "What is the price?",
    hello: "你好",
    "thank you": "谢谢",
    yes: "是的",
    orange: "橙色",
    "just orange": "只要橙色"
  };

  class MockProvider {
    id = "mock-v1";
    async translate(text, direction, signal) {
      signal.throwIfAborted();
      const target = direction.split("-")[1];
      return (
        ((target === "en" && /[\u3400-\u9fff]/.test(text)) ||
        (target === "zh" && !/[\u3400-\u9fff]/.test(text))
          ? MOCK_DICT[text.trim().toLowerCase()]
          : undefined) ?? "[MOCK " + LANGS[target] + "预览] " + text
      );
    }
  }

  class TranslationService {
    constructor(provider, timeoutMs = 5000, capacity = 100) {
      this.provider = provider;
      this.timeoutMs = timeoutMs;
      this.capacity = capacity;
    }
    cache = new Map();
    clear() {
      this.cache.clear();
    }
    async translate(text, direction, signal) {
      signal.throwIfAborted();
      if (text.length > 5000) throw new Error("文本超过 5000 字限制");
      const key = JSON.stringify([this.provider.id, direction, text]);
      const cached = this.cache.get(key);
      if (cached !== undefined) return cached;
      for (let attempt = 0; attempt < 2; attempt++) {
        const ctrl = new AbortController();
        let timer;
        const onAbort = () => ctrl.abort(signal.reason);
        signal.addEventListener("abort", onAbort, { once: true });
        try {
          const result = await Promise.race([
            this.provider.translate(text, direction, ctrl.signal),
            new Promise((_, reject) => {
              ctrl.signal.addEventListener(
                "abort",
                () => reject(ctrl.signal.reason ?? new Error("请求取消")),
                { once: true }
              );
              timer = setTimeout(() => ctrl.abort(new Error("翻译超时")), this.timeoutMs);
            })
          ]);
          signal.throwIfAborted();
          if (typeof result !== "string" || result.length > 20000) throw new Error("译文格式无效");
          this.cache.set(key, result);
          if (this.cache.size > this.capacity) {
            this.cache.delete(this.cache.keys().next().value);
          }
          return result;
        } catch (err) {
          if (signal.aborted || attempt === 1) throw err;
        } finally {
          clearTimeout(timer);
          signal.removeEventListener("abort", onAbort);
          ctrl.abort();
        }
      }
      throw new Error("翻译失败");
    }
  }

  class DraftScheduler {
    constructor(service) {
      this.service = service;
    }
    version = 0;
    timer;
    request;
    cancel() {
      this.version++;
      clearTimeout(this.timer);
      this.request?.abort();
    }
    schedule(text, onSuccess, onError, direction = "zh-en") {
      this.cancel();
      const ver = this.version;
      this.timer = setTimeout(async () => {
        const ctrl = (this.request = new AbortController());
        try {
          const res = await this.service.translate(text, direction, ctrl.signal);
          if (ver === this.version) onSuccess(res);
        } catch {
          if (ver === this.version && !ctrl.signal.aborted) onError();
        }
      }, 500);
    }
  }

  class BailianProvider {
    id = "bailian-server-v1";
    translate(text, direction, signal) {
      signal.throwIfAborted();
      const id = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        const onAbort = () => {
          chrome.runtime.sendMessage({ type: "wa-cancel", id }).catch(() => {});
          reject(signal.reason);
        };
        signal.addEventListener("abort", onAbort, { once: true });
        chrome.runtime
          .sendMessage({ type: "wa-translate", id, text, direction })
          .then((res) => {
            if (signal.aborted) return;
            if (res?.error || typeof res?.translation !== "string") {
              reject(new Error(res?.error ?? "翻译失败"));
            } else {
              resolve(res.translation);
            }
          }, reject)
          .finally(() => signal.removeEventListener("abort", onAbort));
      });
    }
  }

  async function init() {
    const hasExt = typeof chrome !== "undefined" && !!chrome.runtime?.id;
    const config = hasExt ? await chrome.runtime.sendMessage({ type: "wa-config" }) : {};
    const isBailian = true;
    let incomingLang = isValidLang(config?.incomingLanguage) ? config.incomingLanguage : "zh";
    let outgoingLang = isValidLang(config?.outgoingLanguage) ? config.outgoingLanguage : "en";

    const dom = new DOMAdapter();
    const service = new TranslationService(isBailian ? new BailianProvider() : new MockProvider(), 15000);
    const scheduler = new DraftScheduler(service);

    let activeSnap = null;
    let activeChatKey = "";
    let activeChatName = "";
    let memoryEnabled = false;
    let memoryErrorNotifiedChat = "";
    let memoryFlushTimer = null;
    let pendingMemoryMap = new Map();
    let sentMemoryIds = new Set();
    let translationByMsgId = new Map();
    let epoch = 0;
    let composing = false;
    let enabled = true;
    let filling = false;
    let scanController = new AbortController();
    let seenRows = new WeakMap();
    let draftResult = null;
    let toastTimer = null;

    const host = document.createElement("div");
    host.dataset.waTranslate = "panel";
    const syncTheme = () => {
      const dark = document.body.classList.contains("dark");
      host.dataset.theme = dark ? "dark" : "light";
    };
    syncTheme();

    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      :host {
        display: block;
        --wa-bar-bg: #f0f2f5;
        --wa-bar-border: rgba(11, 20, 26, 0.08);
        --wa-surface: #ffffff;
        --wa-surface-hover: #e9edef;
        --wa-surface-border: rgba(11, 20, 26, 0.1);
        --wa-text: #111b21;
        --wa-muted: #54656f;
        --wa-accent: #00a884;
        --wa-accent-hover: #008f72;
        --wa-accent-soft: rgba(0, 168, 132, 0.12);
        --wa-danger: #c62828;
      }
      :host([data-theme="dark"]) {
        --wa-bar-bg: #202c33;
        --wa-bar-border: rgba(255, 255, 255, 0.08);
        --wa-surface: #2a3942;
        --wa-surface-hover: #374852;
        --wa-surface-border: rgba(255, 255, 255, 0.08);
        --wa-text: #e9edef;
        --wa-muted: #8696a0;
        --wa-accent: #00a884;
        --wa-accent-hover: #06cf9c;
        --wa-accent-soft: rgba(0, 168, 132, 0.18);
        --wa-danger: #f28b82;
      }
      * { box-sizing: border-box; }
      section {
        font: 12.5px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        background: var(--wa-bar-bg);
        color: var(--wa-text);
        padding: 6px 16px;
        border-top: 1px solid var(--wa-bar-border);
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        min-height: 28px;
      }
      .group {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .status-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 26px;
        padding: 0 10px;
        border-radius: 999px;
        border: 1px solid var(--wa-surface-border);
        background: var(--wa-surface);
        color: var(--wa-text);
        font: inherit;
        font-weight: 500;
        cursor: pointer;
        transition: background .15s ease, border-color .15s ease, color .15s ease;
      }
      .status-btn:hover { background: var(--wa-surface-hover); }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--wa-accent);
        flex-shrink: 0;
      }
      .status-btn[data-paused="true"] { color: var(--wa-muted); }
      .status-btn[data-paused="true"] .dot { background: var(--wa-muted); }
      .memory-btn[data-active="true"] {
        border-color: rgba(0, 168, 132, 0.45);
        background: var(--wa-accent-soft);
        color: var(--wa-text);
      }
      .memory-btn[data-active="false"] { color: var(--wa-muted); }
      .memory-btn[data-active="false"] .dot {
        background: transparent;
        border: 1.5px solid var(--wa-muted);
      }
      label {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: var(--wa-muted);
        font-size: 12px;
      }
      select {
        font: 12px/1.2 inherit;
        height: 26px;
        padding: 0 8px;
        border: 1px solid var(--wa-surface-border);
        border-radius: 999px;
        background: var(--wa-surface);
        color: var(--wa-text);
        cursor: pointer;
        outline: none;
        transition: background .15s ease, border-color .15s ease;
      }
      select:hover { background: var(--wa-surface-hover); }
      select:focus { border-color: var(--wa-accent); }
      .btn {
        height: 26px;
        padding: 0 12px;
        border-radius: 999px;
        font: 12px/1 inherit;
        font-weight: 500;
        cursor: pointer;
        transition: background .15s ease, opacity .15s ease;
      }
      .btn-secondary {
        border: 1px solid var(--wa-surface-border);
        background: var(--wa-surface);
        color: var(--wa-text);
      }
      .btn-secondary:hover:not(:disabled) { background: var(--wa-surface-hover); }
      .btn-secondary[data-active="true"] {
        border-color: rgba(0, 168, 132, 0.55);
        background: var(--wa-accent-soft);
        color: var(--wa-accent);
      }
      .btn-primary {
        border: none;
        background: var(--wa-accent);
        color: #ffffff;
      }
      .btn-primary:hover:not(:disabled) { background: var(--wa-accent-hover); }
      .btn:disabled {
        opacity: 0.38;
        cursor: default;
      }
      .preview {
        margin: 6px 0 2px;
        padding: 7px 12px;
        border-radius: 8px;
        background: var(--wa-surface);
        border: 1px solid var(--wa-surface-border);
        color: var(--wa-text);
        font-size: 13.5px;
        line-height: 1.45;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        max-height: 108px;
        overflow: auto;
        user-select: text;
      }
      .preview[hidden] { display: none; }
      .preview[data-tone="muted"] {
        background: transparent;
        border-color: transparent;
        padding: 2px 2px 0;
        font-size: 12px;
        color: var(--wa-muted);
      }
      .preview[data-tone="error"] {
        background: transparent;
        border-color: transparent;
        padding: 2px 2px 0;
        font-size: 12px;
        color: var(--wa-danger);
      }
      .suggest-panel {
        margin: 6px 0 2px;
        padding: 8px 10px;
        border-radius: 10px;
        background: var(--wa-surface);
        border: 1px solid var(--wa-surface-border);
      }
      .suggest-panel[hidden] { display: none; }
      .suggest-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
        font-size: 12px;
        color: var(--wa-muted);
      }
      .suggest-head-left {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-weight: 600;
        color: var(--wa-text);
      }
      .suggest-badge {
        font-size: 11px;
        font-weight: 500;
        padding: 1px 6px;
        border-radius: 999px;
        background: var(--wa-accent-soft);
        color: var(--wa-accent);
      }
      .suggest-actions {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .suggest-link {
        border: none;
        background: transparent;
        color: var(--wa-muted);
        font: 12px/1 inherit;
        cursor: pointer;
        padding: 2px 6px;
        border-radius: 6px;
      }
      .suggest-link:hover { background: var(--wa-surface-hover); color: var(--wa-text); }
      .suggest-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 210px;
        overflow: auto;
      }
      .suggest-item {
        padding: 7px 10px;
        border-radius: 8px;
        border: 1px solid var(--wa-surface-border);
        background: var(--wa-bar-bg);
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .suggest-item-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .suggest-tag {
        font-size: 11px;
        font-weight: 600;
        color: var(--wa-accent);
      }
      .suggest-text {
        font-size: 13px;
        line-height: 1.4;
        color: var(--wa-text);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        user-select: text;
      }
      .suggest-zh {
        font-size: 12px;
        line-height: 1.35;
        color: var(--wa-muted);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
    `;

    const section = document.createElement("section");
    const header = document.createElement("header");
    const leftGroup = document.createElement("div");
    leftGroup.className = "group";
    const rightGroup = document.createElement("div");
    rightGroup.className = "group";

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "status-btn";
    const statusDot = document.createElement("span");
    statusDot.className = "dot";
    const statusText = document.createElement("span");
    toggleBtn.append(statusDot, statusText);

    function updateToggleUI() {
      toggleBtn.dataset.paused = enabled ? "false" : "true";
      statusText.textContent = enabled ? "实时翻译" : "已暂停";
      toggleBtn.title = enabled ? "点击暂停翻译" : "点击启用翻译";
    }
    updateToggleUI();

    const memoryBtn = document.createElement("button");
    memoryBtn.type = "button";
    memoryBtn.className = "status-btn memory-btn";
    const memoryDot = document.createElement("span");
    memoryDot.className = "dot";
    const memoryText = document.createElement("span");
    memoryBtn.append(memoryDot, memoryText);

    function updateMemoryUI() {
      memoryBtn.dataset.active = memoryEnabled ? "true" : "false";
      memoryText.textContent = "本地记忆";
      memoryBtn.title = memoryEnabled
        ? "当前会话已开启 本地记忆（点击关闭）"
        : "开启后将本会话聊天增量保存在本地浏览器（默认关闭）";
    }
    updateMemoryUI();

    const drawerBtn = document.createElement("button");
    drawerBtn.className = "btn btn-secondary";
    drawerBtn.type = "button";
    drawerBtn.textContent = "工作台";
    drawerBtn.title = "打开/收起右侧工作台同步抽屉（兼容 Web 应用窗口）";
    drawerBtn.addEventListener("click", () => {
      window.dispatchEvent(new CustomEvent("wa-workbench-toggle"));
    });
    window.addEventListener("wa-workbench-state", (e) => {
      const open = !!(e && e.detail && e.detail.open);
      drawerBtn.dataset.active = open ? "true" : "false";
      drawerBtn.textContent = open ? "收起工作台" : "工作台";
    });
    window.dispatchEvent(new CustomEvent("wa-workbench-query"));

    const suggestBtn = document.createElement("button");
    suggestBtn.className = "btn btn-secondary";
    suggestBtn.type = "button";
    suggestBtn.textContent = "✨ 建议回复";
    suggestBtn.title = "结合本会话 本地记忆与最近聊天生成 3 条双语回复建议";

    const fillBtn = document.createElement("button");
    fillBtn.className = "btn btn-primary";
    fillBtn.textContent = "填入";
    fillBtn.disabled = true;
    fillBtn.type = "button";
    fillBtn.addEventListener("mousedown", (e) => e.preventDefault());

    const copyBtn = document.createElement("button");
    copyBtn.className = "btn btn-secondary";
    copyBtn.type = "button";
    copyBtn.textContent = "复制";
    copyBtn.disabled = true;

    function createLangSelect(shortLabel, fullLabel, initial) {
      const label = document.createElement("label");
      label.title = fullLabel;
      label.append(shortLabel);
      const select = document.createElement("select");
      select.setAttribute("aria-label", fullLabel);
      for (const [code, name] of Object.entries(LANGS)) {
        if (code === "nl" && fullLabel === "收到消息译成") continue;
        const opt = document.createElement("option");
        opt.value = code;
        opt.textContent = name;
        select.append(opt);
      }
      select.value = initial;
      label.append(select);
      return { label, select };
    }

    const incomingSelect = createLangSelect("收", "收到消息译成", incomingLang);
    const outgoingSelect = createLangSelect("发", "中文草稿译成", outgoingLang);

    function updateButtons() {
      fillBtn.title = "填入" + LANGS[outgoingLang] + "译文（需手动点击发送）";
      copyBtn.title = "复制" + LANGS[outgoingLang] + "译文";
      suggestBtn.title = "结合本会话 本地记忆生成" + LANGS[outgoingLang] + "回复建议";
    }
    updateButtons();

    const suggestPanel = document.createElement("div");
    suggestPanel.className = "suggest-panel";
    suggestPanel.hidden = true;

    const preview = document.createElement("div");
    preview.className = "preview";
    preview.hidden = true;
    preview.setAttribute("aria-live", "polite");

    leftGroup.append(toggleBtn, memoryBtn, incomingSelect.label, outgoingSelect.label);
    rightGroup.append(drawerBtn, suggestBtn, copyBtn, fillBtn);
    header.append(leftGroup, rightGroup);
    section.append(header, suggestPanel, preview);
    shadow.append(style, section);

    function setPreview(msg, tone = "normal", autoHideMs = 0) {
      clearTimeout(toastTimer);
      toastTimer = null;
      if (!msg) {
        preview.textContent = "";
        preview.hidden = true;
        delete preview.dataset.tone;
        return;
      }
      preview.textContent = msg;
      preview.dataset.tone = tone;
      preview.hidden = false;
      if (autoHideMs > 0) {
        toastTimer = setTimeout(() => {
          if (!draftResult) setPreview("");
        }, autoHideMs);
      }
    }

    function resetDraft(msg = "", tone = "muted", autoHideMs = 0) {
      draftResult = null;
      fillBtn.disabled = true;
      copyBtn.disabled = true;
      scheduler.cancel();
      setPreview(msg, tone, autoHideMs);
    }

    function resetMemoryQueue() {
      clearTimeout(memoryFlushTimer);
      memoryFlushTimer = null;
      pendingMemoryMap.clear();
    }

    function scheduleMemoryFlush(curEpoch) {
      if (!hasExt || !memoryEnabled || !activeChatKey || pendingMemoryMap.size === 0) return;
      clearTimeout(memoryFlushTimer);
      memoryFlushTimer = setTimeout(async () => {
        memoryFlushTimer = null;
        if (curEpoch !== epoch || !memoryEnabled || !activeChatKey || pendingMemoryMap.size === 0) return;
        const batch = [...pendingMemoryMap.values()];
        pendingMemoryMap.clear();
        try {
          const res = await chrome.runtime.sendMessage({
            type: "wa-memory-ingest",
            chatId: activeChatKey,
            chatName: activeChatName,
            messages: batch
          });
          if (curEpoch !== epoch) return;
          if (res?.ok) {
            for (const m of batch) sentMemoryIds.add(m.msgId);
          } else if (res?.error && memoryErrorNotifiedChat !== activeChatKey) {
            memoryErrorNotifiedChat = activeChatKey;
            if (!draftResult) setPreview(res.error, "muted", 3000);
          }
        } catch {
          if (curEpoch === epoch && memoryErrorNotifiedChat !== activeChatKey) {
            memoryErrorNotifiedChat = activeChatKey;
          }
        }
      }, 2000);
    }

    function collectMemoryMessages(snap, curEpoch) {
      if (!memoryEnabled || !activeChatKey || curEpoch !== epoch) return;
      let added = false;
      for (const item of dom.incoming(snap.main, true)) {
        if (!item.msgId || sentMemoryIds.has(item.msgId)) continue;
        const translation = translationByMsgId.get(item.msgId) || "";
        const prev = pendingMemoryMap.get(item.msgId);
        if (!prev || (translation && !prev.translation)) {
          pendingMemoryMap.set(item.msgId, {
            msgId: item.msgId,
            direction: item.outgoing ? "out" : "in",
            sender: item.sender || (item.outgoing ? "我" : activeChatName),
            timestamp: item.timestamp,
            text: item.text,
            translation
          });
          added = true;
        }
      }
      if (added) scheduleMemoryFlush(curEpoch);
    }

    async function loadChatMemoryState(snap, curEpoch) {
      activeChatName = snap.chatName || snap.identity;
      activeChatKey = dom.extractChatId(snap.main, activeChatName);
      memoryEnabled = false;
      updateMemoryUI();
      if (!hasExt || !activeChatKey) return;
      try {
        const res = await chrome.runtime.sendMessage({ type: "wa-memory-get", chatKey: activeChatKey });
        if (curEpoch !== epoch) return;
        memoryEnabled = !!res?.enabled;
        updateMemoryUI();
        if (memoryEnabled) collectMemoryMessages(snap, curEpoch);
      } catch {}
    }

    let suggesting = false;

    function resetSuggestState() {
      suggesting = false;
      suggestBtn.disabled = false;
      suggestBtn.textContent = "✨ 建议回复";
    }

    function hideSuggestions() {
      suggestPanel.hidden = true;
      suggestPanel.textContent = "";
    }

    function renderSuggestions({ suggestions, hasMemory }) {
      suggestPanel.textContent = "";
      const validSuggestions = Array.isArray(suggestions)
        ? suggestions.filter((s) => s && typeof s.text === "string" && s.text.trim())
        : [];
      const head = document.createElement("div");
      head.className = "suggest-head";
      const headLeft = document.createElement("div");
      headLeft.className = "suggest-head-left";
      headLeft.append("AI 建议回复");
      if (hasMemory) {
        const badge = document.createElement("span");
        badge.className = "suggest-badge";
        badge.textContent = "已结合 本地记忆";
        headLeft.append(badge);
      }
      const headRight = document.createElement("div");
      headRight.className = "suggest-actions";
      const regenBtn = document.createElement("button");
      regenBtn.type = "button";
      regenBtn.className = "suggest-link";
      regenBtn.textContent = "换一批";
      regenBtn.onclick = () => requestSuggestions();
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "suggest-link";
      closeBtn.textContent = "✕";
      closeBtn.title = "收起建议回复";
      closeBtn.onclick = () => hideSuggestions();
      headRight.append(regenBtn, closeBtn);
      head.append(headLeft, headRight);

      const list = document.createElement("div");
      list.className = "suggest-list";
      if (!validSuggestions.length) {
        const empty = document.createElement("div");
        empty.className = "suggest-zh";
        empty.textContent = "暂未生成可用建议，请稍后重试。";
        list.append(empty);
      } else {
        for (const s of validSuggestions) {
          const item = document.createElement("div");
          item.className = "suggest-item";
          const top = document.createElement("div");
          top.className = "suggest-item-top";
          const tag = document.createElement("span");
          tag.className = "suggest-tag";
          tag.textContent = s.label || "推荐回复";
          const btns = document.createElement("div");
          btns.className = "suggest-actions";

          const itemCopy = document.createElement("button");
          itemCopy.type = "button";
          itemCopy.className = "btn btn-secondary";
          itemCopy.textContent = "复制";
          itemCopy.onclick = async () => {
            try {
              await navigator.clipboard.writeText(s.text);
              setPreview("已复制建议回复", "muted", 2000);
            } catch {
              setPreview("复制失败，请手动选中复制", "error", 2500);
            }
          };

          const itemFill = document.createElement("button");
          itemFill.type = "button";
          itemFill.className = "btn btn-primary";
          itemFill.textContent = "填入";
          itemFill.addEventListener("mousedown", (e) => e.preventDefault());
          itemFill.onclick = async () => {
            const snap = activeSnap;
            if (!snap || filling) return;
            filling = true;
            scheduler.cancel();
            try {
              const curText = dom.text(snap.editor);
              const ok = await dom.fill(snap, curText, s.text);
              if (ok) {
                hideSuggestions();
                resetDraft("已填入建议回复，检查后手动发送", "muted", 2500);
              } else {
                setPreview("未能自动填入，请点「复制」后粘贴", "error", 3000);
              }
            } finally {
              filling = false;
            }
          };

          btns.append(itemCopy, itemFill);
          top.append(tag, btns);

          const textEl = document.createElement("div");
          textEl.className = "suggest-text";
          textEl.textContent = s.text;

          item.append(top, textEl);
          if (s.translation) {
            const zhEl = document.createElement("div");
            zhEl.className = "suggest-zh";
            zhEl.textContent = s.translation;
            item.append(zhEl);
          }
          list.append(item);
        }
      }
      suggestPanel.append(head, list);
      suggestPanel.hidden = false;
    }

    async function requestSuggestions() {
      if (!activeSnap || !activeChatKey || suggesting) return;
      if (!hasExt) {
        setPreview("当前环境未连接扩展后端", "error", 2500);
        return;
      }
      const curEpoch = epoch;
      suggesting = true;
      suggestBtn.disabled = true;
      suggestBtn.textContent = "生成中…";
      const recentMessages = dom
        .incoming(activeSnap.main, true)
        .slice(-15)
        .map((item) => ({
          msgId: item.msgId,
          direction: item.outgoing ? "out" : "in",
          sender: item.sender || (item.outgoing ? "我" : activeChatName),
          timestamp: item.timestamp,
          text: item.text,
          translation: translationByMsgId.get(item.msgId) || ""
        }));
      try {
        const res = await chrome.runtime.sendMessage({
          type: "wa-memory-suggest",
          chatId: activeChatKey,
          chatName: activeChatName,
          recentMessages,
          targetLang: outgoingLang
        });
        if (curEpoch !== epoch) return;
        if (res?.ok) {
          renderSuggestions({ suggestions: res.suggestions || [], hasMemory: !!res.hasMemory });
        } else {
          setPreview(res?.error || "生成建议回复失败", "error", 3500);
        }
      } catch {
        if (curEpoch === epoch) setPreview("生成建议回复失败，请稍后重试", "error", 3500);
      } finally {
        if (curEpoch === epoch) resetSuggestState();
      }
    }

    suggestBtn.onclick = () => {
      if (!suggestPanel.hidden && !suggesting) {
        hideSuggestions();
        return;
      }
      requestSuggestions();
    };

    memoryBtn.onclick = async () => {
      if (!activeSnap || !activeChatKey) return;
      const next = !memoryEnabled;
      memoryEnabled = next;
      memoryErrorNotifiedChat = "";
      updateMemoryUI();
      if (!next) resetMemoryQueue();
      if (hasExt) {
        try {
          await chrome.runtime.sendMessage({
            type: "wa-memory-set",
            chatKey: activeChatKey,
            chatName: activeChatName,
            enabled: next
          });
        } catch {}
      }
      if (!draftResult) {
        setPreview(
          next ? "已开启本会话 本地记忆，将增量同步对话" : "已关闭本会话 本地记忆",
          "muted",
          2200
        );
      }
      if (next) collectMemoryMessages(activeSnap, epoch);
    };

    function onInput() {
      if (filling) return;
      resetDraft();
      if (!enabled || composing || !activeSnap) return;
      const source = dom.text(activeSnap.editor);
      const currentEpoch = epoch;
      if (/[\u3400-\u9fff]/.test(source)) {
        setPreview("正在翻译为" + LANGS[outgoingLang] + "…", "muted");
        scheduler.schedule(
          source,
          (translation) => {
            if (!activeSnap || currentEpoch !== epoch || composing || dom.text(activeSnap.editor) !== source) return;
            draftResult = { source, translation, epoch: currentEpoch };
            setPreview(translation, "normal");
            fillBtn.disabled = false;
            copyBtn.disabled = false;
          },
          () => {
            setPreview("翻译失败，修改输入后重试", "error");
          },
          `zh-${outgoingLang}`
        );
      }
    }

    function onCompositionStart() {
      composing = true;
      resetDraft("输入中…", "muted");
    }

    function onCompositionEnd() {
      composing = false;
      onInput();
    }

    function detachEditor() {
      if (activeSnap) {
        activeSnap.editor.removeEventListener("input", onInput);
        activeSnap.editor.removeEventListener("compositionstart", onCompositionStart);
        activeSnap.editor.removeEventListener("compositionend", onCompositionEnd);
      }
    }

    function clearTranslations() {
      document.querySelectorAll('[data-wa-translate="translation"]').forEach((el) => el.remove());
    }

    toggleBtn.onclick = () => {
      enabled = !enabled;
      updateToggleUI();
      scanController.abort();
      scanController = new AbortController();
      service.clear();
      seenRows = new WeakMap();
      clearTranslations();
      resetDraft(enabled ? "" : "已暂停翻译", "muted", enabled ? 0 : 2000);
      if (enabled) {
        onInput();
        sync();
      }
    };

    copyBtn.onclick = async () => {
      if (!draftResult) return;
      try {
        await navigator.clipboard.writeText(draftResult.translation);
        setPreview("已复制译文", "muted", 2000);
      } catch {
        setPreview(draftResult.translation + "\n复制未获允许，请手动选中复制。", "normal");
      }
    };

    fillBtn.onclick = async () => {
      const cur = draftResult;
      const snap = activeSnap;
      if (!cur || !snap || composing || filling || cur.epoch !== epoch) {
        setPreview("请等待译文生成后再填入", "muted", 2000);
        return;
      }
      filling = true;
      fillBtn.disabled = true;
      scheduler.cancel();
      setPreview("正在填入…", "muted");
      let ok = false;
      try {
        ok = await dom.fill(snap, cur.source, cur.translation);
      } catch {
        ok = false;
      } finally {
        filling = false;
      }
      if (cur.epoch === epoch) {
        if (ok) {
          resetDraft("已填入输入框，检查后手动发送", "muted", 2500);
        } else {
          draftResult = cur;
          copyBtn.disabled = false;
          fillBtn.disabled = dom.text(snap.editor) !== cur.source;
          setPreview(cur.translation + "\n未能自动填入，请点击「复制」后粘贴。", "normal");
        }
      }
    };

    function onLangChange() {
      incomingLang = incomingSelect.select.value;
      outgoingLang = outgoingSelect.select.value;
      epoch++;
      scheduler.cancel();
      scanController.abort();
      scanController = new AbortController();
      service.clear();
      seenRows = new WeakMap();
      clearTranslations();
      hideSuggestions();
      resetSuggestState();
      resetDraft();
      updateButtons();
      onInput();
      sync();
      if (hasExt) {
        chrome.runtime
          .sendMessage({ type: "wa-languages", incomingLanguage: incomingLang, outgoingLanguage: outgoingLang })
          .catch(() => {
            setPreview("语言已切换，但未能保存设置", "error", 3000);
          });
      }
    }

    incomingSelect.select.addEventListener("change", onLangChange);
    outgoingSelect.select.addEventListener("change", onLangChange);

    function renderBubbleTranslation(box, text, isLoading = false) {
      box.textContent = text;
      box.style.opacity = isLoading ? "0.62" : "1";
      const spacer = document.createElement("span");
      spacer.setAttribute("aria-hidden", "true");
      spacer.style.cssText = "display:inline-block;width:58px;height:1px;vertical-align:bottom;pointer-events:none";
      box.append(spacer);
    }

    let scanningEpoch = -1;
    let rescanNeeded = false;

    async function scanMessages(snap, curEpoch, signal) {
      if (scanningEpoch === curEpoch) {
        rescanNeeded = true;
        return;
      }
      scanningEpoch = curEpoch;
      rescanNeeded = false;
      try {
        for (const { row, mount, text, outgoing, msgId } of dom.incoming(snap.main, true)) {
          if (!mount) continue;
          const targetLang = outgoing ? "zh" : incomingLang;
          if (signal.aborted || curEpoch !== epoch) return;
          const rect = row.getBoundingClientRect();
          if (rect.bottom < 0 || rect.top > innerHeight || rect.width === 0 || seenRows.get(row) === text) {
            continue;
          }
          seenRows.set(row, text);
          row.querySelector('[data-wa-translate="translation"]')?.remove();
          const box = document.createElement("div");
          box.dataset.waTranslate = "translation";
          box.style.cssText =
            "font:12.5px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:var(--secondary,#54656f);border-top:1px solid rgba(128,128,128,0.18);margin-top:5px;padding-top:4px;white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%;box-sizing:border-box";
          renderBubbleTranslation(box, "翻译中…", true);
          mount.append(box);
          try {
            const translated = await service.translate(text, `auto-${targetLang}`, signal);
            if (curEpoch === epoch && row.isConnected && !signal.aborted) {
              renderBubbleTranslation(box, translated, false);
              if (msgId) {
                translationByMsgId.set(msgId, translated);
                if (memoryEnabled) collectMemoryMessages(snap, curEpoch);
              }
            }
          } catch (err) {
            if (signal.aborted) {
              seenRows.delete(row);
            } else {
              const reason = err instanceof Error && err.message ? err.message : "";
              renderBubbleTranslation(box, reason ? "翻译失败：" + reason : "翻译失败", true);
            }
          }
        }
      } finally {
        if (scanningEpoch === curEpoch) {
          scanningEpoch = -1;
          if (rescanNeeded && !signal.aborted && curEpoch === epoch && enabled) {
            rescanNeeded = false;
            scheduleSync();
          }
        }
      }
    }

    function sync() {
      syncTheme();
      const snap = dom.snapshot();
      if (!snap) {
        if (activeSnap) {
          detachEditor();
          activeSnap = null;
          activeChatKey = "";
          activeChatName = "";
          memoryEnabled = false;
          updateMemoryUI();
          resetMemoryQueue();
          hideSuggestions();
          resetSuggestState();
          epoch++;
          scanController.abort();
          service.clear();
          clearTranslations();
          host.remove();
          resetDraft();
        }
        return;
      }
      if (
        !activeSnap ||
        snap.main !== activeSnap.main ||
        snap.editor !== activeSnap.editor ||
        snap.identity !== activeSnap.identity
      ) {
        detachEditor();
        resetMemoryQueue();
        hideSuggestions();
        resetSuggestState();
        sentMemoryIds = new Set();
        translationByMsgId = new Map();
        epoch++;
        scanController.abort();
        scanController = new AbortController();
        service.clear();
        seenRows = new WeakMap();
        clearTranslations();
        activeSnap = snap;
        composing = false;
        resetDraft();
        snap.editor.addEventListener("input", onInput);
        snap.editor.addEventListener("compositionstart", onCompositionStart);
        snap.editor.addEventListener("compositionend", onCompositionEnd);
        onInput();
        loadChatMemoryState(snap, epoch);
      } else if (activeChatKey && !activeChatKey.includes("@")) {
        const resolvedId = dom.extractChatId(snap.main, "");
        if (resolvedId && resolvedId.includes("@")) {
          loadChatMemoryState(snap, epoch);
        }
      }
      const footer = snap.editor.closest("footer");
      if (footer && host.parentElement !== footer) footer.prepend(host);
      if (!filling && !composing) {
        const curEditorText = dom.text(snap.editor);
        if (!curEditorText && (draftResult || (!preview.hidden && !toastTimer))) {
          resetDraft();
        } else if (draftResult && curEditorText !== draftResult.source) {
          onInput();
        }
      }
      if (enabled) scanMessages(snap, epoch, scanController.signal);
      if (memoryEnabled) collectMemoryMessages(snap, epoch);
    }

    let rafPending = false;
    function scheduleSync() {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        sync();
      });
    }

    new MutationObserver((records) => {
      if (!records.every((r) => r.target instanceof Element && !!r.target.closest("[data-wa-translate]"))) {
        scheduleSync();
      }
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["aria-label", "data-id", "class"]
    });
    document.addEventListener("scroll", scheduleSync, true);
    sync();
  }

  init();
})();
