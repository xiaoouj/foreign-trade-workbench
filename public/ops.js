// ====== 出货 / 物流 / 供应商 / 财务 模块 ======
// 数据接口与既有模块一致；owner 隔离由后端保证。

const SHIP_STATUS = ['待发货', '已发货', '在途', '已到港', '已签收'];
const FIN_TYPES = ['应收', '已收', '应付供应商', '其他'];

function opsClientPicker(record) {
  const list = typeof clients !== 'undefined' ? clients : [];
  const name = record.clientName || '';
  const selected = window.FTWClientCode ? window.FTWClientCode.find(list, record) : list.find(c => c.company === name);
  const legacy = name && !selected ? `<option value="${esc(name)}" selected>${esc(name)}</option>` : '';
  const options = list.map(c => `<option value="${esc(c.company)}" data-client-id="${esc(c.id)}" ${selected === c ? 'selected' : ''}>${esc(c.company)}</option>`);
  return `<div class="field"><label>客户</label><select name="clientName"><option value=""></option>${legacy}${options.join('')}</select></div>`;
}

function opsClientPayload(form, previous) {
  const fd = Object.fromEntries(new FormData(form).entries());
  const option = form.elements.clientName.selectedOptions[0];
  if (option?.dataset.clientId) fd.clientId = option.dataset.clientId;
  else if (previous.clientId && fd.clientName !== previous.clientName) fd.clientId = null;
  return fd;
}

function opsClientCell(record, clientFor) {
  const code = window.FTWClientCode?.label(clientFor?.(record));
  return esc(record.clientName || '-') + (code ? `<div class="muted">${esc(code)}</div>` : '');
}

function opsFilter(selector, clientFor) {
  const q = (document.querySelector(selector)?.value || '').trim().toLowerCase();
  return row => !q || window.FTWClientCode?.matches(clientFor?.(row),q) ||
    [row.clientName,row.orderNo,row.shipmentNo,row.trackingNo].some(v=>String(v||'').toLowerCase().includes(q));
}
document.querySelector('#shipClientSearch')?.addEventListener('input',renderShipments);
document.querySelector('#finClientSearch')?.addEventListener('input',renderFinance);

