/* 外贸助手 · 统一侧边栏：阿里国际站 + WhatsApp 聊天统计 / 客户匹配 / 进度同步到外贸人工作台 */
(function () {
  'use strict';

  var DEFAULT_WB_URL = 'http://localhost:4173';
  var isEmbedded = /[?&]embedded=1\b/.test(location.search || '');
  var parentOrigin = 'https://web.whatsapp.com';
  var pendingHostReqs = new Map();
  var hostReqSeq = 0;
  var autoRefreshTimer = null;

  var state = {
    tabId: null,
    frameId: null,
    mode: 'none', // 'alibaba' | 'whatsapp' | 'none'
    ok: false,
    url: '',
    ctx: null,       // { channel, buyer, customerId, imInquiryId, isGroup }
    display: null,   // { name, ident, identLabel, typeLabel, detailUrl }
    buyer: null,
    messages: [],
    stats: { total: 0, buyer: 0, seller: 0, firstAt: '', lastAt: '' },
    wbUrl: DEFAULT_WB_URL,
    wbFallbackUrl: '',
    activeUrl: DEFAULT_WB_URL,
    activeRoute: '',
    wbToken: '',
    wbContext: null,
    match: null,
    dupCandidate: null,
  };
  var $ = function (id) { return document.getElementById(id); };

  function showToast(text) {
    var t = $('toast');
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(function () { t.classList.add('hidden'); }, 2400);
  }
  function setStatus(text, tone) {
    var b = $('statusBadge');
    b.textContent = text;
    b.className = 'badge ' + (tone || 'badge-gray');
  }
  function setText(id, v) {
    var el = $(id);
    if (el) el.textContent = v == null || v === '' ? '—' : v;
  }
  function setRow(f, v) {
    var row = document.querySelector('[data-f="' + f + '"]');
    if (!row) return;
    var dd = row.querySelector('dd');
    var s = v == null ? '' : String(v).trim();
    if (s) { dd.textContent = s; row.style.display = ''; } else { row.style.display = 'none'; }
  }

  function storageGet(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.get(keys, function (r) { resolve(r || {}); }); } catch (e) { resolve({}); }
    });
  }
  function storageSet(obj) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.set(obj, function () { resolve(); }); } catch (e) { resolve(); }
    });
  }

  // ---------- 工作台连接（内网 + 隧道双链路） ----------
  function normalizeWbUrl(raw, allowEmpty) {
    var s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s) return allowEmpty ? '' : DEFAULT_WB_URL;
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s;
  }
  async function probeUrl(baseUrl, timeoutMs) {
    if (!baseUrl) return false;
    if (isEmbedded && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        var r = await chrome.runtime.sendMessage({ type: 'WB_PROBE', url: baseUrl, timeoutMs: timeoutMs || 1500 });
        return !!(r && r.ok);
      } catch (e) { return false; }
    }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 1500) : null;
    try {
      var res = await fetch(baseUrl + '/api/version', { method: 'GET', signal: ctrl ? ctrl.signal : undefined });
      return res.ok;
    } catch (e) { return false; } finally { if (timer) clearTimeout(timer); }
  }
  async function resolveActiveUrl() {
    var primary = normalizeWbUrl(state.wbUrl);
    var fallback = normalizeWbUrl(state.wbFallbackUrl, true);
    if (await probeUrl(primary, 1500)) { state.activeUrl = primary; state.activeRoute = '内网'; return primary; }
    if (fallback && fallback !== primary && (await probeUrl(fallback, 4000))) { state.activeUrl = fallback; state.activeRoute = '隧道'; return fallback; }
    state.activeUrl = primary; state.activeRoute = '';
    return '';
  }
  async function requestOnBase(baseUrl, path, opts) {
    var headers = Object.assign({}, (opts && opts.headers) || {});
    if (opts && opts.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (state.wbToken) headers.Authorization = 'Bearer ' + state.wbToken;
    var bodyStr = opts && opts.body !== undefined
      ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body))
      : undefined;
    if (isEmbedded && chrome.runtime && chrome.runtime.sendMessage) {
      var proxyRes = await chrome.runtime.sendMessage({
        type: 'WB_FETCH',
        url: baseUrl + path,
        method: (opts && opts.method) || 'GET',
        headers: headers,
        body: bodyStr,
      });
      if (!proxyRes) throw new Error('扩展后台未响应');
      if (!proxyRes.ok) {
        var perr = new Error(proxyRes.error || (proxyRes.status ? 'HTTP ' + proxyRes.status : '网络请求失败'));
        if (typeof proxyRes.status === 'number') perr.status = proxyRes.status;
        if (proxyRes.data !== undefined) perr.data = proxyRes.data;
        throw perr;
      }
      return proxyRes.data;
    }
    var res = await fetch(baseUrl + path, {
      method: (opts && opts.method) || 'GET',
      headers: headers,
      credentials: 'include',
      body: bodyStr,
    });
    var json = null;
    try { json = await res.json(); } catch (e) {}
    if (!res.ok) {
      var err = new Error((json && json.error) || 'HTTP ' + res.status);
      err.status = res.status; err.data = json; throw err;
    }
    return json;
  }
  async function wbFetch(path, options) {
    var target = state.activeUrl || normalizeWbUrl(state.wbUrl);
    try { return await requestOnBase(target, path, options); }
    catch (err) {
      if (err && typeof err.status === 'number') throw err;
      var next = await resolveActiveUrl();
      if (!next) throw err;
      return await requestOnBase(next, path, options);
    }
  }
  function setWbConnState(connected, text) {
    var b = $('wbConnBadge');
    b.textContent = text || (connected ? '工作台已连接' : '工作台未连接');
    b.className = 'badge ' + (connected ? 'badge-green' : 'badge-warn');
  }
  async function loadWorkbenchContext() {
    $('wbUrlInput').value = state.wbUrl;
    $('wbFallbackInput').value = state.wbFallbackUrl || '';
    var reachable = await resolveActiveUrl();
    if (!reachable) {
      state.wbContext = null;
      $('wbUserLabel').textContent = '';
      setWbConnState(false, state.wbFallbackUrl ? '内网与隧道均不通' : '连接失败');
      $('wbLogoutBtn').classList.add('hidden');
      return false;
    }
    try {
      var ctx = await wbFetch('/api/chat-sync/context');
      state.wbContext = ctx;
      setWbConnState(true, state.activeRoute ? '已连接 · ' + state.activeRoute : '已连接工作台');
      $('wbUserLabel').textContent = (ctx.user && (ctx.user.name || ctx.user.username)) || '';
      $('wbLoginBox').classList.add('hidden');
      $('wbLogoutBtn').classList.toggle('hidden', !state.wbToken);
      $('crmNeedLogin').classList.add('hidden');
      return true;
    } catch (err) {
      state.wbContext = null;
      $('wbUserLabel').textContent = '';
      if (err && err.status === 401) {
        setWbConnState(false, (state.activeRoute ? state.activeRoute + ' · ' : '') + '未登录');
        $('wbLoginBox').classList.remove('hidden');
        $('wbPanel').classList.remove('hidden');
      } else {
        setWbConnState(false, '连接失败');
      }
      $('wbLogoutBtn').classList.add('hidden');
      return false;
    }
  }

  function populateOwnerSelect(sel, resolvedOwner) {
    sel.innerHTML = '';
    var list = (state.wbContext && state.wbContext.salesUsers) || [];
    list.forEach(function (u) {
      var opt = document.createElement('option');
      opt.value = u.id;
      opt.textContent = u.name + (u.role === 'admin' ? ' (管理员)' : u.role === 'manager' ? ' (经理)' : '');
      sel.appendChild(opt);
    });
    if (resolvedOwner && resolvedOwner.owner) sel.value = resolvedOwner.owner;
    sel.disabled = !!(resolvedOwner && resolvedOwner.locked);
  }
  function populateClientSelect(sel, clients, keyword) {
    var q = String(keyword || '').trim().toLowerCase();
    sel.innerHTML = '';
    var ph = document.createElement('option');
    ph.value = ''; ph.textContent = '— 请选择工作台客户 —';
    sel.appendChild(ph);
    (clients || [])
      .filter(function (c) {
        if (!q) return true;
        return [c.company, c.contactName, c.contactEmail, c.country].some(function (v) {
          return String(v || '').toLowerCase().indexOf(q) >= 0;
        });
      })
      .slice(0, 80)
      .forEach(function (c) {
        var opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.company + (c.country ? ' · ' + c.country : '') + (c.ownerName ? ' (' + c.ownerName + ')' : '');
        sel.appendChild(opt);
      });
  }

  // ---------- 归一化 ----------
  function normalizeMsgs(list) {
    var out = (list || [])
      .filter(function (m) { return m && (m.side === 'buyer' || m.side === 'seller') && m.text; })
      .map(function (m) {
        return {
          id: m.id || '',
          side: m.side,
          sender: m.sender || '',
          sentAt: m.sentAt || '',
          text: m.text || '',
          translation: m.translation || '',
          sentAtMs: typeof m.sentAtMs === 'number' ? m.sentAtMs : 0,
        };
      });
    if (out.some(function (m) { return m.sentAtMs; })) out.sort(function (a, b) { return a.sentAtMs - b.sentAtMs; });
    return out;
  }
  function normalizeWA(raw) {
    var conv = raw.conversation || {}, buyer = conv.buyer || {}, s = raw.stats || {};
    var isGroup = !!conv.isGroup;
    var customerId = isGroup ? '' : (conv.chatId || buyer.customerId || '');
    return {
      ok: true, mode: 'whatsapp', url: raw.url || '',
      ctx: { channel: 'whatsapp', buyer: buyer, customerId: customerId, imInquiryId: '', isGroup: isGroup },
      display: {
        name: conv.chatName || '',
        ident: conv.phone
          ? '+' + conv.phone
          : (isGroup ? '群聊' : (customerId ? (/^wa-header:/i.test(customerId) ? '会话 · ' + customerId.replace(/^wa-header:/i, '') : customerId) : '未公开号码')),
        identLabel: '号码',
        typeLabel: isGroup ? '群聊' : '单聊客户',
        detailUrl: '',
      },
      buyer: buyer,
      messages: normalizeMsgs(raw.messages || []),
      stats: { total: s.total || 0, buyer: s.buyer || 0, seller: s.seller || 0, firstAt: s.firstAt || '', lastAt: s.lastAt || '' },
    };
  }
  function normalizeALI(raw) {
    var conv = raw.conversation || {}, buyer = conv.buyer || {}, s = raw.stats || {};
    return {
      ok: true, mode: 'alibaba', url: raw.url || '',
      ctx: { channel: 'alibaba', buyer: buyer, customerId: buyer.customerId || '', imInquiryId: conv.imInquiryId || '', isGroup: false },
      display: {
        name: buyer.name || conv.subject || '',
        ident: conv.imInquiryId ? '询盘 ' + conv.imInquiryId : '',
        identLabel: '询盘 ID',
        typeLabel: '阿里客户',
        detailUrl: buyer.customerDetailUrl || '',
      },
      buyer: buyer,
      messages: normalizeMsgs(raw.messages || []),
      stats: { total: s.messageCount || 0, buyer: s.buyerMessages || 0, seller: s.sellerMessages || 0, firstAt: '', lastAt: s.lastAt || '' },
    };
  }

  function applyNormalized(n) {
    state.ok = true;
    state.mode = n.mode;
    state.url = n.url;
    state.ctx = n.ctx;
    state.display = n.display;
    state.buyer = n.buyer;
    state.messages = n.messages;
    state.stats = n.stats;
    $('emptyState').classList.add('hidden');
    $('content').classList.remove('hidden');
    setStatus(n.mode === 'whatsapp' ? '已读取 · WhatsApp' : '已读取 · 阿里', 'badge-green');
    $('brandSub').textContent = n.mode === 'whatsapp' ? 'WhatsApp · 翻译 + 聊天同步' : '阿里国际站 · 聊天同步';
    render();
  }
  function resetView(mode) {
    state.ok = false; state.ctx = null; state.display = null; state.buyer = null;
    state.messages = []; state.stats = { total: 0, buyer: 0, seller: 0 };
    $('emptyState').classList.remove('hidden');
    $('content').classList.add('hidden');
    $('emptyTitle').textContent = mode === 'whatsapp' ? '请在 WhatsApp Web 打开客户聊天'
      : mode === 'alibaba' ? '请在阿里客服聊天页打开会话' : '请打开阿里客服或 WhatsApp 聊天';
  }

  function render() {
    var d = state.display || {};
    var b = state.buyer || {};
    setText('chatName', d.name);
    $('chatIdentLabel').textContent = d.identLabel || '会话标识';
    setText('chatIdent', d.ident);
    $('chatUrl').textContent = state.url || '';

    // 客户信息
    setText('buyerName', b.name || d.name);
    setText('buyerAvatar', (b.name || d.name || '?').trim().charAt(0).toUpperCase());
    var badge = $('buyerTypeBadge');
    badge.textContent = d.typeLabel || '—';
    badge.className = 'badge ' + (state.mode === 'whatsapp' ? 'badge-blue' : 'badge-gray');
    setRow('company', b.company);
    setRow('phone', b.phone ? '+' + String(b.phone).replace(/^\+/, '') : '');
    setRow('email', b.email);
    setRow('country', (b.country || '') + (b.countryCode ? ' · ' + b.countryCode : ''));
    setRow('owner', b.owner || b.ownerRaw);
    setRow('registeredAt', b.registeredAt);
    setRow('tags', (b.tags || []).join(' / '));
    setRow('features', (b.features || []).join(' / '));
    var link = $('customerDetailLink');
    if (d.detailUrl) { link.href = d.detailUrl; link.style.display = ''; } else { link.style.display = 'none'; }

    // 统计
    $('statTotal').textContent = state.stats.total || 0;
    $('statBuyer').textContent = state.stats.buyer || 0;
    $('statSeller').textContent = state.stats.seller || 0;
    $('statRange').textContent = state.stats.firstAt && state.stats.lastAt && state.stats.firstAt !== state.stats.lastAt
      ? state.stats.firstAt + ' → ' + state.stats.lastAt
      : state.stats.lastAt || '';

    renderMessages();
    syncMatchWithWorkbench();
  }

  function messageRow(m) {
    var wrap = document.createElement('div');
    wrap.className = 'msg ' + (m.side === 'seller' ? 'seller' : 'buyer');
    var meta = document.createElement('div');
    meta.className = 'msg-meta';
    var tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = m.side === 'seller' ? '我方' : '客户';
    meta.appendChild(tag);
    var who = document.createElement('span'); who.textContent = m.sender || ''; meta.appendChild(who);
    var t = document.createElement('span'); t.textContent = m.sentAt || ''; meta.appendChild(t);
    wrap.appendChild(meta);
    var bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = m.text || '';
    if (m.translation && m.translation !== m.text && !/^翻译中/.test(m.translation)) {
      var tr = document.createElement('div');
      tr.className = 'tr';
      tr.textContent = '译：' + m.translation;
      bubble.appendChild(tr);
    }
    wrap.appendChild(bubble);
    return wrap;
  }
  function renderMessages() {
    var list = $('messageList');
    list.innerHTML = '';
    var msgs = (state.messages || []).slice();
    var shown = msgs.slice(Math.max(0, msgs.length - 150)).reverse();
    shown.forEach(function (m) { list.appendChild(messageRow(m)); });
    $('messageStats').textContent = '共 ' + (state.stats.total || 0) + ' 条 · 客户 ' + (state.stats.buyer || 0) + ' / 我方 ' + (state.stats.seller || 0);
  }

  // ---------- 工作台同步逻辑 ----------
  function ctxBody() {
    var c = state.ctx || {};
    return { channel: c.channel || 'whatsapp', customerId: c.customerId || '', imInquiryId: c.imInquiryId || '', buyer: c.buyer || {} };
  }
  function isGroup() { return !!(state.ctx && state.ctx.isGroup); }

  function updateSyncInqVisibility() {
    var val = $('crmInquirySelect').value;
    $('crmSyncInqFields').classList.toggle('hidden', val === '__comm_only__');
    $('crmSyncNewInqExtra').classList.toggle('hidden', val !== '__new__');
  }

  function renderMatchState() {
    var card = $('crmCard');
    if (!state.ok) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    if (isGroup()) {
      $('crmNeedLogin').classList.add('hidden');
      $('crmMatched').classList.add('hidden');
      $('crmUnmatched').classList.add('hidden');
      $('crmGroupNotice').classList.remove('hidden');
      $('crmSyncBadge').textContent = '群聊跳过';
      $('crmSyncBadge').className = 'badge badge-gray';
      return;
    }
    $('crmGroupNotice').classList.add('hidden');
    if (!state.wbContext) {
      $('crmNeedLogin').classList.remove('hidden');
      $('crmMatched').classList.add('hidden');
      $('crmUnmatched').classList.add('hidden');
      $('crmSyncBadge').textContent = '需登录';
      $('crmSyncBadge').className = 'badge badge-warn';
      return;
    }
    $('crmNeedLogin').classList.add('hidden');
    var m = state.match;
    if (!m) return;
    var syncedSet = new Set(m.syncedMessageIds || []);
    var newCount = (state.messages || []).filter(function (x) { return x.id && !syncedSet.has(x.id); }).length;

    if (m.matched && m.client) {
      $('crmMatched').classList.remove('hidden');
      $('crmUnmatched').classList.add('hidden');
      $('crmClientName').textContent = m.client.company || '—';
      $('crmClientMeta').textContent = [m.client.country || '', m.client.contactName || '', m.client.ownerName ? '原负责人: ' + m.client.ownerName : ''].filter(Boolean).join(' · ') || '工作台客户';
      var typeLabels = { binding: '已永久绑定', email: '邮箱匹配', phone: '电话匹配', company: '公司名匹配', manual: '临时选中' };
      $('crmMatchTypeBadge').textContent = typeLabels[m.matchType] || '已匹配';
      if (newCount > 0) { $('crmSyncBadge').textContent = newCount + ' 条新消息'; $('crmSyncBadge').className = 'badge badge-blue'; }
      else { $('crmSyncBadge').textContent = '已是最新'; $('crmSyncBadge').className = 'badge badge-green'; }

      var recent = $('crmRecentComm');
      if (m.recentComms && m.recentComms.length) {
        recent.textContent = '上次同步（' + (m.recentComms[0].date || '') + '）：' + (m.recentComms[0].summary || '—');
        recent.classList.remove('hidden');
      } else recent.classList.add('hidden');

      populateOwnerSelect($('crmOwnerSelect'), m.resolvedOwner);
      var inqSel = $('crmInquirySelect');
      inqSel.innerHTML = '';
      (m.inquiries || []).forEach(function (iq) {
        var opt = document.createElement('option');
        opt.value = iq.id;
        opt.textContent = (iq.product || '未填产品') + ' · ' + (iq.status || '新询盘');
        inqSel.appendChild(opt);
      });
      var optNew = document.createElement('option'); optNew.value = '__new__'; optNew.textContent = '+ 新建一条询盘'; inqSel.appendChild(optNew);
      var optComm = document.createElement('option'); optComm.value = '__comm_only__'; optComm.textContent = '仅记沟通记录（不改询盘）'; inqSel.appendChild(optComm);
      inqSel.value = m.inquiries && m.inquiries.length ? m.inquiries[0].id : '__comm_only__';
      updateSyncInqVisibility();
      populateClientSelect($('crmRebindSelect'), state.wbContext.clients, $('crmRebindSearch').value);
    } else {
      $('crmMatched').classList.add('hidden');
      $('crmUnmatched').classList.remove('hidden');
      $('crmSyncBadge').textContent = '未建档';
      $('crmSyncBadge').className = 'badge badge-warn';
      var candWrap = $('crmCandidatesWrap');
      var candBox = $('crmCandidates');
      candBox.innerHTML = '';
      if (m.candidates && m.candidates.length) {
        candWrap.classList.remove('hidden');
        m.candidates.forEach(function (c) {
          var btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'crm-cand-btn';
          btn.textContent = c.company + (c.country ? ' · ' + c.country : '');
          btn.addEventListener('click', function () { bindExistingClient(c.id); });
          candBox.appendChild(btn);
        });
      } else candWrap.classList.add('hidden');
      populateClientSelect($('crmBindSelect'), state.wbContext.clients, $('crmBindSearch').value);
      populateOwnerSelect($('crmCreateOwnerSelect'), m.resolvedOwner);
    }
  }

  async function syncMatchWithWorkbench() {
    if (!state.ok || !state.wbContext || isGroup()) { renderMatchState(); return; }
    $('crmSyncBadge').textContent = '匹配中…';
    $('crmSyncBadge').className = 'badge badge-blue';
    try {
      var res = await wbFetch('/api/chat-sync/match', { method: 'POST', body: ctxBody() });
      state.match = res;
      ['crmSyncPreview', 'crmCreatePreview', 'crmDupBox'].forEach(function (id) { $(id).classList.add('hidden'); });
      renderMatchState();
    } catch (err) {
      if (err && err.status === 401) {
        state.wbContext = null;
        setWbConnState(false, '登录已过期');
        $('wbLoginBox').classList.remove('hidden');
      }
      renderMatchState();
    }
  }

  function applyManualClientMatch(client, extra) {
    if (!client) return false;
    var prevMatch = state.match || {};
    var resolvedOwner = (extra && extra.resolvedOwner) || prevMatch.resolvedOwner || (
      state.wbContext && !state.wbContext.isManager && state.wbContext.user
        ? { owner: state.wbContext.user.id, ownerName: state.wbContext.user.name || state.wbContext.user.username, matched: true, locked: true }
        : { owner: client.owner || '', ownerName: client.ownerName || '', matched: !!client.owner, locked: false }
    );
    state.match = {
      matched: true,
      matchType: (extra && extra.matchType) || 'manual',
      client: client,
      candidates: [],
      inquiries: (extra && extra.inquiries) || prevMatch.inquiries || [],
      recentComms: (extra && extra.recentComms) || prevMatch.recentComms || [],
      syncedMessageIds: prevMatch.syncedMessageIds || [],
      resolvedOwner: resolvedOwner,
    };
    ['crmSyncPreview', 'crmCreatePreview', 'crmDupBox'].forEach(function (id) { $(id).classList.add('hidden'); });
    renderMatchState();
    return true;
  }

  async function bindExistingClient(clientId) {
    if (!clientId) return showToast('请先选择要绑定的客户');
    var localClient = ((state.wbContext && state.wbContext.clients) || []).find(function (c) { return c.id === clientId; }) || null;
    try {
      var res = await wbFetch('/api/chat-sync/bind', { method: 'POST', body: Object.assign({ clientId: clientId }, ctxBody()) });
      showToast('已绑定到工作台客户');
      $('crmRebindBox').classList.add('hidden');
      await syncMatchWithWorkbench();
      if (!state.match || !state.match.matched) {
        applyManualClientMatch((res && res.client) || localClient, {
          matchType: 'binding',
          inquiries: res && res.inquiries,
          recentComms: res && res.recentComms,
          resolvedOwner: res && res.resolvedOwner,
        });
      }
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403 || err.status === 404)) {
        showToast('绑定失败：' + err.message);
        return;
      }
      // 绑定失败不阻断登记：若本地已有客户记录，直接切换至已选客户视图继续走 commit
      if (localClient && applyManualClientMatch(localClient, { matchType: 'manual' })) {
        $('crmRebindBox').classList.add('hidden');
        showToast('绑定未保存（' + err.message + '），已临时选中客户，可直接登记');
      } else {
        showToast('绑定失败：' + err.message);
      }
    }
  }

  async function analyzeForSync() {
    if (!state.ok || !state.match) return;
    var btn = $('crmAnalyzeSyncBtn');
    btn.disabled = true; btn.textContent = '✨ 分析中…';
    try {
      var body = Object.assign({
        clientId: state.match.client && state.match.client.id,
        messages: state.messages || [],
        syncedMessageIds: state.match.syncedMessageIds || [],
        onlyUnsynced: true,
      }, ctxBody());
      var res = await wbFetch('/api/chat-sync/analyze', { method: 'POST', body: body });
      $('crmSyncSummary').value = res.summary || '';
      var iq = res.inquiryDraft || {};
      if (iq.status) $('crmSyncStatus').value = iq.status;
      if (iq.nextFollowAt) $('crmSyncNextDate').value = iq.nextFollowAt;
      if (iq.product) $('crmSyncProduct').value = iq.product;
      if (iq.expectedAmount != null) $('crmSyncAmount').value = String(iq.expectedAmount);
      var tk = res.taskDraft || {};
      $('crmSyncTaskChk').checked = !!tk.action;
      $('crmSyncTaskFields').classList.toggle('hidden', !tk.action);
      $('crmSyncTaskAction').value = tk.action || '';
      $('crmSyncTaskDue').value = tk.dueDate || '';
      if (res.replyDraft) { $('crmSyncReplyText').textContent = res.replyDraft; $('crmSyncReplyWrap').classList.remove('hidden'); }
      else $('crmSyncReplyWrap').classList.add('hidden');
      $('crmSyncPreview').classList.remove('hidden');
      showToast(res.aiFallback ? 'AI 暂不可用，已用规则生成草稿（可修改）' : '已分析 ' + (res.analyzedMessageCount || 0) + ' 条消息');
    } catch (err) { showToast('分析失败：' + err.message); }
    finally { btn.disabled = false; btn.textContent = '✨ AI 提取进度小结'; }
  }

  async function commitSync() {
    if (!state.ok || !state.match || !state.match.client) return;
    var summary = $('crmSyncSummary').value.trim();
    if (!summary) return showToast('请填写进度小结');
    var btn = $('crmCommitSyncBtn');
    btn.disabled = true; btn.textContent = '写入中…';
    try {
      var inqVal = $('crmInquirySelect').value;
      var inquiry = null;
      if (inqVal === '__new__') {
        inquiry = { action: 'create', product: $('crmSyncProduct').value.trim(), expectedAmount: $('crmSyncAmount').value ? Number($('crmSyncAmount').value) : 0, status: $('crmSyncStatus').value, nextFollowAt: $('crmSyncNextDate').value };
      } else if (inqVal && inqVal !== '__comm_only__') {
        inquiry = { action: 'update', inquiryId: inqVal, status: $('crmSyncStatus').value, nextFollowAt: $('crmSyncNextDate').value };
      }
      var body = Object.assign({
        mode: 'sync',
        clientId: state.match.client.id,
        ownerId: $('crmOwnerSelect').value,
        summary: summary,
        messages: state.messages || [],
        inquiry: inquiry,
        task: { create: $('crmSyncTaskChk').checked, action: $('crmSyncTaskAction').value.trim(), dueDate: $('crmSyncTaskDue').value },
      }, ctxBody());
      var committedClient = state.match.client;
      var prevInquiries = state.match.inquiries || [];
      var commitRes = await wbFetch('/api/chat-sync/commit', { method: 'POST', body: body });
      showToast('✅ 进度已同步到工作台');
      $('crmSyncPreview').classList.add('hidden');
      await syncMatchWithWorkbench();
      if ((!state.match || !state.match.matched) && committedClient) {
        var nextInquiries = commitRes && commitRes.inquiry
          ? [commitRes.inquiry].concat(prevInquiries.filter(function (q) { return q.id !== commitRes.inquiry.id; }))
          : prevInquiries;
        applyManualClientMatch(committedClient, {
          matchType: commitRes && commitRes.binding ? 'binding' : 'manual',
          inquiries: nextInquiries,
          recentComms: commitRes && commitRes.comm ? [commitRes.comm] : undefined,
        });
      }
    } catch (err) { showToast('同步失败：' + err.message); }
    finally { btn.disabled = false; btn.textContent = '✅ 确认写入工作台'; }
  }

  async function analyzeForCreate() {
    if (!state.ok) return;
    var btn = $('crmAnalyzeCreateBtn');
    btn.disabled = true; btn.textContent = '✨ 识别中…';
    try {
      var body = Object.assign({ messages: state.messages || [], onlyUnsynced: false }, ctxBody());
      var res = await wbFetch('/api/chat-sync/analyze', { method: 'POST', body: body });
      var cd = res.clientDraft || {};
      $('crmNewCompany').value = cd.company || '';
      $('crmNewContact').value = cd.contactName || '';
      $('crmNewCountry').value = cd.country || '';
      $('crmNewEmail').value = cd.contactEmail || '';
      $('crmNewPhone').value = cd.contactPhone || '';
      var iq = res.inquiryDraft || {};
      $('crmNewProduct').value = iq.product || '';
      $('crmNewModel').value = iq.model || '';
      $('crmNewAmount').value = iq.expectedAmount != null ? String(iq.expectedAmount) : '';
      $('crmNewCurrency').value = iq.currency || 'USD';
      if (iq.status) $('crmNewInqStatus').value = iq.status;
      $('crmNewNextDate').value = iq.nextFollowAt || '';
      $('crmNewSummary').value = res.summary || '';
      var tk = res.taskDraft || {};
      $('crmNewTaskChk').checked = !!tk.action;
      $('crmNewTaskBox').classList.toggle('hidden', !tk.action);
      $('crmNewTaskAction').value = tk.action || '';
      $('crmNewTaskDue').value = tk.dueDate || '';
      if (res.replyDraft) { $('crmNewReplyText').textContent = res.replyDraft; $('crmNewReplyWrap').classList.remove('hidden'); }
      else $('crmNewReplyWrap').classList.add('hidden');
      $('crmDupBox').classList.add('hidden');
      state.dupCandidate = null;
      $('crmCreatePreview').classList.remove('hidden');
      if (res.aiFallback) showToast('AI 暂不可用，已预填页面信息（可手动补充）');
    } catch (err) { showToast('识别失败：' + err.message); }
    finally { btn.disabled = false; btn.textContent = '✨ AI 识别并一键建档'; }
  }

  async function commitCreate(forceCreate) {
    if (!state.ok) return;
    var company = $('crmNewCompany').value.trim();
    if (!company) return showToast('请填写客户公司或名称');
    var btn = $('crmCommitCreateBtn');
    btn.disabled = true; btn.textContent = '建档中…';
    try {
      var body = Object.assign({
        mode: 'create',
        forceCreate: !!forceCreate,
        ownerId: $('crmCreateOwnerSelect').value,
        clientDraft: {
          company: company,
          contactName: $('crmNewContact').value.trim(),
          country: $('crmNewCountry').value.trim(),
          contactEmail: $('crmNewEmail').value.trim(),
          contactPhone: $('crmNewPhone').value.trim(),
        },
        summary: $('crmNewSummary').value.trim(),
        messages: state.messages || [],
        inquiry: $('crmNewInqChk').checked ? {
          action: 'create',
          product: $('crmNewProduct').value.trim(),
          model: $('crmNewModel').value.trim(),
          expectedAmount: $('crmNewAmount').value ? Number($('crmNewAmount').value) : 0,
          currency: $('crmNewCurrency').value.trim() || 'USD',
          status: $('crmNewInqStatus').value,
          nextFollowAt: $('crmNewNextDate').value,
        } : null,
        task: { create: $('crmNewTaskChk').checked, action: $('crmNewTaskAction').value.trim(), dueDate: $('crmNewTaskDue').value },
      }, ctxBody());
      await wbFetch('/api/chat-sync/commit', { method: 'POST', body: body });
      showToast('✅ 新客户已建档并绑定');
      $('crmCreatePreview').classList.add('hidden');
      $('crmDupBox').classList.add('hidden');
      await loadWorkbenchContext();
      await syncMatchWithWorkbench();
    } catch (err) {
      if (err && err.status === 409 && err.data && err.data.duplicateClient) {
        state.dupCandidate = err.data.duplicateClient;
        $('crmDupText').textContent = err.data.error || '工作台已有相似客户';
        $('crmDupBox').classList.remove('hidden');
      } else showToast('建档失败：' + err.message);
    }
    finally { btn.disabled = false; btn.textContent = '✅ 确认建档并绑定'; }
  }

  // ---------- 读取当前标签页（兼容原生侧边栏 & 网页内嵌抽屉） ----------
  function sendToHost(type) {
    return new Promise(function (resolve) {
      var reqId = 'req_' + (++hostReqSeq);
      var timer = setTimeout(function () {
        pendingHostReqs.delete(reqId);
        resolve({ ok: false, error: 'host-timeout' });
      }, 4000);
      pendingHostReqs.set(reqId, function (payload) {
        clearTimeout(timer);
        resolve(payload || { ok: false, error: 'empty-response' });
      });
      try {
        window.parent.postMessage({ source: 'wa-drawer-frame', type: type, reqId: reqId }, parentOrigin);
      } catch (e) {
        clearTimeout(timer);
        pendingHostReqs.delete(reqId);
        resolve({ ok: false, error: String(e && e.message ? e.message : e) });
      }
    });
  }
  if (isEmbedded) {
    window.addEventListener('message', function (event) {
      if (event.source !== window.parent || event.origin !== parentOrigin) return;
      var msg = event.data;
      if (!msg || msg.source !== 'wa-drawer-host') return;
      if (msg.type === 'WA_FRAME_REPLY' && msg.reqId && pendingHostReqs.has(msg.reqId)) {
        var fn = pendingHostReqs.get(msg.reqId);
        pendingHostReqs.delete(msg.reqId);
        fn(msg.payload);
        return;
      }
      if (msg.type === 'WA_CHAT_CHANGED' || msg.type === 'WA_DRAWER_OPENED') {
        // 如果用户正在编辑待确认的同步/建档表单，避免切换时误清空草稿
        var editingSync = !$('crmSyncPreview').classList.contains('hidden');
        var editingCreate = !$('crmCreatePreview').classList.contains('hidden');
        if (msg.type === 'WA_CHAT_CHANGED' && (editingSync || editingCreate)) return;
        clearTimeout(autoRefreshTimer);
        autoRefreshTimer = setTimeout(function () { refresh(); }, 260);
      }
    });
  }

  function getActiveTab() {
    return new Promise(function (resolve, reject) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(tabs && tabs[0] ? tabs[0] : null);
      });
    });
  }
  function sendToTab(tabId, message, frameId) {
    return new Promise(function (resolve) {
      var options = {};
      if (typeof frameId === 'number') options.frameId = frameId;
      chrome.tabs.sendMessage(tabId, message, options, function (response) {
        if (chrome.runtime.lastError) return resolve({ ok: false, error: chrome.runtime.lastError.message });
        resolve(response || { ok: false, error: 'empty-response' });
      });
    });
  }
  function getAllFrames(tabId) {
    return new Promise(function (resolve) {
      try {
        chrome.webNavigation.getAllFrames({ tabId: tabId }, function (frames) {
          if (chrome.runtime.lastError) return resolve([]);
          resolve(frames || []);
        });
      } catch (e) { resolve([]); }
    });
  }
  function detectMode(url) {
    if (/^https:\/\/(message|onetalk)\.alibaba\.com\//.test(url || '')) return 'alibaba';
    if (/^https:\/\/web\.whatsapp\.com\//.test(url || '')) return 'whatsapp';
    return 'none';
  }
  function scoreResult(data) {
    if (!data || !data.ok) return -1;
    var score = 0;
    if (data.pageType === 'chat-detail') score += 100;
    if (data.pageType === 'buyer-only') score += 40;
    if (data.pageType === 'conversation-list') score += 10;
    if (data.conversation && data.conversation.buyer && data.conversation.buyer.name) score += 60;
    score += Math.min((data.stats && data.stats.messageCount) || 0, 200) * 2;
    score += Math.min((data.conversations && data.conversations.length) || 0, 100);
    return score;
  }
  async function readBestAli(tabId) {
    var frames = await getAllFrames(tabId);
    if (!frames.length) return { ok: false, error: 'no-frames' };
    var best = null, bestScore = -1, firstFailure = null;
    for (var i = 0; i < frames.length; i++) {
      var frame = frames[i];
      var result = await sendToTab(tabId, { type: 'ALI_CS_READ' }, frame.frameId);
      if (!result || !result.ok) { if (!firstFailure) firstFailure = result; continue; }
      var score = scoreResult(result);
      if (score > bestScore) { bestScore = score; best = result; state.frameId = frame.frameId; }
    }
    return best || firstFailure || { ok: false, error: 'no-reader' };
  }

  async function refresh() {
    setStatus('读取中…', 'badge-blue');
    try {
      if (isEmbedded) {
        state.mode = 'whatsapp';
        var embeddedRaw = await sendToHost('WA_CS_READ');
        if (!embeddedRaw || !embeddedRaw.ok) {
          resetView('whatsapp');
          setStatus('等待打开会话', 'badge-gray');
          if (embeddedRaw && embeddedRaw.hint) showToast(embeddedRaw.hint);
          return;
        }
        applyNormalized(normalizeWA(embeddedRaw));
        return;
      }
      var tab = await getActiveTab();
      var mode = detectMode(tab && tab.url);
      state.mode = mode;
      if (mode === 'none') {
        state.tabId = null; state.frameId = null;
        resetView('none');
        setStatus('不在支持页面', 'badge-gray');
        return;
      }
      state.tabId = tab.id;
      var raw;
      if (mode === 'whatsapp') raw = await sendToTab(tab.id, { type: 'WA_CS_READ' });
      else raw = await readBestAli(tab.id);
      if (!raw || !raw.ok) {
        resetView(mode);
        setStatus('请刷新页面', 'badge-gray');
        showToast(raw && (raw.hint || raw.error) ? (raw.hint || '读取失败：' + raw.error) : '请打开客户会话并刷新页面');
        return;
      }
      applyNormalized(mode === 'whatsapp' ? normalizeWA(raw) : normalizeALI(raw));
    } catch (err) {
      resetView('none');
      setStatus('读取失败', 'badge-gray');
      showToast(String(err && err.message ? err.message : err));
    }
  }

  function currentJson() {
    if (!state.ok) return '';
    return JSON.stringify({
      mode: state.mode, url: state.url, conversation: { buyer: state.buyer },
      messages: state.messages, stats: state.stats,
    }, null, 2);
  }
  async function copyText(text, okText) {
    try { await navigator.clipboard.writeText(text); showToast(okText || '已复制'); }
    catch (e) {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove(); showToast(okText || '已复制');
    }
  }
  function downloadJson() {
    var json = currentJson();
    if (!json) return showToast('还没有可导出的数据');
    var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var name = (state.display && (state.display.name || state.display.ident)) || state.mode;
    a.href = url;
    a.download = (state.mode === 'whatsapp' ? 'WhatsApp_' : '阿里_') + String(name).replace(/[\\/:*?"<>|]/g, '_') + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    showToast('已下载 JSON');
  }
  async function diagnose() {
    var result;
    if (isEmbedded) {
      result = await sendToHost('WA_CS_DIAGNOSE');
    } else {
      if (!state.tabId) return showToast('请先刷新读取一个会话');
      var type = state.mode === 'alibaba' ? 'ALI_CS_DIAGNOSE' : 'WA_CS_DIAGNOSE';
      var frameId = state.mode === 'alibaba' ? state.frameId : undefined;
      result = await sendToTab(state.tabId, { type: type }, frameId);
    }
    var out = $('diagnoseOutput');
    var text = JSON.stringify(result, null, 2);
    out.textContent = text;
    out.classList.remove('hidden');
    await copyText(text, '脱敏结构已复制');
  }

  function bindEvents() {
    $('refreshBtn').addEventListener('click', refresh);
    if (isEmbedded) {
      var closeBtn = $('drawerCloseBtn');
      if (closeBtn) {
        closeBtn.classList.remove('hidden');
        closeBtn.addEventListener('click', function () {
          try { window.parent.postMessage({ source: 'wa-drawer-frame', type: 'WA_DRAWER_CLOSE' }, parentOrigin); } catch (e) {}
        });
      }
    }
    $('copyJsonBtn').addEventListener('click', function () { var j = currentJson(); j ? copyText(j, 'JSON 已复制') : showToast('还没有可复制的数据'); });
    $('downloadJsonBtn').addEventListener('click', downloadJson);
    $('diagnoseBtn').addEventListener('click', diagnose);

    $('wbOptionsBtn').addEventListener('click', function () {
      if (isEmbedded && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: 'WB_OPEN_OPTIONS' }).catch(function () { showToast('无法打开设置页'); });
        return;
      }
      try { chrome.runtime.openOptionsPage(); } catch (e) { showToast('无法打开设置页'); }
    });
    $('wbToggleBtn').addEventListener('click', function () { $('wbPanel').classList.toggle('hidden'); });
    $('wbOpenBtn').addEventListener('click', function () {
      var url = state.activeUrl || state.wbUrl;
      if (isEmbedded && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: 'WB_OPEN_TAB', url: url }).catch(function () {});
        return;
      }
      chrome.tabs.create({ url: url });
    });
    $('wbReconnectBtn').addEventListener('click', async function () {
      state.wbUrl = normalizeWbUrl($('wbUrlInput').value);
      state.wbFallbackUrl = normalizeWbUrl($('wbFallbackInput').value, true);
      state.activeUrl = '';
      await storageSet({ wbUrl: state.wbUrl, wbFallbackUrl: state.wbFallbackUrl });
      var ok = await loadWorkbenchContext();
      if (ok && state.ok) syncMatchWithWorkbench();
      showToast(ok ? '已连接工作台（' + (state.activeRoute || '默认') + '）' : '未能连接工作台，请检查地址或登录');
    });
    $('wbLoginBtn').addEventListener('click', async function () {
      var username = $('wbUsername').value.trim();
      var password = $('wbPassword').value;
      if (!username || !password) return showToast('请输入用户名和密码');
      state.wbUrl = normalizeWbUrl($('wbUrlInput').value);
      state.wbFallbackUrl = normalizeWbUrl($('wbFallbackInput').value, true);
      await storageSet({ wbUrl: state.wbUrl, wbFallbackUrl: state.wbFallbackUrl });
      try {
        var target = await resolveActiveUrl();
        if (!target) throw new Error('内网与备用隧道均无法连接');
        var res = await wbFetch('/api/login', { method: 'POST', body: { username: username, password: password } });
        state.wbToken = res.token || '';
        await storageSet({ wbUrl: state.wbUrl, wbFallbackUrl: state.wbFallbackUrl, wbToken: state.wbToken });
        $('wbPassword').value = '';
        await loadWorkbenchContext();
        $('wbPanel').classList.add('hidden');
        if (state.ok) syncMatchWithWorkbench();
        showToast('登录成功（' + (state.activeRoute || '默认') + '）');
      } catch (err) { showToast('登录失败：' + err.message); }
    });
    $('wbLogoutBtn').addEventListener('click', async function () {
      state.wbToken = '';
      await storageSet({ wbToken: '' });
      await loadWorkbenchContext();
      renderMatchState();
    });

    $('crmInquirySelect').addEventListener('change', updateSyncInqVisibility);
    $('crmSyncTaskChk').addEventListener('change', function () { $('crmSyncTaskFields').classList.toggle('hidden', !$('crmSyncTaskChk').checked); });
    $('crmNewInqChk').addEventListener('change', function () { $('crmNewInqBox').classList.toggle('hidden', !$('crmNewInqChk').checked); });
    $('crmNewTaskChk').addEventListener('change', function () { $('crmNewTaskBox').classList.toggle('hidden', !$('crmNewTaskChk').checked); });

    $('crmRebindToggleBtn').addEventListener('click', function () { $('crmRebindBox').classList.toggle('hidden'); });
    $('crmRebindCancelBtn').addEventListener('click', function () { $('crmRebindBox').classList.add('hidden'); });
    $('crmRebindSearch').addEventListener('input', function () { populateClientSelect($('crmRebindSelect'), (state.wbContext && state.wbContext.clients) || [], this.value); });
    $('crmRebindSaveBtn').addEventListener('click', function () { bindExistingClient($('crmRebindSelect').value); });
    $('crmBindSearch').addEventListener('input', function () { populateClientSelect($('crmBindSelect'), (state.wbContext && state.wbContext.clients) || [], this.value); });
    $('crmBindBtn').addEventListener('click', function () { bindExistingClient($('crmBindSelect').value); });

    $('crmAnalyzeSyncBtn').addEventListener('click', analyzeForSync);
    $('crmCommitSyncBtn').addEventListener('click', commitSync);
    $('crmCancelSyncBtn').addEventListener('click', function () { $('crmSyncPreview').classList.add('hidden'); });
    $('crmSyncCopyReply').addEventListener('click', function () { copyText($('crmSyncReplyText').textContent || '', '回复建议已复制'); });

    $('crmAnalyzeCreateBtn').addEventListener('click', analyzeForCreate);
    $('crmCommitCreateBtn').addEventListener('click', function () { commitCreate(false); });
    $('crmCancelCreateBtn').addEventListener('click', function () { $('crmCreatePreview').classList.add('hidden'); });
    $('crmNewCopyReply').addEventListener('click', function () { copyText($('crmNewReplyText').textContent || '', '回复建议已复制'); });
    $('crmDupBindBtn').addEventListener('click', function () { if (state.dupCandidate && state.dupCandidate.id) bindExistingClient(state.dupCandidate.id); });
    $('crmDupForceBtn').addEventListener('click', function () { commitCreate(true); });
  }

  async function init() {
    bindEvents();
    var saved = await storageGet(['wbUrl', 'wbFallbackUrl', 'wbToken']);
    if (saved.wbUrl) state.wbUrl = normalizeWbUrl(saved.wbUrl);
    if (saved.wbFallbackUrl) state.wbFallbackUrl = normalizeWbUrl(saved.wbFallbackUrl, true);
    if (saved.wbToken) state.wbToken = saved.wbToken;
    await loadWorkbenchContext();
    await refresh();
  }

  init();
})();
