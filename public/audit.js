// 操作日志仅对管理员开放。
const AUDIT_TABLES = {
  clients: '客户资料', orders: '订单数据', quotations: '报价管理', inquiries: '询盘 / 商机',
  shipments: '出货', products: '产品库', emails: '开发信', comms: '沟通', 'comm-templates': '话术',
  suppliers: '供应商', 'supplier-file': '供应商资料', finance: '财务', exceptions: '异常',
  users: '用户管理', settings: '系统设置', auth: '登录', 'system-notices': '系统通知', 'inquiry-draft': '询盘草稿',
  'inquiry-mcp-token': '询盘 MCP', 'chat-sync': '会话同步', 'chat-bindings': '会话绑定'
};
const AUDIT_ACTIONS = { create: '新增', update: '修改', delete: '删除', login: '登录', denied: '越权拦截', merge: '合并' };
const AUDIT_ROLES = { admin: '管理员', manager: '经理', sales: '业务员', finance: '财务' };
const AUDIT_PAGE_SIZE = 30;
const AUDIT_EXPORT_LIMIT = 2000;
const auditDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit'
});
const auditLabel = (labels, value) => Object.hasOwn(labels, value) ? labels[value] : value || '—';
const auditNumber = n => Number(n).toLocaleString('zh-CN');

function auditNote(row) {
  if (!row.summary) return '这条历史记录未保存操作说明';
  if (row.table === 'products' && /^(更新产品档案|停用产品|整理历史报价明细|批量更新\s*\d+\s*个产品|合并产品，原档案和旧报价快照保留)$/.test(row.summary)) {
    return '这条历史记录未保存具体改动';
  }
  return '';
}

function auditRows(items) {
  return items.map(row => {
    const date = new Date(Number(row.ts) || NaN);
    const [day, time] = Number.isNaN(+date) ? ['—', ''] : auditDate.format(date).split(' ');
    const color = {create: 'ok', update: 'info', delete: 'danger', login: 'info', denied: 'danger', merge: 'warn'}[row.action] || 'info';
    const note = auditNote(row);
    return `<tr role="row">
      <td role="cell" class="aud-when"><b>${esc(day)}</b><small>${esc(time)}</small></td>
      <td role="cell" class="aud-who"><b>${esc(row.userName || row.userId || '—')}</b><small>${esc(auditLabel(AUDIT_ROLES, row.role))}</small></td>
      <td role="cell" class="aud-operation"><span class="badge ${color}">${esc(auditLabel(AUDIT_ACTIONS, row.action))}</span><small>${esc(auditLabel(AUDIT_TABLES, row.table))}</small></td>
      <td role="cell" class="aud-summary">
        ${row.summary ? `<div>${esc(row.summary)}</div>` : ''}
        ${note ? `<small>${esc(note)}</small>` : ''}
        ${row.currentSubject ? `<small>当前产品档案 · ${esc(row.currentSubject)}</small>` : ''}
        ${row.recordId ? `<small class="aud-record">记录编号 <span>${esc(row.recordId)}</span></small>` : ''}
      </td>
    </tr>`;
  }).join('');
}

function auditOptions(labels, defaultLabel) {
  return `<option value="">${defaultLabel}</option>` + Object.entries(labels)
    .map(([key, label]) => `<option value="${esc(key)}">${esc(label)}</option>`).join('');
}