// ---------- 出货 / 物流 ----------
let shipments = [], shipmentSequence=0;
async function loadShipments() {
  const actor=currentUser?.id;
  const serial=++shipmentSequence;
  try {
    const r=await api('/api/shipments');
    const rows=r.ok?await r.json():[];
    if(actor!==currentUser?.id||serial!==shipmentSequence)return;
    shipments=rows;
    window.freightUI?.index(rows,r.ok&&r.headers.get('X-FTW-Freight')==='1');
  } catch {
    if(actor!==currentUser?.id||serial!==shipmentSequence)return;
    shipments=[]; window.freightUI?.index([],false);
  }
  if (document.querySelector('#view-order-detail.active') && typeof renderSalesOrder==='function') renderSalesOrder();

  renderShipments();
  if(document.querySelector('#view-orders.active')) renderOrders();
  if(document.querySelector('#view-finance.active')) renderFinance();
}
// 未出货订单（状态不是 已发货/已完成/已取消）
function orderHasShipment(orderNo) {
  return shipments.some((s) => s.orderNo && s.orderNo === orderNo);
}
function unshippedOrders() {
  if (typeof orders === 'undefined') return [];
  return orders.filter((o) => o.orderNo && !FTWOrderWorkflow.isCancelled(o) && !['已发货','已完成'].includes(o.status) && !orderHasShipment(o.orderNo));
}
function renderShipments() {
  const body = document.querySelector('#shipBody');
  if (!body) return;
  if (!shipments.length) { body.innerHTML = '<tr><td colspan="10" class="empty">暂无出货单，点击右上角新增</td></tr>'; return; }
  const clientFor = window.FTWClientCode?.index(typeof clients === 'undefined' ? [] : clients);
  const rows = shipments.filter(opsFilter('#shipClientSearch',clientFor));
  if (!rows.length) { body.innerHTML='<tr><td colspan="10" class="empty">没有找到匹配的出货单</td></tr>'; return; }
  body.innerHTML = rows.sort(newestRecords).map((s) => {
    const linkedOrder = (typeof orders !== 'undefined') ? orders.find((o) => o.orderNo && o.orderNo === s.orderNo) : null;
    return `<tr>
    <td>${esc(s.shipmentNo || '-')}</td>
    <td>${opsClientCell(s, clientFor)}</td>
    <td>${s.orderNo ? `<a class="link-name" data-detail-o="${esc(s.orderNo)}">${esc(s.orderNo)}</a>` : '-'}</td>
    <td><span class="stage st-${linkedOrder?.status || ''}">${esc(linkedOrder?.status || '-')}</span></td>
    <td><span class="stage st-${s.status || '待发货'}">${esc(s.status || '待发货')}</span></td>
    <td>${esc(s.carrier || '-')}</td>
    <td>${esc(s.trackingNo || '-')}</td>
    <td>${esc(s.eta || '-')}</td>
    <td>${esc(s.destination || '-')}</td>
    <td>
      ${window.freightUI?.button(s,linkedOrder)||''} <button class="link-btn" data-sh="${s.id}">编辑</button>
      <button class="link-btn" data-shdoc="${s.id}">单证</button>
      <button class="link-btn danger" data-shdel="${s.id}">删除</button>
    </td>
  </tr>`;
  }).join('');
  body.querySelectorAll('[data-sh]').forEach((b) => b.onclick = () => openShipmentModal(b.dataset.sh));
  body.querySelectorAll('[data-shdoc]').forEach((b) => b.onclick = () => openShipDoc(b.dataset.shdoc));
  body.querySelectorAll('[data-shdel]').forEach((b) => b.onclick = async () => {
    if (confirm('确认删除该出货单？')) { const r=await api('/api/shipments/' + b.dataset.shdel, { method: 'DELETE' }); if(!r.ok)return toast((await r.json()).error); toast('已删除'); loadShipments(); }
  });
  body.querySelectorAll('[data-detail-o]').forEach((b) => b.addEventListener('click', () => {
    const o = orders.find((x) => x.orderNo === b.dataset.detailO);
    if (o && typeof openOrderModal !== 'undefined') openOrderModal(o.id);
  }));
}
function openShipmentModal(id, prefill = {}) {
  const s = id ? shipments.find((x) => x.id === id) : prefill;
  const unshipped = [...unshippedOrders(), ...orders.filter(o=>o.orderNo && o.status==='已发货')];
  // 关联订单：未出货订单列表 + 当前已关联的订单（保证编辑时可见）
  const orderOpts = ['<option value="">— 未选择订单 —</option>',
    ...unshipped.map((o) => `<option value="${esc(o.orderNo)}" data-client-id="${esc(o.clientId || '')}" ${o.orderNo === s.orderNo ? 'selected' : ''}>${esc(o.orderNo)} · ${esc(o.clientName || '')} · ${esc(o.status)}</option>`)];
  // 如果当前出货单关联的订单不在未出货列表（历史已发货），单独追加
  if (s.orderNo && !unshipped.some((o) => o.orderNo === s.orderNo)) {
    orderOpts.push(`<option value="${esc(s.orderNo)}" selected>${esc(s.orderNo)} · (已关联)</option>`);
  }
  openModal(id ? '编辑出货单' : '新增出货单', `
    ${field('出货单号 *', 'shipmentNo', s.shipmentNo, 'text', 'required')}
    ${opsClientPicker(s)}
    <div class="field full"><label>关联订单（含已发货订单，可分批出货）</label>
      <select name="orderNo" id="shipOrderNo">${orderOpts.join('')}</select>
    </div>
    ${selectField('状态', 'status', s.status || '待发货', SHIP_STATUS)}
    ${field('发货日期', 'shipDate', s.shipDate, 'date')}
    ${field('ETD 预计离港', 'etd', s.etd, 'date')}
    ${field('ETA 预计到港', 'eta', s.eta, 'date')}
    ${field('承运/船司', 'carrier', s.carrier)}
    ${field('运单号', 'trackingNo', s.trackingNo)}
    ${field('柜号', 'containerNo', s.containerNo)}
    ${field('起运地', 'origin', s.origin)}
    ${field('目的港', 'destination', s.destination)}
    ${field('件数', 'packages', s.packages, 'number')}
    ${field('重量(kg)', 'weight', s.weight, 'number', 'step="0.1"')}
    ${field('体积(CBM)', 'volume', s.volume, 'number', 'step="0.01"')}
    ${field('预估运费（不计入应付）', 'freightCost', s.freightCost, 'number', 'step="0.01"')}
    ${selectField('币种', 'currency', s.currency || 'USD', CURRENCIES)}
    <div class="field full"><label>单证备注（提单号/发票号等）</label><textarea name="docsNote" rows="2">${esc(s.docsNote)}</textarea></div>
    <div class="field full"><label>备注</label><textarea name="remark">${esc(s.remark)}</textarea></div>
  `, { wide: true });
  // 选择订单时自动填入客户名
  const orderSelect = document.querySelector('#shipOrderNo');
  const clientSelect = document.querySelector('#modalForm [name="clientName"]');
  if(s.freight)for(const k of ['orderNo','clientName','currency','freightCost'])document.querySelector('#modalForm').elements[k].disabled=true;
  if (orderSelect && clientSelect) {
    orderSelect.addEventListener('change', () => {
      const o = (typeof orders !== 'undefined') ? orders.find((x) => x.orderNo === orderSelect.value) : null;
      if (o && o.clientName) {
        const option = o.clientId && Array.from(clientSelect.options).find(x => x.dataset.clientId === o.clientId);
        if (option) clientSelect.selectedIndex = option.index;
        else clientSelect.value = o.clientName;
        clientSelect.dispatchEvent(new Event('change', {bubbles:true}));
      }
    });
  }
  document.querySelector('#modalForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = opsClientPayload(e.target, s);
    if(s.freight)for(const k of ['orderNo','clientId','clientName','currency','freightCost'])delete fd[k];
    const url = id ? '/api/shipments/' + id : '/api/shipments';
    const m = id ? 'PUT' : 'POST';
    const r = await api(url, { method: m, body: JSON.stringify(fd) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); toast('保存失败：' + (j.error || r.status)); return; }
    // A shipping plan does not mean the cargo has left. Existing plans can later
    // become actual shipments; never reopen a completed or cancelled order.
    let orderSyncFailed = false;
    if (fd.orderNo && ['已发货','在途','已到港','已签收'].includes(fd.status)) {
      const o = orders.find(x => x.orderNo === fd.orderNo && !['已发货','已完成'].includes(x.status) && !FTWOrderWorkflow.isCancelled(x));
      if (o) {
        try {
          const updated = await api('/api/orders/' + o.id, {method:'PUT',body:JSON.stringify({status:'已发货'})});
          if (!updated.ok) throw new Error('订单状态更新失败');
          Object.assign(o,await updated.json());
          renderOrders();
        } catch { orderSyncFailed = true; }
      }
    }
    toast(orderSyncFailed ? '出货单已保存，订单状态未同步，请核对后重试' : '已保存'); closeModal(); loadShipments();
  };
}
// 一键发货：从订单页跳转，预填订单号和客户
function quickShip(order) {
  if (!order) return;
  switchView('shipments');
  // 等出货页面切换到可见后打开弹窗（延迟一帧确保 DOM 切换完成）
  setTimeout(() => {
    openShipmentModal(null, {
      clientName: order.clientName || '', clientId: order.clientId || null,
      orderNo: order.orderNo || '',
      currency: order.currency || 'USD',
      freightCost: "" || '',
      status: '待发货',
    });
  }, 80);
}
window.quickShip = quickShip;
// 单证草稿（出货通知 / 提单草稿，可打印）
function openShipDoc(id) {
  const s = shipments.find((x) => x.id === id);
  if (!s) return;
  const rows = [
    ['出货单号', s.shipmentNo], ['客户', s.clientName], ['关联订单号', s.orderNo],
    ['状态', s.status], ['承运/船司', s.carrier], ['运单号', s.trackingNo], ['柜号', s.containerNo],
    ['起运地', s.origin], ['目的港', s.destination], ['ETD', s.etd], ['ETA', s.eta],
    ['件数', s.packages], ['重量(kg)', s.weight], ['体积(CBM)', s.volume],
    ['预估运费', (Number(s.freightCost) || 0).toLocaleString() + ' ' + (s.currency || 'USD')],
    ['单证备注', s.docsNote], ['备注', s.remark],
  ];
  openModal('单证草稿 · ' + (s.shipmentNo || '未编号'), `
    <div class="doc-preview" id="shipDocPrev">
      <h2 style="text-align:center;margin:0 0 4px">SHIPPING ADVICE / 出货通知</h2>
      <div style="text-align:center;color:#888;margin-bottom:10px">${esc(s.clientName || '')} · ${esc(s.shipmentNo || '')}</div>
      <table class="cd-table">
        ${rows.map((r) => `<tr><td style="width:38%;background:#f7f8fa">${esc(r[0])}</td><td>${esc(r[1] || '-')}</td></tr>`).join('')}
      </table>
      <p class="muted" style="margin-top:10px;font-size:12px">本单据为业务草稿，对外使用前请核对卖方、包装、支付与合规字段。</p>
    </div>
  `, { wide: true, noFooter: true });
  const box = document.querySelector('.modal-box');
  const bar = document.createElement('div');
  bar.className = 'modal-foot';
  bar.innerHTML = `<button type="button" class="btn-ghost" id="mCancel">关闭</button><button type="button" class="btn-save" id="mPrint">🖨 打印 / 保存 PDF</button>`;
  box.appendChild(bar);
  bar.querySelector('#mCancel').onclick = closeModal;
  bar.querySelector('#mPrint').onclick = () => { const w = window.open('', '_blank'); w.document.write('<html><head><title>出货通知</title><style>body{font-family:sans-serif;padding:24px}table{width:100%;border-collapse:collapse}td{border:1px solid #ddd;padding:6px 8px;font-size:13px}.h{background:#f7f8fa}</style></head><body>' + document.querySelector('#shipDocPrev').innerHTML + '</body></html>'); w.document.close(); w.print(); };
}

