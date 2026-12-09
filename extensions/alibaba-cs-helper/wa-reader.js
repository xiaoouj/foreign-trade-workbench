/**
 * WA 外贸助手 · WhatsApp Web 聊天读取器
 * 职责：把当前打开的 WhatsApp 会话（客户名 / 号码 / 消息记录 / 统计）读取出来，
 *       供侧边栏「同步到外贸人工作台」使用。只读 DOM，不改动页面。
 * 与 content.js（翻译条）互不干扰：只监听消息，不注入 UI。
 */
(function () {
  'use strict';

  const clean = (s) => (s == null ? '' : String(s)).replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();

  function getMain() {
    return document.querySelector('#main');
  }

  function getEditor(main) {
    return main ? main.querySelector('footer [contenteditable="true"][role="textbox"]') : null;
  }

  function getChatName(main, editor) {
    if (!main) return '';
    const byTestId = main.querySelector('header [data-testid="conversation-info-header-chat-title"]');
    const byTitle = main.querySelector('header span[dir="auto"][title]');
    const byHeading = main.querySelector('header h1, header h2');
    const byRoleBtn = main.querySelector('header [role="button"] span[dir="auto"]');
    const byText = main.querySelector('header span[dir="auto"]');
    return clean(
      (byTestId && byTestId.textContent) ||
        (byTitle && byTitle.getAttribute('title')) ||
        (byHeading && byHeading.textContent) ||
        (byRoleBtn && byRoleBtn.textContent) ||
        (byText && byText.textContent) ||
        (editor && editor.getAttribute('aria-label')) ||
        ''
    );
  }

  function extractJid(raw) {
    if (!raw) return '';
    const s = String(raw);
    const prefixed = s.match(/^(?:true|false)_([^_]+@(?:c\.us|lid|g\.us|s\.whatsapp\.net))/i);
    if (prefixed) return prefixed[1];
    const any = s.match(/([a-zA-Z0-9._+-]+@(?:c\.us|lid|g\.us|s\.whatsapp\.net))/i);
    return any ? any[1] : '';
  }

  function getChatId(main, chatName) {
    if (!main) return '';
    const idEls = main.querySelectorAll('[data-id*="@"]');
    for (const el of idEls) {
      const jid = extractJid(el.getAttribute('data-id'));
      if (jid) return jid;
    }
    const jidEls = main.querySelectorAll('[data-jid*="@"]');
    for (const el of jidEls) {
      const jid = extractJid(el.getAttribute('data-jid'));
      if (jid) return jid;
    }
    const headerImgs = main.querySelectorAll('header img[src]');
    for (const img of headerImgs) {
      let src = img.getAttribute('src') || '';
      try { src = decodeURIComponent(src); } catch {}
      const jid = extractJid(src);
      if (jid) return jid;
    }
    const sideSelected = document.querySelector('#pane-side [aria-selected="true"] [data-id*="@"]');
    if (sideSelected) {
      const jid = extractJid(sideSelected.getAttribute('data-id'));
      if (jid) return jid;
    }
    // header 兜底：DOM 变动或未加载出消息 ID 时，用顶部会话名称/号码作稳定会话标识
    const header = main.querySelector('header');
    const headerName = clean(
      (header && (
        (header.querySelector('[data-testid="conversation-info-header-chat-title"]') || {}).textContent ||
        (header.querySelector('span[dir="auto"][title]') || { getAttribute: () => '' }).getAttribute('title') ||
        (header.querySelector('h1, h2') || {}).textContent ||
        (header.querySelector('span[dir="auto"]') || {}).textContent
      )) || chatName || ''
    );
    return headerName ? 'wa-header:' + headerName : '';
  }

  function extractPhoneFromHeader(main, chatName) {
    const candidates = [];
    if (main) {
      const els = main.querySelectorAll(
        'header [data-testid="conversation-info-header-chat-title"], header span[title], header span[dir="auto"], header h1, header h2'
      );
      for (const el of els) {
        if (el.getAttribute && el.getAttribute('title')) candidates.push(clean(el.getAttribute('title')));
        if (el.textContent) candidates.push(clean(el.textContent));
      }
    }
    if (chatName) candidates.push(clean(chatName));
    for (const txt of candidates) {
      if (!txt || !/^\+?[\d\s\-().]{7,24}$/.test(txt)) continue;
      const digits = txt.replace(/\D/g, '');
      if (digits.length >= 7 && digits.length <= 15 && (txt.startsWith('+') || digits.length >= 8)) {
        return digits;
      }
    }
    return '';
  }

  function parsePhone(chatId, main, chatName) {
    if (chatId && /@(?:c\.us|s\.whatsapp\.net)$/i.test(chatId)) {
      return chatId.split('@')[0].replace(/\D/g, '');
    }
    return extractPhoneFromHeader(main, chatName);
  }

  const isGroup = (chatId, main) =>
    /@g\.us$/i.test(chatId || '') || !!(main && main.querySelector('[data-id*="@g.us"]'));

  function getDataId(row) {
    const idEl = row.hasAttribute('data-id') ? row : row.querySelector('[data-id]') || row.closest('[data-id]');
    return idEl ? idEl.getAttribute('data-id') || '' : '';
  }

  function detectDir(row) {
    if (row.querySelector('[data-icon="tail-out"]')) return 'out';
    if (row.querySelector('[data-icon="tail-in"]')) return 'in';
    if (row.matches('.message-out') || row.querySelector('.message-out') || row.closest('.message-out')) return 'out';
    if (row.matches('.message-in') || row.querySelector('.message-in') || row.closest('.message-in')) return 'in';
    const did = getDataId(row);
    if (did.startsWith('true_')) return 'out';
    if (did.startsWith('false_')) return 'in';
    return null;
  }

  function signatureOf(row) {
    const containerParent = row.querySelector('[data-testid="msg-container"]');
    const cp = containerParent ? containerParent.parentElement : null;
    if (!cp || !row.contains(cp)) return null;
    const style = getComputedStyle(cp);
    const ok =
      style.display === 'flex' &&
      ['column', 'column-reverse'].includes(style.flexDirection) &&
      ['flex-start', 'flex-end'].includes(style.alignItems);
    return ok ? JSON.stringify([style.alignItems, style.direction, style.flexDirection]) : null;
  }

  function readMessages(main) {
    if (!main) return [];
    const rows = Array.from(main.querySelectorAll('[data-testid^="conv-msg-"]'));
    const inSigs = new Set();
    const outSigs = new Set();
    for (const row of rows) {
      const sig = signatureOf(row);
      if (!sig) continue;
      const dir = detectDir(row);
      if (dir === 'in') inSigs.add(sig);
      else if (dir === 'out') outSigs.add(sig);
    }

    const out = [];
    for (const row of rows) {
      if (row.closest('[data-wa-translate]')) continue;
      let dir = detectDir(row);
      if (!dir) {
        const sig = signatureOf(row);
        if (sig) {
          if (inSigs.has(sig) && !outSigs.has(sig)) dir = 'in';
          else if (outSigs.has(sig) && !inSigs.has(sig)) dir = 'out';
        }
      }
      if (!dir) continue; // 跳过系统消息/日期分隔等

      const textEls = Array.from(row.querySelectorAll('[data-testid="selectable-text"], .selectable-text'));
      const textEl = textEls.find(
        (el) => !el.closest('[data-testid="quoted-message"]') && !el.closest('[data-wa-translate]') && el.tagName !== 'IMG'
      );
      const mount = (textEl && (textEl.closest('[data-pre-plain-text]') || textEl.parentElement)) || null;
      const text = clean(textEl && (textEl.innerText || textEl.textContent));
      if (!text) continue;

      const prePlain = (mount && mount.getAttribute && mount.getAttribute('data-pre-plain-text')) || '';
      const meta = prePlain.match(/^\[([^\]]+)\]\s*(.*?):\s*$/);
      const sentAt = meta ? meta[1].trim() : '';
      const sender = meta ? meta[2].trim() : '';

      const dataId = getDataId(row);
      const id = dataId || `${dir}:${sentAt}:${sender}:${text.slice(0, 80)}`;

      const trEl = row.querySelector('[data-wa-translate="translation"]');
      const translation = trEl ? clean(trEl.textContent) : '';

      out.push({
        id,
        side: dir === 'out' ? 'seller' : 'buyer',
        sender: sender || (dir === 'out' ? '我' : '客户'),
        sentAt,
        text,
        translation,
      });
    }
    return out;
  }

  function buildResult() {
    const main = getMain();
    if (!main) return { ok: false, error: 'no-chat', hint: '请先在 WhatsApp Web 打开一个客户聊天窗口' };
    const editor = getEditor(main);
    const chatName = getChatName(main, editor);
    const chatId = getChatId(main, chatName);
    if (!chatId && !chatName) {
      return { ok: false, error: 'no-chat', hint: '请先在 WhatsApp Web 打开一个客户聊天窗口' };
    }

    const messages = readMessages(main);
    const buyerCount = messages.filter((m) => m.side === 'buyer').length;
    const sellerCount = messages.filter((m) => m.side === 'seller').length;
    const phone = parsePhone(chatId, main, chatName);
    const group = isGroup(chatId, main);

    const stamps = messages.map((m) => m.sentAt).filter(Boolean);
    const stats = {
      total: messages.length,
      buyer: buyerCount,
      seller: sellerCount,
      firstAt: stamps[0] || '',
      lastAt: stamps[stamps.length - 1] || '',
      withTranslation: messages.filter((m) => m.translation).length,
    };

    return {
      ok: true,
      url: location.href,
      pageType: 'chat',
      conversation: {
        chatName,
        chatId,
        phone,
        isGroup: group,
        buyer: {
          name: chatName,
          company: chatName,
          phone,
          email: '',
          country: '',
          countryCode: '',
          customerId: group ? '' : chatId,
          owner: '',
        },
      },
      messages,
      stats,
    };
  }

  function diagnose() {
    const main = getMain();
    const rows = main ? main.querySelectorAll('[data-testid^="conv-msg-"]') : [];
    const sample = rows.length ? rows[0] : null;
    const chatName = getChatName(main, getEditor(main));
    const chatId = getChatId(main, chatName);
    const sig = (el) =>
      el
        ? el.tagName.toLowerCase() +
          (el.id ? '#' + el.id : '') +
          (typeof el.className === 'string' && el.className.trim()
            ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.')
            : '')
        : '';
    return {
      url: location.href,
      hasMain: !!main,
      chatId,
      phone: parsePhone(chatId, main, chatName),
      chatName,
      dataIdCount: main ? main.querySelectorAll('[data-id*="@"]').length : 0,
      convMsgRowCount: rows.length,
      sampleRow: sig(sample),
      sampleAttrs: sample ? Array.from(sample.attributes).map((a) => a.name) : [],
    };
  }

  function getChatSignature() {
    const main = getMain();
    if (!main) return '';
    const editor = getEditor(main);
    const chatName = getChatName(main, editor);
    const chatId = getChatId(main, chatName);
    if (!chatId && !chatName) return '';
    return `${chatId}::${chatName}`;
  }

  window.__WA_CHAT_READER__ = {
    buildResult,
    diagnose,
    getChatSignature,
  };

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'WA_CS_READ') {
      try {
        sendResponse(buildResult());
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : 'read-failed' });
      }
      return true;
    }
    if (msg.type === 'WA_CS_DIAGNOSE') {
      try {
        sendResponse(diagnose());
      } catch (err) {
        sendResponse({ error: err && err.message ? err.message : 'diagnose-failed' });
      }
      return true;
    }
  });
})();