async function renderAudit() {
  const section = document.getElementById('view-audit');
  if (!section) return;
  if (currentUser?.role !== 'admin') {
    section.innerHTML = '<div class="empty">仅管理员可查看操作日志</div>';
    return;
  }
  const actor = currentUser.id;
  if (!allUsers.length) { try { await loadUsers(); } catch {} }
  if (currentUser?.id !== actor || currentUser?.role !== 'admin' || !section.classList.contains('active')) return;
  const userOptions = Object.fromEntries(allUsers.map(user => [user.id, user.name || user.username || user.id]));
  section.innerHTML = `<div class="audit-page">
    <div class="audit-heading">
      <div><h2>操作日志</h2><p>按操作人、模块或日期追查业务记录的改动。仅管理员可查看。</p></div>
      <button type="button" class="btn-ghost" id="audExport" disabled>导出 CSV</button>
    </div>
    <form class="audit-filter" id="audFilters" aria-label="筛选操作日志">
      <label>操作人<select name="user" data-no-combo>${auditOptions(userOptions, '全部操作人')}</select></label>
      <label>模块<select name="table" data-no-combo>${auditOptions(AUDIT_TABLES, '全部模块')}</select></label>
      <label>动作<select name="action" data-no-combo>${auditOptions(AUDIT_ACTIONS, '全部动作')}</select></label>
      <label>开始日期<input name="from" type="date"></label>
      <label>结束日期<input name="to" type="date"></label>
      <div class="audit-filter-actions"><button type="submit" class="btn-primary">查询</button><button type="button" class="btn-ghost" id="audReset">重置</button></div>
    </form>
    <section class="audit-results" aria-labelledby="audHeading">
      <div class="audit-results-head"><h3 id="audHeading" tabindex="-1">日志记录</h3><span id="audCount" aria-live="polite"></span></div>
      <div id="audTableWrap"></div>
    </section>
  </div>`;
  const form = section.querySelector('#audFilters');
  const exportButton = section.querySelector('#audExport');
  const wrap = section.querySelector('#audTableWrap');
  const count = section.querySelector('#audCount');
  const heading = section.querySelector('#audHeading');
  let query = new URLSearchParams();
  let requestId = 0;
  let exporting = false;
  let total = 0;

  async function readPage(limit, offset, filters = query) {
    const params = new URLSearchParams(filters);
    params.set('limit', limit);
    params.set('offset', offset);
    const response = await api('/api/audit?' + params);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '请重试');
    return data;
  }

  async function draw(page, moveFocus = false) {
    const id = ++requestId;
    const offset = (page - 1) * AUDIT_PAGE_SIZE;
    total = 0;
    exportButton.disabled = true;
    count.textContent = '加载中…';
    wrap.setAttribute('aria-busy', 'true');
    try {
      const data = await readPage(AUDIT_PAGE_SIZE, offset);
      if (id !== requestId || !wrap.isConnected) return;
      total = data.total;
      const pages = Math.ceil(total / AUDIT_PAGE_SIZE);
      if (page > 1 && page > pages) return draw(Math.max(1, pages), moveFocus);
      count.textContent = '共 ' + auditNumber(total) + ' 条';
      exportButton.disabled = exporting || total === 0;
      if (!data.items.length) {
        wrap.innerHTML = '<div class="audit-empty">没有符合条件的操作日志</div>';
        return;
      }
      const navigation = pages > 1 ? `<nav class="audit-pages" aria-label="日志分页">${window.CRMPrototype.pageNav(page, pages, 'data-aud-page', 'page')}</nav>` : '';
      wrap.innerHTML = `<table class="audit-table" role="table" aria-label="操作日志列表">
        <thead role="rowgroup"><tr role="row"><th scope="col">操作时间</th><th scope="col">操作人</th><th scope="col">动作 / 模块</th><th scope="col">操作说明</th></tr></thead>
        <tbody role="rowgroup" id="auditBody">${auditRows(data.items)}</tbody>
      </table>
      <div class="audit-footer"><span>第 ${auditNumber(offset + 1)}–${auditNumber(offset + data.items.length)} 条 · 第 ${auditNumber(page)} / ${auditNumber(pages)} 页</span>${navigation}</div>`;
      if (moveFocus) heading.focus();
    } catch (error) {
      if (id !== requestId || !wrap.isConnected) return;
      count.textContent = '加载失败';
      wrap.innerHTML = `<div class="audit-empty">无法加载操作日志 · ${esc(error.message)}</div>`;
    } finally {
      if (id === requestId) wrap.removeAttribute('aria-busy');
    }
  }

  const fromInput = form.elements.namedItem('from');
  const toInput = form.elements.namedItem('to');
  toInput.addEventListener('input', () => toInput.setCustomValidity(''));
  fromInput.addEventListener('input', () => toInput.setCustomValidity(''));
  form.onsubmit = event => {
    event.preventDefault();
    const {user, table, action, from, to} = Object.fromEntries(new FormData(form));
    if (from && to && to < from) {
      toInput.setCustomValidity('结束日期不能早于开始日期');
      toInput.reportValidity();
      return;
    }
    query = new URLSearchParams();
    for (const [key, value] of Object.entries({user, table, action})) if (value) query.set(key, value);
    if (from) query.set('from', new Date(from + 'T00:00:00').getTime());
    if (to) query.set('to', new Date(to + 'T23:59:59.999').getTime());
    draw(1);
  };
  section.querySelector('#audReset').onclick = () => {
    form.reset();
    toInput.setCustomValidity('');
    query = new URLSearchParams();
    draw(1);
  };
  wrap.onclick = event => {
    const button = event.target.closest('[data-aud-page]');
    if (button && !button.disabled && !button.hasAttribute('aria-current') && !wrap.hasAttribute('aria-busy')) {
      draw(Number(button.dataset.audPage), true);
    }
  };
  exportButton.onclick = async () => {
    const filters = query;
    exporting = true;
    exportButton.disabled = true;
    try {
      const data = await readPage(AUDIT_EXPORT_LIMIT, 0, filters);
      if (!data.items.length) { toast('没有可导出的操作日志'); return; }
      const csvCell = value => {
        const text = String(value ?? '');
        const safe = /^(?:\s*[=+@-]|[\t\r\n])/.test(text) ? "'" + text : text;
        return '"' + safe.replace(/"/g, '""') + '"';
      };
      const header = ['时间', '操作人', '角色', '动作', '模块', '记录编号', '摘要', '补充说明', '当前产品档案'];
      const rows = data.items.map(row => [
        Number(row.ts) ? auditDate.format(new Date(Number(row.ts))) : '', row.userName || row.userId,
        auditLabel(AUDIT_ROLES, row.role), auditLabel(AUDIT_ACTIONS, row.action), auditLabel(AUDIT_TABLES, row.table),
        row.recordId, row.summary, auditNote(row), row.currentSubject
      ]);
      const csv = '\uFEFF' + [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
      const href = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
      const link = document.createElement('a');
      link.href = href;
      link.download = '操作日志_' + auditDate.format(new Date()).split(' ')[0] + '.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      toast(data.total > data.items.length
        ? '已导出最近 ' + auditNumber(data.items.length) + ' 条，可缩小日期范围继续导出'
        : '已导出 ' + auditNumber(data.items.length) + ' 条');
    } catch (error) {
      toast('导出失败 · ' + error.message);
    } finally {
      exporting = false;
      exportButton.disabled = total === 0;
    }
  };
  draw(1);
}

window.onViewActivated = (function (previous) {
  return function (view) {
    if (typeof previous === 'function') previous(view);
    if (view === 'audit') renderAudit();
  };
})(window.onViewActivated);