// ---------- 供应商（公司主数据，共享） ----------
let suppliers = [];
// 供应商附件数量 { supplierId: count }，列表页显示用
let suppFileCounts = {};
async function loadSuppliers() {
  try { const r = await api('/api/suppliers'); suppliers = r.ok ? await r.json() : []; } catch { suppliers = []; }
  // 附件数量单独取，失败也不影响主列表渲染
  try {
    const cr = await api('/api/supplier-file-counts');
    suppFileCounts = cr.ok ? await cr.json() : {};
  } catch { suppFileCounts = {}; }
  renderSuppliers();
}
function renderSuppliers() {
  const body = document.querySelector('#suppBody');
  if (!body) return;
  if (!suppliers.length) { body.innerHTML = '<tr><td colspan="8" class="empty">暂无供应商，点击右上角新增</td></tr>'; return; }
  body.innerHTML = suppliers.slice().sort(newestRecords).map((s) => {
    const fc = suppFileCounts[s.id] || 0;
    return `<tr>
    <td>${esc(s.name || '-')}</td>
    <td>${esc(s.category || '-')}</td>
    <td>${esc(s.contact || '-')}</td>
    <td>${esc(s.phone || '-')}</td>
    <td>${esc(s.email || '-')}</td>
    <td>${esc(s.products || '-')}</td>
    <td><button class="link-btn" data-supfiles="${s.id}" title="打开该供应商的资料附件夹">${fc ? '📎 ' + fc + ' 个文件' : '📁 打开附件夹'}</button></td>
    <td>
      <button class="link-btn" data-su="${s.id}">编辑</button>
      <button class="link-btn danger" data-sudel="${s.id}">删除</button>
    </td>
  </tr>`;
  }).join('');
  body.querySelectorAll('[data-su]').forEach((b) => b.onclick = () => openSupplierModal(b.dataset.su));
  body.querySelectorAll('[data-supfiles]').forEach((b) => b.onclick = () => openSupplierFiles(b.dataset.supfiles));
  body.querySelectorAll('[data-sudel]').forEach((b) => b.onclick = async () => {
    if (confirm('确认删除该供应商？该供应商的资料附件夹会一并删除。')) { await api('/api/suppliers/' + b.dataset.sudel, { method: 'DELETE' }); toast('已删除'); loadSuppliers(); }
  });
}

