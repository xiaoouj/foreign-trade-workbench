// ====== 设置页 / 主题配色 / 批量导入 模块 ======
// 依赖 app.js 的全局：LS, toast, esc, api, openModal, closeModal, switchView, loadAll,
//   openUserMgmt, currentUser, $, $$；ai.js 的 openAiSettings（调用时检测）。

// Appearance is initialized in the document head to avoid a flash of the wrong theme.

// ================= 设置页 =================
function renderSettings() {
  const view = $('#view-settings');
  if (!view || typeof currentUser === 'undefined' || !currentUser) return;
  const actor = currentUser.id;
  const canAddOrderCategory = ['admin', 'manager'].includes(currentUser.role);
  const mark = path => `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  const arrow = mark('m9 6 6 6-6 6');
  const manage = (id, title, info, action) => `
    <button type="button" class="pref-link" id="${id}">
      <span class="pref-label">${title}</span><span class="pref-info">${info}</span>
      <span class="pref-action">${action}${arrow}</span>
    </button>`;
  view.innerHTML = `
    <h2 class="pref-title">系统设置</h2>
    <div class="pref-sheet">
      <section class="pref-group" aria-labelledby="prefLooks" id="appearanceSettings">
        <div class="pref-head">
          <h3 id="prefLooks">${mark('M4 3.5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2ZM12 17.5V21m-4 0h8')}界面外观</h3>
          <p>更改立即生效，仅保存在此浏览器。</p>
          <button type="button" data-appearance-reset>恢复默认外观</button>
        </div>
        <div class="pref-fields"></div>
      </section>
      <section class="pref-group" id="sidebarBrandSettings" aria-labelledby="sidebarBrandHeading"></section>
      <section class="pref-group" aria-labelledby="prefBusiness">
        <div class="pref-head">
          <h3 id="prefBusiness">${mark('m3 7 9-4 9 4-9 4-9-4Zm0 5 9 4 9-4M3 17l9 4 9-4')}业务选项</h3>
          <p>维护团队共用的分类与来源。</p>
        </div>
        <div class="pref-fields">
          <div class="pref-row pref-business">
            <div class="pref-label" id="prefOrders">订单大类</div>
            <div class="pref-edit">
              <div class="pref-tags" id="orderCategoryTags" aria-label="现有订单大类"></div>
              <p class="pref-info">用于订单、报价录入和订单分析。</p>
              ${canAddOrderCategory ? `<form class="pref-entry" id="addOrderCategory">
                <input id="newOrderCategory" aria-label="订单大类名称" placeholder="输入新大类名称" required>
                <button class="btn-primary" type="submit">新增大类</button>
              </form>` : '<p class="pref-info pref-entry">由管理员或经理维护。</p>'}
              <div class="pref-info" id="orderCategoryStatus" role="status"></div>
            </div>
          </div>
          <div class="pref-row pref-business">
            <div class="pref-label" id="prefSources">询盘来源</div>
            <div class="pref-edit">
              <div class="pref-tags" id="inqSrcTags" aria-label="现有询盘来源"></div>
              <p class="pref-info">添加或移除来源后，点击保存生效。</p>
              <div class="pref-entry">
                <input id="inqSrcInput" aria-label="询盘来源名称" placeholder="输入新来源名称" />
                <button class="btn-mini" type="button" id="inqSrcAdd">添加</button>
                <button class="btn-save" type="button" id="inqSrcSave">保存</button>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section class="pref-group" aria-labelledby="prefManage">
        <div class="pref-head">
          <h3 id="prefManage">${mark('M12 2.5 21 6v5c0 5.3-4 8.8-9 11-5-2.2-9-5.7-9-11V6l9-3.5Zm-4 9.2 2.7 2.7L16 9')}系统管理</h3>
          <p>管理账号、接口和客户数据。</p>
        </div>
        <div class="pref-fields pref-links">
          ${manage('setUsers','用户与权限','管理团队成员的账号和角色','管理用户')}
          ${manage('setAi','AI 助手接口','连接 Ollama 或兼容 OpenAI 的服务','配置接口')}
          ${manage('setImpClients','导入客户记录','直接粘贴表格，或选择 TXT、CSV、Excel 文件','导入客户')}
        </div>
      </section>
      <footer class="pref-about">${mark('M5 4h14l3 11v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-4L5 4Zm-3 11h20M6 17.5h.1m3 0h.1')}外贸人工作台 · 业务数据保存在内网 NAS</footer>
    </div>
  `;
  window.FTWAppearance?.controls(view.querySelector('#appearanceSettings'));
  window.FTWSidebarBrand.mount(view.querySelector('#sidebarBrandSettings'), canAddOrderCategory);
  $('#setAi').onclick = () => { if (typeof openAiSettings === 'function') openAiSettings(); };
  $('#setUsers').onclick = () => openUserMgmt();
  $('#setImpClients').onclick = () => openImportModal('clients');

  const categoryTags = view.querySelector('#orderCategoryTags');
  const categoryStatus = view.querySelector('#orderCategoryStatus');
  const categoryForm = view.querySelector('#addOrderCategory');
  const categoryRules = window.FTWOrderAnalysis;
  const isCurrent = () => categoryTags.isConnected && currentUser?.id === actor;
  const refreshCategoryTags = () => {
    categoryTags.innerHTML = categoryRules.categories.map(name => `<span class="attach-tag">${esc(name)}</span>`).join('');
  };
  refreshCategoryTags();
  categoryForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const input = categoryForm.querySelector('input');
    const button = categoryForm.querySelector('button');
    if (button.disabled) return;
    const name = input.value;
    if (!categoryRules.validCategoryName(name)) {
      categoryStatus.textContent = '请输入 1–40 个字符的分类名称，避免使用「待归类」等保留名称。';
      input.focus();
      return;
    }
    button.disabled = true;
    input.readOnly = true;
    categoryStatus.textContent = '正在保存…';
    try {
      const response = await api('/api/settings/order-categories', {method: 'POST', body: JSON.stringify({name})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '保存失败，请重试。');
      if (currentUser?.id !== actor) return;
      applyOrderCategorySettings(result);
      if (!isCurrent()) return;
      refreshCategoryTags();
      input.value = '';
      categoryStatus.textContent = `已新增「${result.category}」。`;
    } catch (error) {
      if (isCurrent()) categoryStatus.textContent = error.name === 'AbortError' ? '请求超时，请重新打开设置核对。' : (error.message || '保存失败，请重试。');
    } finally {
      button.disabled = false;
      input.readOnly = false;
    }
  });

  // 询盘来源编辑
  let inqSources = [];
  const wrap = view.querySelector('#inqSrcTags');
  const refreshSrcTags = () => {
    wrap.innerHTML = inqSources.map((s, i) => `<span class="attach-tag">${esc(s)} <button class="attach-del" type="button" aria-label="移除 ${esc(s)}" data-si="${i}">&times;</button></span>`).join('');
    wrap.querySelectorAll('.attach-del').forEach((b) => b.addEventListener('click', () => {
      inqSources.splice(Number(b.dataset.si), 1);
      refreshSrcTags();
    }));
  };
  const loadSrc = async () => {
    try {
      const r = await api('/api/settings');
      if (!r.ok) throw new Error('读取设置失败');
      const settings = await r.json();
      if (!isCurrent()) return;
      applyOrderCategorySettings(settings);
      refreshCategoryTags();
      inqSources = (settings.inquirySources || []).slice();
    } catch {
      if (isCurrent() && !categoryStatus.textContent) categoryStatus.textContent = '暂时无法读取最新分类，请重新打开设置。';
      inqSources = ['阿里巴巴', '官网', '展会', 'Google', 'LinkedIn', '客户介绍', '其他'];
    }
    if (isCurrent()) refreshSrcTags();
  };
  loadSrc();
  $('#inqSrcAdd').onclick = () => {
    const v = $('#inqSrcInput').value.trim();
    if (!v) return;
    if (!inqSources.includes(v)) { inqSources.push(v); refreshSrcTags(); }
    $('#inqSrcInput').value = '';
  };
  $('#inqSrcSave').onclick = async () => {
    try {
      const r = await api('/api/settings', { method: 'PUT', body: JSON.stringify({ inquirySources: inqSources }) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); toast('保存失败：' + (j.error || r.status)); return; }
      toast('来源已保存');
    } catch { toast('保存失败'); }
  };
}

// 进入设置页时渲染（app.js activateView 钩子）—— 包裹方式保留前序钩子链，避免覆盖其它模块的视图钩子
window.onViewActivated = (function (orig) {
  return function (view) {
    if (orig) { try { orig(view); } catch (e) { console.error('onViewActivated', e); } }
    if (view === 'settings') renderSettings();
  };
})(window.onViewActivated);
// A fast session restore can activate a bookmarked view before this module loads.
if (document.querySelector('#view-settings.active:empty')) renderSettings();

// ================= 批量导入（客户 / 沟通记录） =================
const IMPORT_SCHEMAS = {
  clients: {
    title: '导入客户记录',
    tip: '每行一个客户，列顺序：公司, 国家, 联系人, 邮箱, 电话, 来源（后面的列可省略）。支持从 Excel 直接复制粘贴。',
    keys: ['company', 'country', 'contactName', 'contactEmail', 'contactPhone', 'source'],
    headers: { '公司': 'company', 'company': 'company', '客户': 'company', '客户名称': 'company', '国家': 'country', 'country': 'country', '联系人': 'contactName', '邮箱': 'contactEmail', 'email': 'contactEmail', '电话': 'contactPhone', '手机': 'contactPhone', '来源': 'source' },
    required: 'company',
    url: '/api/clients/import',
    reload: () => loadAll(),
  },
  comms: {
    title: '导入沟通记录',
    tip: '每行一条记录，列顺序：客户, 通道, 日期, 内容（通道可选：微信/WhatsApp/电话/邮件/其他；也可以只用 客户,内容 两列）。',
    keys: ['clientName', 'channel', 'date', 'content'],
    headers: { '客户': 'clientName', '公司': 'clientName', '通道': 'channel', '渠道': 'channel', '日期': 'date', '内容': 'content', '记录': 'content', '小结': 'summary' },
    required: 'content',
    url: '/api/comms/import',
    reload: () => { if (typeof loadComms === 'function') loadComms(); },
  },
};
const COMM_CHANNEL_SET = ['微信', 'WhatsApp', '电话', '邮件', '其他'];

function parseDelimitedText(text, schema) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const delim = lines[0].includes('\t') ? '\t' : (lines[0].split(',').length > 1 ? ',' : '\t');
  const rows = lines.map((l) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, '')));
  // 首行若能映射到已知字段则视为表头，按表头定位列；否则按默认列顺序
  const headMap = rows[0].map((h) => schema.headers[h] || schema.headers[String(h).toLowerCase()] || null);
  const hasHeader = headMap.some(Boolean);
  const out = [];
  for (const row of hasHeader ? rows.slice(1) : rows) {
    const rec = {};
    row.forEach((cell, i) => {
      const key = hasHeader ? headMap[i] : schema.keys[i];
      if (key && cell) rec[key] = cell;
    });
    if (rec.channel && !COMM_CHANNEL_SET.includes(rec.channel)) rec.channel = '其他';
    if (rec[schema.required]) out.push(rec);
  }
  return out;
}

function loadSheetJS() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Excel 解析组件加载失败（需要外网访问 jsdelivr）'));
    document.head.appendChild(s);
  });
}

async function parseImportFile(file, schema) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    await loadSheetJS();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    const headMap = (rows[0] || []).map((h) => schema.headers[String(h).trim()] || null);
    const hasHeader = headMap.some(Boolean);
    const out = [];
    for (const row of hasHeader ? rows.slice(1) : rows) {
      const rec = {};
      (row || []).forEach((cell, i) => {
        const key = hasHeader ? headMap[i] : schema.keys[i];
        const v = String(cell ?? '').trim();
        if (key && v) rec[key] = v;
      });
      if (rec.channel && !COMM_CHANNEL_SET.includes(rec.channel)) rec.channel = '其他';
      if (rec[schema.required]) out.push(rec);
    }
    return out;
  }
  return parseDelimitedText(await file.text(), schema);
}

// 结构化导入（客户 / 沟通记录）的弹窗内容，抽成可复用的片段，
// 供「设置导入」与「统一导入弹窗（聊天记录 / 沟通记录切换）」共用。
function importBodyHtml(schema) {
  return `
    <div class="field full muted" style="font-size:12px">${schema.tip}</div>
    <div class="field full"><label>方式一：粘贴文本</label>
      <textarea id="impText" rows="7" placeholder="从 Excel / 记事本复制内容粘贴到这里"></textarea>
      <label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-size:13px;cursor:pointer">
        <input type="checkbox" id="impAI" /> 用 AI 自动提取字段（需已配置 AI 接口）
      </label>
      <button id="impAIBtn" class="btn-mini" style="margin-top:6px;display:none" type="button">✨ AI 解析并填入</button>
    </div>
    <div class="field full"><label>方式二：选择文件（.txt / .csv / .xlsx）</label>
      <input type="file" id="impFile" accept=".txt,.csv,.tsv,.xlsx,.xls" />
    </div>
    <div id="impPreview" class="field full muted" style="font-size:12px"></div>
    <div class="modal-foot">
      <button type="button" class="btn-ghost" id="impCancel">取消</button>
      <button type="button" class="btn-save" id="impGo" disabled>导入</button>
    </div>`;
}

function wireImportBody(type, schema, root) {
  const $ = (s) => root.querySelector(s);
  let parsed = [];
  const preview = (list) => {
    parsed = list;
    $('#impPreview').innerHTML = list.length
      ? `✅ 解析出 <b>${list.length}</b> 条记录，前 3 条：<br>` + list.slice(0, 3).map((r) => `<code>${esc(JSON.stringify(r)).slice(0, 120)}</code>`).join('<br>')
      : '暂无可导入记录';
    $('#impGo').disabled = !list.length;
  };
  $('#impAI').addEventListener('change', () => { $('#impAIBtn').style.display = $('#impAI').checked ? '' : 'none'; });
  $('#impAIBtn').addEventListener('click', async () => {
    const rawText = $('#impText').value.trim();
    if (!rawText) { toast('请先粘贴待解析的文本'); return; }
    $('#impAIBtn').disabled = true; $('#impAIBtn').textContent = '⏳ 解析中…';
    try {
      const prompt = type === 'clients'
        ? `从以下文本中提取客户信息，返回 JSON 数组 [{company, country, contactName, contactEmail, contactPhone, source}]。文本可以是邮件签名、WhatsApp 对话、名片文字、Excel 片段等。只提取明确存在的字段，缺失的字段留空。不要编造，不要多解释。`
        : `从以下文本中提取沟通记录，返回 JSON 数组 [{clientName, channel, date, content}]。channel 必须是"微信"/"WhatsApp"/"电话"/"邮件"/"其他"之一。只提取明确存在的字段，缺失的字段留空。`;
      const r = await api('/api/ai/chat', {
        method: 'POST', body: JSON.stringify({ messages: [
          { role: 'system', content: prompt },
          { role: 'user', content: rawText.slice(0, 15000) }
        ], stream: false, jsonMode: true, temperature: 0.1 })
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        if (r.status === 503 || r.status === 502)
          toast('AI 解析失败：请先在「设置 → AI 助手接口」中配置 AI 服务');
        else
          toast('AI 解析失败：' + (j.error || r.status));
        return;
      }
      const j = await r.json();
      const content = j.choices?.[0]?.message?.content || j.content || '';
      let extracted;
      try { extracted = JSON.parse(content); } catch {
        // 尝试从内容中提取 JSON 数组
        const m = content.match(/\[[\s\S]*\]/);
        if (m) extracted = JSON.parse(m[0]);
        else { toast('AI 返回的内容无法解析，请检查 AI 服务是否正常运行'); return; }
      }
      if (!Array.isArray(extracted) || !extracted.length) { toast('AI 未提取到有效记录，请检查文本内容是否正确'); return; }
      // 填充到 textarea 并解析，让用户可以在预览中人工校正
      const header = schema.keys.join('\t');
      const rows = extracted.map((rec) => schema.keys.map((k) => rec[k] || '').join('\t')).join('\n');
      $('#impText').value = header + '\n' + rows;
      preview(extracted);
      toast(`AI 提取出 ${extracted.length} 条记录，已填入预览区，请核对后导入`);
    } catch (err) {
      toast('AI 解析异常：' + (err.message || err));
    } finally {
      $('#impAIBtn').disabled = false; $('#impAIBtn').textContent = '✨ AI 解析并填入';
    }
  });
  $('#impText').addEventListener('input', (e) => preview(parseDelimitedText(e.target.value, schema)));
  $('#impFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { preview(await parseImportFile(f, schema)); } catch (err) { toast(err.message); }
  });
  $('#impCancel').onclick = closeModal;
  $('#impGo').onclick = async () => {
    $('#impGo').disabled = true;
    try {
      const r = await api(schema.url, { method: 'POST', body: JSON.stringify({ records: parsed }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      toast(`导入完成：新增 ${j.added} 条` + (j.skipped ? `，跳过 ${j.skipped} 条` : ''));
      closeModal();
      schema.reload();
    } catch (err) {
      toast('导入失败：' + err.message);
      $('#impGo').disabled = false;
    }
  };
}

function openImportModal(type) {
  const schema = IMPORT_SCHEMAS[type];
  openModal('' + schema.title, `<div id="impRoot">${importBodyHtml(schema)}</div>`, { plain: true, noFooter: true });
  wireImportBody(type, schema, document.getElementById('impRoot'));
}

// 客户页 / 沟通页的「导入」按钮入口（settings.js 在 app.js 之后加载，DOM 已就绪）
(function bindImportEntries() {
  const ci = document.getElementById('clientImport');
  if (ci) ci.onclick = () => openImportModal('clients');
  const cm = document.getElementById('commImport');
  if (cm) cm.onclick = () => openUnifiedImport('comms');
})();