// ---------- 供应商资料附件夹 ----------
// 存放目录为两级结构：<产品分类>/<公司名称>（后端按供应商 category / name 自动生成），文件直接放在第二层
function suppFileIcon(ext) {
  const m = {
    '.pdf': '📕', '.doc': '📝', '.docx': '📝', '.xls': '📊', '.xlsx': '📊', '.ppt': '📽️', '.pptx': '📽️',
    '.txt': '📄', '.csv': '📊',
    '.png': '🖼️', '.jpg': '🖼️', '.jpeg': '🖼️', '.gif': '🖼️', '.webp': '🖼️', '.bmp': '🖼️', '.svg': '🖼️',
    '.dwg': '📐', '.dxf': '📐', '.step': '📐', '.stp': '📐', '.igs': '📐', '.iges': '📐',
    '.zip': '📦', '.rar': '📦', '.7z': '📦', '.mp4': '🎬',
  };
  return m[String(ext || '').toLowerCase()] || '📄';
}
function fmtFileSize(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' B';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
  return (v / 1024 / 1024).toFixed(1) + ' MB';
}
function fmtFileTime(ms) {
  if (!ms) return '-';
  const d = new Date(ms);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function suppFileListHtml(files) {
  if (!files.length) return '<div class="empty">该供应商还没有资料。点上方「选择文件」即可上传到本供应商的资料夹。</div>';
  return files.map((f) => `<div class="supfile-row">
    <span class="supfile-ico">${suppFileIcon(f.ext)}</span>
    <a class="supfile-name" href="${esc(f.url)}" target="_blank" rel="noopener" title="点击下载 / 预览">${esc(f.name)}</a>
    <span class="supfile-size">${esc(fmtFileSize(f.size))}</span>
    <span class="supfile-time">${esc(fmtFileTime(f.mtime))}</span>
    <button class="link-btn danger" data-sfdel="${esc(f.stored)}">删除</button>
  </div>`).join('');
}
// 附件有增删后，同步列表页的 📎 数量（失败不影响弹窗内容）
async function refreshSuppCounts() {
  try {
    const cr = await api('/api/supplier-file-counts');
    if (cr.ok) { suppFileCounts = await cr.json(); renderSuppliers(); }
  } catch { /* 忽略 */ }
}
async function openSupplierFiles(id) {
  const s = suppliers.find((x) => x.id === id);
  if (!s) return;
  let relPath = '';
  let files = [];
  try {
    const r = await api('/api/suppliers/' + id + '/files');
    if (r.ok) {
      const j = await r.json();
      files = Array.isArray(j.files) ? j.files : [];
      relPath = j.path || '';
    }
  } catch { /* 按空列表渲染 */ }
  const loc = relPath || ((s.category || '未分类') + ' / ' + (s.name || '供应商'));

  openModal('资料附件夹 · ' + (s.name || '未命名供应商'), `
    <div class="supfile-head">
      <div class="field full">
        <label>资料存放位置（产品分类 / 公司名称）</label>
        <div class="supfile-path">📁 ${esc(loc)}</div>
      </div>
      <div class="field full">
        <label>选择文件上传（可多选，单个 ≤ 20MB）</label>
        <input type="file" id="supFileInput" multiple
          accept=".png,.jpg,.jpeg,.gif,.webp,.bmp,.svg,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z,.mp4,.dwg,.dxf,.step,.stp,.igs,.iges" />
      </div>
    </div>
    <div id="supFileStatus" class="muted" style="font-size:12px;min-height:18px"></div>
    <div class="field full"><label>已有资料（<span id="supFileCount">${files.length}</span> 个）</label>
      <div id="supFileList" class="supfile-list">${suppFileListHtml(files)}</div>
    </div>
  `, { wide: true, noFooter: true });

  // 附件弹窗内没有"保存"语义：阻止回车触发表单提交，并只放一个关闭按钮
  const form = document.querySelector('#modalForm');
  if (form) form.onsubmit = (e) => e.preventDefault();
  const box = document.querySelector('.modal-box');
  const bar = document.createElement('div');
  bar.className = 'modal-foot';
  bar.innerHTML = '<button type="button" class="btn-ghost" id="mCancel">关闭</button>';
  box.appendChild(bar);
  bar.querySelector('#mCancel').onclick = closeModal;

  async function refresh() {
    try {
      const r = await api('/api/suppliers/' + id + '/files');
      if (!r.ok) return;
      const j = await r.json();
      const list = Array.isArray(j.files) ? j.files : [];
      const listEl = document.querySelector('#supFileList');
      const cntEl = document.querySelector('#supFileCount');
      if (listEl) listEl.innerHTML = suppFileListHtml(list);
      if (cntEl) cntEl.textContent = list.length;
      bindDelete();
    } catch { /* 忽略 */ }
  }
  function bindDelete() {
    const listEl = document.querySelector('#supFileList');
    if (!listEl) return;
    listEl.querySelectorAll('[data-sfdel]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('确认删除该附件？删除后不可恢复。')) return;
        const r = await api('/api/suppliers/' + id + '/files?f=' + encodeURIComponent(b.dataset.sfdel), { method: 'DELETE' });
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          toast('删除失败：' + (j.error || r.status));
          return;
        }
        toast('已删除');
        await refresh();
        refreshSuppCounts();
      };
    });
  }

  bindDelete();
  const input = document.querySelector('#supFileInput');
  const status = document.querySelector('#supFileStatus');
  if (input) {
    input.onchange = async () => {
      const picked = Array.from(input.files || []);
      if (!picked.length) return;
      let ok = 0, fail = 0, lastErr = '';
      for (const f of picked) {
        try {
          if (f.size > 20 * 1024 * 1024) throw new Error(f.name + '：超过 20MB');
          const dataUrl = await new Promise((resolve, reject) => {
            const rd = new FileReader();
            rd.onload = () => resolve(rd.result);
            rd.onerror = () => reject(new Error(f.name + '：读取失败'));
            rd.readAsDataURL(f);
          });
          if (status) status.textContent = `上传中…（${ok + fail + 1}/${picked.length}）${f.name}`;
          const r = await api('/api/suppliers/' + id + '/files', {
            method: 'POST',
            timeout: 120000, // 大文件走 base64，放宽超时
            body: JSON.stringify({ filename: f.name, data: dataUrl }),
          });
          if (!r.ok) {
            const j = await r.json().catch(() => ({}));
            throw new Error(f.name + '：' + (j.error || ('HTTP ' + r.status)));
          }
          ok++;
        } catch (err) {
          fail++;
          lastErr = err.message || String(err);
        }
      }
      input.value = '';
      if (status) {
        status.textContent = fail
          ? `成功 ${ok} 个，失败 ${fail} 个${lastErr ? '（' + lastErr + '）' : ''}`
          : `已上传 ${ok} 个文件到「${loc}」`;
      }
      await refresh();
      refreshSuppCounts();
    };
  }
}
function openSupplierModal(id) {
  const s = id ? suppliers.find((x) => x.id === id) : {};
  openModal(id ? '编辑供应商' : '新增供应商', `
    ${field('名称 *', 'name', s.name, 'text', 'required')}
    ${field('类别', 'category', s.category, 'text', 'placeholder="如 电机/型材/包装"')}
    ${field('联系人', 'contact', s.contact)}
    ${field('电话', 'phone', s.phone)}
    ${field('邮箱', 'email', s.email, 'email')}
    <div class="field full"><label>供应产品</label><textarea name="products">${esc(s.products)}</textarea></div>
    <div class="field full"><label>备注</label><textarea name="remark">${esc(s.remark)}</textarea></div>
  `);
  document.querySelector('#modalForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const url = id ? '/api/suppliers/' + id : '/api/suppliers';
    const m = id ? 'PUT' : 'POST';
    await api(url, { method: m, body: JSON.stringify(fd) });
    toast('已保存'); closeModal(); loadSuppliers();
  };
}

// ---------- 财务（应收 / 应付汇总） ----------
let finances = [];
async function loadFinance() {
  try { const r = await api('/api/finance'); finances = r.ok ? await r.json() : []; } catch { finances = []; }
  renderFinance();
}
function finCny(amount, cur) {
  const v = toCNY(Number(amount) || 0, cur);
  return v != null ? v : null;
}
function renderFinance() {
  if (!document.getElementById('view-finance')?.classList.contains('active')) return;
  const body = document.querySelector('#finBody');
  if (!body) return;
  const clientFor = window.FTWClientCode?.index(typeof clients === 'undefined' ? [] : clients);
  const match = opsFilter('#finClientSearch',clientFor);
  const rows = finances.filter(match);
  const account = r => [r.clientName,window.FTWClientCode?.label(clientFor?.(r))].filter(Boolean).join(' · ') || '未指定';
  // 汇总（折算 CNY）
  let recv = 0, collected = 0, pay = 0, paid = 0;
  for (const f of rows) {
    const c = finCny(f.amount, f.currency);
    if (c == null) continue;
    if (f.type === '应收' && f.status !== '已收') recv += c;
    if (f.type === '已收' || (f.type === '应收' && f.status === '已收')) collected += c;
    if (f.type === '应付供应商' && f.status !== '已付') pay += c;
    if (f.type === '应付供应商' && f.status === '已付') paid += c;
  }
  // Do not turn an order stage or an agreed deposit into an actual receipt.
  const orderPayments = orders.filter(o => match(o) && !FTWOrderWorkflow.isCancelled(o)).map(o => ({...o,payment:FTWOrderWorkflow.payment(o)}));
  const knownPayments = orderPayments.filter(o => o.payment.known);
  const unknownPayments = orderPayments.length - knownPayments.length;
  const orderRecv = knownPayments.reduce((s,o) => s + (orderCny(o,o.payment.outstanding)||0),0);
  const orderCollected = knownPayments.reduce((s,o) => s + (orderCny(o,o.payment.received)||0),0);
  const pendingRate = knownPayments.filter(o => orderCny(o) == null).length;
  recv += orderRecv;
  collected += orderCollected;
  const freightTotals=window.freightUI?.totals(shipments.filter(match),finCny)||{unpaid:0,paid:0,note:""};
  pay+=freightTotals.unpaid; paid+=freightTotals.paid;
  const sumEl = document.querySelector('#finSummary');
  if (sumEl) sumEl.innerHTML = `
    <div class="stat-card"><div class="stat-num">${fmtMoney(recv)}</div><div class="stat-label">应收未收</div></div>
    <div class="stat-card"><div class="stat-num">${fmtMoney(collected)}</div><div class="stat-label">已收</div></div>
    <div class="stat-card"><div class="stat-num">${fmtMoney(pay)}</div><div class="stat-label">应付未付</div></div>
    <div class="stat-card"><div class="stat-num">${fmtMoney(paid)}</div><div class="stat-label">已付</div></div>
    ${freightTotals.note}
    ${(orderRecv || orderCollected) ? `<div class="fin-auto-note">已自动汇总订单：应收未收 ${fmtMoney(orderRecv)} ／ 已收 ${fmtMoney(orderCollected)}（按付款比例，手工记录请勿重复登记同笔款项）</div>` : ''}${unknownPayments ? `<div class="fin-auto-note">${unknownPayments} 笔订单收款资料未登记或金额无效，收款与余额待核对。</div>` : ''}${pendingRate ? `<div class="fin-auto-note">${pendingRate} 笔订单待折算，暂未计入订单收款与余额。</div>` : ''}`;
  // 客户维度应收
  const byClient = Object.create(null);
  for (const f of rows) {
    if (f.type === '应收' && f.status !== '已收') {
      const c = finCny(f.amount, f.currency);
      if (c == null) continue;
      byClient[account(f)] = (byClient[account(f)] || 0) + c;
    }
  }
  // 订单应收并入客户维度
  for (const o of knownPayments) {
    if (o.payment.outstanding > 0) {
      const c = orderCny(o,o.payment.outstanding);
      if (c == null) continue;
      byClient[account(o)] = (byClient[account(o)] || 0) + c;
    }
  }
  const bc = document.querySelector('#finByClient');
  if (bc) {
    bc.innerHTML = CrmViz.finance(byClient);
  }
  if (!finances.length) { body.innerHTML = '<tr><td colspan="8" class="empty">暂无财务记录，点击右上角新增</td></tr>'; return; }
  if (!rows.length) { body.innerHTML='<tr><td colspan="8" class="empty">没有找到匹配的手工财务记录</td></tr>'; return; }
  body.innerHTML = rows.sort(newestRecords).map((f) => `<tr>
    <td>${esc(f.type || '-')}</td>
    <td>${opsClientCell(f, clientFor)}</td>
    <td>${esc(f.orderNo || '-')}</td>
    <td>${(Number(f.amount) || 0).toLocaleString()} ${esc(f.currency || '')}</td>
    <td>${finCny(f.amount, f.currency) != null ? fmtMoney(finCny(f.amount, f.currency)) : '—'}</td>
    <td><span class="stage st-${f.status || ''}">${esc(f.status || '-')}</span></td>
    <td>${esc(f.dueDate || f.paidDate || '-')}</td>
    <td>
      <button class="link-btn" data-fin="${f.id}">编辑</button>
      <button class="link-btn danger" data-findel="${f.id}">删除</button>
    </td>
  </tr>`).join('');
  body.querySelectorAll('[data-fin]').forEach((b) => b.onclick = () => openFinanceModal(b.dataset.fin));
  body.querySelectorAll('[data-findel]').forEach((b) => b.onclick = async () => {
    if (confirm('确认删除该财务记录？')) { await api('/api/finance/' + b.dataset.findel, { method: 'DELETE' }); toast('已删除'); loadFinance(); }
  });
}
function openFinanceModal(id) {
  const f = id ? finances.find((x) => x.id === id) : {};
  openModal(id ? '编辑财务记录' : '新增财务记录', `
    ${selectField('类型', 'type', f.type || '应收', FIN_TYPES)}
    ${opsClientPicker(f)}
    ${field('关联订单号', 'orderNo', f.orderNo)}
    ${field('金额', 'amount', f.amount, 'number', 'step="0.01"')}
    ${selectField('币种', 'currency', f.currency || 'USD', CURRENCIES)}
    ${selectField('状态', 'status', f.status || '未收', ['未收', '已收', '未付', '已付'])}
    ${field('应收日期/到期日', 'dueDate', f.dueDate, 'date')}
    ${field('实收/实付日期', 'paidDate', f.paidDate, 'date')}
    <div class="field full"><label>备注</label><textarea name="remark">${esc(f.remark)}</textarea></div>
  `);
  document.querySelector('#modalForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = opsClientPayload(e.target, f);
    const url = id ? '/api/finance/' + id : '/api/finance';
    const m = id ? 'PUT' : 'POST';
    await api(url, { method: m, body: JSON.stringify(fd) });
    toast('已保存'); closeModal(); loadFinance();
  };
}

let opsBound = false;
function bindOps() {
  if (opsBound) return; opsBound = true;
  const q = (id) => document.querySelector('#' + id);
  if (q('shipAdd')) q('shipAdd').onclick = () => openShipmentModal();
  if (q('suppAdd')) q('suppAdd').onclick = () => openSupplierModal();
  if (q('finAdd')) q('finAdd').onclick = () => openFinanceModal();
}

// 注意：直接用 window.loadXxx = function(){ ... loadXxx() } 会覆盖同名全局函数导致无限递归，
// 必须先保存原始引用再包装（此前出货/供应商/财务三个模块因此一直加载失败）。
const _loadShipments = loadShipments;
const _loadSuppliers = loadSuppliers;
const _loadFinance = loadFinance;
window.loadShipments = function () { bindOps(); return _loadShipments(); };
window.loadSuppliers = function () { bindOps(); return _loadSuppliers(); };
window.loadFinance = function () { bindOps(); return _loadFinance(); };
// 订单加载完成后刷新财务汇总（订单应收/已收自动并入）
window.addEventListener('ftw:dataReady', () => { try { renderFinance(); } catch (e) { console.error('finance', e); } });
for (const event of ['ftw:ratesReady','ftw:orderExchangeReady']) window.addEventListener(event, () => { try { renderFinance(); } catch (e) { console.error('finance', e); } });
// 财务视图激活时重新渲染（保证打开财务页时订单汇总一定正确）
window.onViewActivated = (function (orig) {
  return function (view) {
    if (orig) { try { orig(view); } catch (e) { console.error('onViewActivated', e); } }
    if (view === 'finance') { try { renderFinance(); } catch (e) { console.error('finance', e); } }
  };
})(window.onViewActivated);
