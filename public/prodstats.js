// 产品明细与整笔订单共用日期和汇率，以各自的分类统计。
(() => {
  const host = document.getElementById('view-prodstats');
  if (!host) return;
  const $ = s => host.querySelector(s);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const wan = n => Math.abs(n) >= 10000 ? (n / 10000).toFixed(1) + '万' : Math.round(n).toLocaleString('zh-CN');
  const state = { mode: 'products', range: 'year', from: '', to: '', cat: '', showAll: false };
  const { groups, unknown: UNKNOWN } = window.FTWProductTaxonomy;
  const { itemIdentity, itemKey, isCharge, productMatcher } = window.FTWOrderProducts;
  const FEE = '运费及杂费';
  const NO_SUBCATEGORY = '未填写细分类';
  const NO_DETAIL = '订单未登记产品明细';
  const colors = ['#254cab', '#5076d7', '#12a3a8', '#0b737a', '#8a65cd', '#b34a84', '#d26d3d', '#896b47', '#2c875c', '#ab5561', '#70899c', '#c4ccda'];
  const GROUPS = [...groups, UNKNOWN].map((name, i) => [name, colors[i]]);
  const { pending: ORDER_PENDING, quotationLookup, readOrderCategory, quoteFunnel } = window.FTWOrderAnalysis;
  const orderTypes = () => [...window.FTWOrderAnalysis.categories, ORDER_PENDING];
  const orderColors = [0,2,4,6,8,1,3,5,7,9,10].map(index=>colors[index]);
  const orderPalette = () => orderTypes().map((name, i)=>[name, name===ORDER_PENDING ? colors[11] : orderColors[i % orderColors.length]]);
  const dashboards = { products: $('#psKpis'), orders: $('#psOrderCards') };
  const defaults = {
    products: { shareStyle: 'donut' },
    orders: { shareStyle: 'donut', shareBasis: 'count', trendStyle: 'line' }
  };
  for (const [mode, dashboard] of Object.entries(dashboards)) {
    const cards = [...dashboard.children].map(card => card.dataset.card);
    Object.assign(defaults[mode], { cards, hidden: [] });
  }
  const prefKey = () => 'ftw:analysis-cards:' + currentUser.id;
  let prefOwner, settings;
  function preferences() {
    if (prefOwner !== currentUser.id) {
      prefOwner = currentUser.id;
      let saved;
      try { saved = JSON.parse(localStorage.getItem(prefKey())); } catch {}
      settings = {};
      for (const [mode, base] of Object.entries(defaults)) {
        const value = saved?.[mode];
        const visibleOrder = Array.isArray(value?.cards) ? value.cards.filter(id => base.cards.includes(id)) : [];
        const hidden = Array.isArray(value?.hidden) ? value.hidden.filter(id => base.cards.includes(id)) : [];
        settings[mode] = {
          cards: [...new Set([...visibleOrder, ...base.cards])],
          hidden: base.cards.every(id => hidden.includes(id)) ? [] : hidden,
          shareStyle: saved?.v >= 2 && ['donut', 'radar', 'bars'].includes(value?.shareStyle) ? value.shareStyle : base.shareStyle,
          shareBasis: value?.shareBasis === 'amount' ? 'amount' : base.shareBasis,
          trendStyle: value?.trendStyle === 'bars' ? 'bars' : base.trendStyle
        };
      }
    }
    return settings[state.mode];
  }
  function savePreferences() {
    try { localStorage.setItem(prefKey(), JSON.stringify({ ...settings, v: 2 })); }
    catch { toast('浏览器无法保存卡片设置，本次仍可使用'); }
  }
  function applyCardLayout(prefs) {
    const dashboard = dashboards[state.mode];
    for (const [i, id] of prefs.cards.entries()) {
      const card = dashboard.querySelector(`[data-card="${id}"]`);
      if (dashboard.children[i] !== card) dashboard.insertBefore(card, dashboard.children[i] || null);
      card.hidden = prefs.hidden.includes(id);
    }
  }

  let catalog = { owner: null, status: 'idle', matcher: null, palette: GROUPS };

  async function refreshCatalog(force = false) {
    const owner = currentUser?.id;
    if (state.mode !== 'products' || !owner || (!force && catalog.owner === owner && catalog.status === 'pending')) return;
    const previous = catalog.owner === owner ? catalog : null;
    const request = {
      owner, status: 'pending', matcher: previous?.matcher || null, palette: previous?.palette || GROUPS
    };
    catalog = request;
    render();
    try {
      const response = await api('/api/products/category-index');
      if (!response.ok) throw new Error('产品分类加载失败');
      const rows = await response.json();
      if (catalog === request && currentUser?.id === owner) {
        const activeCategories = new Set(rows.map(row => row.categoryGroup).filter(Boolean));
        // A deleted category can still be selected from a previous visit.
        if (state.cat && state.cat !== UNKNOWN && !activeCategories.has(state.cat)) {
          state.cat = '';
          state.showAll = false;
        }
        const names = [...activeCategories].filter(name => name !== UNKNOWN && !groups.includes(name));
        names.sort((a,b) => a.localeCompare(b,'zh-CN'));
        const palette = [...GROUPS.slice(0,-1),...names.map((name,i) => [name,colors[(i+3)%(colors.length-1)]]),GROUPS.at(-1)];
        catalog = {owner,status:'ready',matcher:productMatcher(rows),palette};
      }
    } catch {
      if (catalog === request) request.status = 'error';
    }
    render();
  }
  const amountOf = value => value != null && String(value).trim() && Number.isFinite(Number(value)) ? Number(value) : null;
  function transactionLines(order) {
    const lines = [];
    for (const [index, item] of (Array.isArray(order.items) ? order.items : []).entries()) {
      if (!item || typeof item !== 'object') continue;
      const {name,model,unit} = itemIdentity(item);
      if (!name && !model && !item.productId) continue;
      const qty = amountOf(item.qty), price = amountOf(item.unitPrice);
      const sub = amountOf(item.lineAmount) ?? (qty != null && price != null ? qty * price : null);
      const fee = isCharge(item);
      const product = fee ? null : catalog.matcher.match(item).product;
      lines.push({ index, name:name || model || '未填写产品名称', qty:qty ?? 0, unit, sub,
        productId: product?.id,
        categoryGroup: fee ? FEE : product?.categoryGroup || UNKNOWN,
        subcategory: product?.subcategory || '' });
    }
    if (lines.length) return {hasItems:true,lines};
    return {hasItems:false,lines:[{
      name:NO_DETAIL,qty:0,unit:'',sub:amountOf(order.amount),categoryGroup:UNKNOWN,subcategory:''
    }]};
  }
  const dateOf = o => {
    const d = String(o.orderDate || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    const ms = Number(o.createdAt);
    const created = new Date(ms);
    return ms > 0 && Number.isFinite(+created) ? iso(created) : '';
  };
  const iso = d => d.toISOString().slice(0, 10);
  function period() {
    const now = new Date(), today = iso(now);
    if (state.range === 'all') return { from: '', to: '' };
    if (state.range === 'custom') return { from: state.from, to: state.to };
    if (state.range === 'year') return { from: now.getFullYear() + '-01-01', to: today };
    return { from: iso(new Date(now - Number(state.range) * 86400000)), to: today };
  }
  function previous(p) {
    if (!p.from || !p.to) return null;
    const a = Date.parse(p.from + 'T00:00:00Z'), b = Date.parse(p.to + 'T00:00:00Z');
    if (!(b >= a)) return null;
    const span = b - a + 86400000;
    return { from: iso(new Date(a - span)), to: iso(new Date(a - 86400000)) };
  }
  const allOrders = () => (typeof orders !== 'undefined' && Array.isArray(orders) ? orders : []);
  const inPeriod = (date, p) => (!p.from && !p.to) || (!!date && (!p.from || date >= p.from) && (!p.to || date <= p.to));
  function aggregate(deals, p, category) {
    const cats = new Map(), pending = [], monthGroup = new Map();
    let total = 0, orderCount = 0, fees = 0, biggest = 0, noDetail = 0, unconverted = 0;
    for (const { order: o, date: d } of deals) {
      if (!inPeriod(d, p)) continue;
      const { hasItems, lines } = transactionLines(o);
      const scopedLines = category ? lines.filter(line => line.categoryGroup === category) : lines;
      if (!scopedLines.length) continue;
      orderCount++;
      if (!hasItems) noDetail++;
      const month = d.slice(0, 7);
      let convertedTotal = 0, needsConversion = false;
      for (const ln of scopedLines) {
        const cny = orderCny(o,ln.sub ?? 0);
        const group = ln.categoryGroup;
        if (group === UNKNOWN) pending.push({ orderId:o.id, order:o.orderNo || o.id, client:o.clientName,
          name:ln.name, index:ln.index, productId:ln.productId, amount:cny ?? 0 });
        if (cny == null) { needsConversion = true; continue; }
        if (group === FEE) { fees += cny; continue; }
        total += cny; convertedTotal += cny;
        const c = cats.get(group) || { cat: group, amount: 0, orders: new Set(), subcategories: new Map() };
        c.amount += cny; c.orders.add(o.id);
        const subName = hasItems ? ln.subcategory || NO_SUBCATEGORY : NO_DETAIL;
        const detail = c.subcategories.get(subName) || { name: subName, amount: 0, items: new Map(), orders: new Set() };
        detail.amount += cny;
        detail.orders.add(o.id);
        const name = ln.name, key = JSON.stringify([name, ln.unit]);
        const it = detail.items.get(key) || { name, qty: 0, unit: ln.unit, amount: 0, orders: new Set() };
        it.qty += ln.qty; it.amount += cny; it.orders.add(o.id); detail.items.set(key, it);
        c.subcategories.set(subName, detail);
        cats.set(group, c);
        if (month) {
          if (!monthGroup.has(month)) monthGroup.set(month, Object.create(null));
          const values = monthGroup.get(month), label = category ? subName : group;
          values[label] = (values[label] || 0) + cny;
        }
      }
      if (needsConversion) unconverted++;
      biggest = Math.max(biggest, convertedTotal);
    }
    return { fees, cats: [...cats.values()].sort((a, b) => b.amount - a.amount), total, orderCount, pending, monthGroup, biggest, noDetail, unconverted };
  }
  function aggregateOrders(deals, p, sourceQuote) {
    const counts = new Map(orderTypes().map(cat => [cat, { cat, count: 0, amount: 0 }]));
    const rows = [], monthOrders = new Map();
    let total = 0, biggest = 0, unconverted = 0;
    for (const { order, date } of deals) {
      if (!inPeriod(date, p)) continue;
      const { category, source } = readOrderCategory(order, sourceQuote(order));
      const month = date.slice(0, 7);
      if (month) monthOrders.set(month, (monthOrders.get(month) || 0) + 1);
      const currency = String(order.currency || 'USD').trim().toUpperCase() || 'USD';
      const raw = amountOf(order.amount), amount = orderCny(order,raw), bucket = counts.get(category);
      bucket.count++;
      if (amount == null) unconverted++;
      else {
        total += amount;
        bucket.amount += amount;
        biggest = Math.max(biggest, amount);
      }
      rows.push({ order, date, category, source, raw, currency });
    }
    rows.sort((a, b) => b.date.localeCompare(a.date) || String(a.order.orderNo || a.order.id).localeCompare(String(b.order.orderNo || b.order.id)));
    const cats = [...counts.values()].filter(c => c.cat !== ORDER_PENDING || c.count);
    return { cats, rows, total, biggest, unconverted, monthOrders, orderCount: rows.length, pending: counts.get(ORDER_PENDING).count };
  }
  function repeatOrders(deals, p) {
    const { key, day, number } = window.CRMPrototype;
    const names = new Map(), clientNames = new Map();
    function register(name, id) {
      const normalized = key(name);
      if (!normalized || !id) return;
      if (!names.has(normalized)) names.set(normalized, new Set());
      names.get(normalized).add(String(id));
    }
    for (const client of clients) {
      register(client.company, client.id);
      if (client.id && client.company) clientNames.set(String(client.id), client.company);
    }
    for (const { order } of deals) register(order.clientName, order.clientId);

    function customerOf(record) {
      const name = key(record.clientName), ids = names.get(name);
      const id = record.clientId ? String(record.clientId) : ids?.size === 1 ? ids.values().next().value : '';
      return id ? 'id:' + id : name && !ids ? 'name:' + name : '';
    }
    const sorted = deals.slice().sort((a, b) => a.date.localeCompare(b.date)
      || (Number(a.order.createdAt) || 0) - (Number(b.order.createdAt) || 0)
      || String(a.order.id).localeCompare(String(b.order.id)));
    const first = new Map(), customers = new Set(), rows = [], custAll = new Map();
    let unknown = 0, total = 0, unconverted = 0;
    for (const { order, date } of sorted) {
      const customer = customerOf(order), id = customer.startsWith('id:') ? customer.slice(3) : '';
      const selected = inPeriod(date, p);
      if (!customer || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !day(date)) {
        if (selected) unknown++;
        continue;
      }
      {
        const cr = custAll.get(customer) || { name: clientNames.get(id) || order.clientName || '未填写客户名称', orders: [] };
        cr.orders.push({ date, selected, converted: orderCny(order,number(order.amount)) });
        custAll.set(customer, cr);
      }
      if (!first.has(customer)) {
        first.set(customer, date);
        continue;
      }
      if (!selected) continue;
      const currency = String(order.currency || 'USD').trim().toUpperCase() || 'USD';
      const amount = number(order.amount);
      const converted = orderCny(order,amount);
      if (converted == null) unconverted++;
      else total += converted;
      customers.add(customer);
      rows.push({ order, date, firstDate: first.get(customer), name: clientNames.get(id) || order.clientName || '未填写客户名称', amount, currency });
    }
    const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5);
    const custRows = [];
    for (const [customer, cr] of custAll) {
      const list = cr.orders; // already ascending by date
      const inP = list.map((o, i) => ({ ...o, i })).filter(o => o.selected);
      if (!inP.length) continue;
      const repeats = inP.filter(o => o.i > 0);
      const gaps = repeats.map(o => dayDiff(list[o.i - 1].date, o.date)).filter(g => g >= 0);
      custRows.push({
        customer, name: cr.name, periodOrders: inP.length, repeatOrders: repeats.length,
        rate: repeats.length / inP.length * 100,
        lastDate: list[list.length - 1].date,
        avgGap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
        gapCount: gaps.length,
        amount: inP.reduce((s, o) => s + (o.converted || 0), 0)
      });
    }
    custRows.sort((a, b) => b.repeatOrders - a.repeatOrders || b.rate - a.rate || b.amount - a.amount);
    return { rows: rows.reverse(), count: customers.size, unknown, total, unconverted, custRows, first, customerOf };
  }
  function customerMix(deals, p) {
    const { key } = window.CRMPrototype;
    const names = new Map();
    const register = (name, id) => { const n = key(name); if (!n || !id) return; if (!names.has(n)) names.set(n, new Set()); names.get(n).add(String(id)); };
    for (const client of clients) register(client.company, client.id);
    for (const { order } of deals) register(order.clientName, order.clientId);
    const who = order => { const n = key(order.clientName), ids = names.get(n); const id = order.clientId ? String(order.clientId) : ids?.size === 1 ? ids.values().next().value : ''; return id ? 'id:' + id : n && !ids ? 'name:' + n : ''; };
    const first = new Map();
    for (const { order, date } of deals) {
      const c = who(order);
      if (c && /^\d{4}-\d{2}-\d{2}$/.test(date) && (!first.has(c) || date < first.get(c))) first.set(c, date);
    }
    const kinds = new Map(), owners = new Map(), mk = () => ({ customers: new Set(), orders: 0, amount: 0 });
    const mix = { new: mk(), old: mk(), unknown: mk() };
    for (const { order, date } of deals) {
      if (!inPeriod(date, p)) continue;
      const c = who(order), f = c && first.get(c);
      const kind = !f ? 'unknown' : inPeriod(f, p) ? 'new' : 'old';
      kinds.set(order.id, kind);
      if (c) owners.set(order.id, c);
      const bucket = mix[kind];
      if (c) bucket.customers.add(c);
      bucket.orders++;
      const amount = orderCny(order,amountOf(order.amount));
      if (amount != null) bucket.amount += amount;
    }
    return { kinds, owners, mix };
  }
  function renderCustomerMix(cur, mixNow, mixBefore, wholeRange) {
    const { mix } = mixNow, total = mix.new.orders + mix.old.orders + mix.unknown.orders;
    if (!total) { $('#psCustomerMix').innerHTML = ''; return; }
    const amountTotal = mix.new.amount + mix.old.amount + mix.unknown.amount;
    const customerTotal = mix.new.customers.size + mix.old.customers.size;
    const pct = (v, t) => t ? v / t * 100 : 0;
    const diff = (kind) => {
      if (!mixBefore) return '';
      const d = mix[kind].customers.size - mixBefore.mix[kind].customers.size;
      return d ? `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'}${Math.abs(d)} 位</span>` : '<span class="flat">持平</span>';
    };
    const block = (kind, label, hint) => `<button type="button" class="ps-cm-block ${kind}" data-customer-kind="${kind}" aria-pressed="${customerKind === kind}">
        <span class="ps-cm-label"><i></i>${label}<small>${hint}</small></span>
        <b>${mix[kind].customers.size}<small> 位${label}</small><em class="ps-cm-cshare">占客户 ${pct(mix[kind].customers.size, customerTotal).toFixed(0)}%</em>${diff(kind)}</b>
        <span class="ps-cm-meta"><b>${mix[kind].orders}</b> 单 · 占 ${pct(mix[kind].orders, total).toFixed(0)}%　¥${wan(mix[kind].amount)} · ${pct(mix[kind].amount, amountTotal).toFixed(0)}%</span>
      </button>`;
    const seg = kind => mix[kind].orders ? `<i class="${kind}" style="flex:${mix[kind].orders}" title="${kind === 'new' ? '新客户' : kind === 'old' ? '老客户' : '未识别'} ${mix[kind].orders} 单"></i>` : '';
    const avg = kind => mix[kind].orders ? mix[kind].amount / mix[kind].orders : 0;
    const newAvg = avg('new'), oldAvg = avg('old');
    let insight = '';
    if (mix.new.orders && mix.old.orders) insight = `老客户贡献 <b>${pct(mix.old.amount, amountTotal).toFixed(0)}%</b> 成交额；单均 ${newAvg >= oldAvg ? `新客户 ¥${wan(newAvg)} 高于老客户 ¥${wan(oldAvg)}` : `老客户 ¥${wan(oldAvg)} 高于新客户 ¥${wan(newAvg)}`}`;
    else if (wholeRange) insight = '统计范围为「全部」时，所有客户的首单都在区间内，均计为新客户；选择本年或近 90 天等区间可区分老客户。';
    $('#psCustomerMix').innerHTML = `<div class="ps-cm-blocks">${block('new', '新客户', '首单在本区间')}${block('old', '老客户', '本区间之前已成交')}</div>
      <div class="ps-cm-bar" aria-hidden="true">${seg('new')}${seg('old')}${seg('unknown')}</div>
      ${insight ? `<p class="ps-cm-insight">${insight}</p>` : ''}${mix.unknown.orders ? `<p class="ps-cm-note">${mix.unknown.orders} 单客户或日期无法确认，未计入新老客户。</p>` : ''}`;
  }
  const percent = (count, total) => total ? (count / total * 100).toFixed(1) + '%' : '—';
  const meanEdits = value => value == null ? '—' : value.toFixed(1) + ' 次';
  let repeatCustRows = [], repeatCustMode = 'repeat';
  function renderRepeatCustomers() {
    const shown = repeatCustMode === 'repeat' ? repeatCustRows.filter(c => c.repeatOrders) : repeatCustRows;
    $('#psRepeatCustSeg').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === repeatCustMode)));
    $('#psRepeatCustCount').textContent = '共 ' + shown.length + ' 位客户';
    $('#psRepeatCustRows').innerHTML = shown.map(c => `<tr>
      <td>${esc(c.name)}</td><td>${c.periodOrders}</td><td>${c.repeatOrders}</td>
      <td>${c.quotes?.count ?? '—'}</td><td>${percent(c.quotes?.converted,c.quotes?.count)}</td>
      <td>${percent(c.quotes?.postConverted,c.quotes?.postFirst)}</td>
      <td>${meanEdits(c.dealEdits ? c.dealEdits.sum / c.dealEdits.count : null)}</td>
      <td>${c.avgGap == null ? '—' : Math.round(c.avgGap) + ' 天'}</td>
      <td>${c.lastDate}</td><td>¥${wan(c.amount)}</td></tr>`).join('') || '<tr><td colspan="10">所选区间暂无符合条件的客户</td></tr>';
  }
  function renderRepeatQuotes(funnel, orderCount) {
    const metrics = [
      ['报价单数', funnel.count + ' 单'],
      ['已成交报价数', funnel.converted + ' 单'],
      ['报价转化率', percent(funnel.converted,funnel.count)],
      ['平均调整次数', meanEdits(funnel.averageEdits)],
      ['首单后转化率', percent(funnel.postConverted,funnel.postFirst)]
    ];
    $('#psRepeatQuoteMetrics').innerHTML = metrics.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
    $('#psRepeatQuoteCoverage').textContent = `基于 ${funnel.matched} 个可对应报价的订单（共 ${orderCount} 个订单）`;
    $('#psRepeatAdjustmentsCount').textContent = '共 ' + funnel.adjustments.length + ' 单';
    $('#psRepeatAdjustmentRows').innerHTML = funnel.adjustments.map(({order,quote,version,edits})=>{
      const amount = amountOf(order.amount);
      const raw = amount == null ? '—' : amount.toLocaleString('zh-CN',{maximumFractionDigits:2}) + ' ' + esc(order.currency || '');
      return `<tr><td>${orderLink(order)}</td><td>${esc(order.clientName || quote.clientName || '—')}</td>
        <td><button type="button" class="link ps-repeat-order" data-repeat-quote="${esc(quote.id)}">${esc(quote.quoteNo)}</button></td>
        <td>V${version}</td><td>${edits} 次</td><td>${raw}</td></tr>`;
    }).join('') || '<tr><td colspan="6">所选区间暂无报价调整超过 1 次的成交订单</td></tr>';
  }
  function renderRepeat({ rows, count, unknown, total, unconverted, custRows }, orderCount, funnel) {
    repeatCustRows = custRows.map(row=>({...row,quotes:funnel.customers.get(row.customer),dealEdits:funnel.dealEdits.get(row.customer)}));
    renderRepeatQuotes(funnel,orderCount);
    const share = orderCount ? (rows.length / orderCount * 100).toFixed(1) + '%' : '—';
    const metrics = [
      ['复购订单', rows.length + ' 单'],
      ['复购客户', count + ' 位'],
      ['复购订单占比', share],
      ['复购订单金额', rows.length && rows.length === unconverted ? '—' : '¥' + wan(total), '按订单总额折合 CNY']
    ];
    const gapSum = custRows.reduce((s, c) => s + (c.avgGap == null ? 0 : c.avgGap * c.gapCount), 0), gapN = custRows.reduce((s, c) => s + c.gapCount, 0);
    metrics.push(
      ['活跃客户', custRows.length + ' 位', '区间内有成交的客户'],
      ['复购客户率', custRows.length ? (count / custRows.length * 100).toFixed(1) + '%' : '—', '复购客户 ÷ 活跃客户'],
      ['平均复购间隔', gapN ? Math.round(gapSum / gapN) + ' 天' : '—', '相邻两次成交的平均间隔'],
      ['复购客户人均复购', count ? (rows.length / count).toFixed(1) + ' 单' : '—', '区间内复购订单 ÷ 复购客户']
    );
    renderRepeatCustomers();
    $('#psRepeatMetrics').innerHTML = metrics.map(([label, value, note]) =>
      `<div><dt>${label}</dt><dd>${value}</dd>${note ? `<small>${note}</small>` : ''}</div>`).join('');
    const notes = [];
    if (unknown) notes.push(`${unknown} 单客户或日期无法确认，仍计入成交订单总数。`);
    if (unconverted) notes.push(`${unconverted} 笔复购订单缺少金额或汇率，暂未计入折合金额。`);
    $('#psRepeatNotes').textContent = notes.join(' ');
    $('#psRepeatNotes').hidden = !notes.length;
    $('#psRepeatDetails').hidden = !rows.length;
    $('#psRepeatEmpty').hidden = !!rows.length;
    $('#psRepeatRows').innerHTML = rows.map(({ order, name, date, firstDate, amount, currency }) => `<tr>
      <td><a class="ps-repeat-order" href="#/order-detail?id=${esc(encodeURIComponent(order.id))}">${esc(order.orderNo || order.id)}</a></td>
      <td>${esc(name)}</td><td>${date}</td><td>${firstDate}</td>
      <td>${amount == null ? '—' : amount.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' ' + esc(currency)}</td>
    </tr>`).join('');
  }
  const delta = (now, before) => before ? `<span class="${now >= before ? 'up' : 'down'}">${now >= before ? '▲' : '▼'} ${Math.abs((now - before) / before * 100).toFixed(1)}%</span> 较上一区间` : '<span class="flat">无对照区间</span>';
  const ico = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const ICONS = { money: ico('<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>'), order: ico('<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'), type: ico('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'), check: ico('<path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>'), up: ico('<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>'), alert: ico('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'), repeat: ico('<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>') };
  const setTone = (id, tone) => { $(id).classList.remove('tone-good', 'tone-bad'); if (tone) $(id).classList.add('tone-' + tone); };
  const pp = v => `${v > 0 ? '▲' : v < 0 ? '▼' : '–'}${Math.abs(v).toFixed(1)} 个百分点`;
  const growth = (now, old) => old ? (now - old) / old * 100 : null;
  const kpi = (icon, label, big, sub, rows) => `<div class="ps-kl">${ICONS[icon]}<span>${label}</span></div><div class="ps-big">${big}</div><div class="ps-sub">${sub}</div><dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  function stacked(cur, palette) {
    const months = [...cur.monthGroup.keys()].sort().slice(-12);
    if (!months.length) return '<p class="ps-empty">暂无月度数据</p>';
    const sum = m => Object.values(cur.monthGroup.get(m)).reduce((a, b) => a + b, 0), max = Math.max(1, ...months.map(sum)) * 1.12;
    const grid = [1, .75, .5, .25, 0].map(f => `<span style="bottom:${f * 100}%"><em>${f ? '¥' + wan(max * f) : '0'}</em></span>`).join('');
    const avg = months.reduce((a, m) => a + sum(m), 0) / months.length, peak = Math.max(...months.map(sum));
    const avgLine = months.length > 1 ? `<span class="ps-avg" style="bottom:${avg / max * 100}%"><em>月均<br>¥${wan(avg)}</em></span>` : '';
    const cols = months.map(m => {
      const mg = cur.monthGroup.get(m), segs = palette.filter(([g]) => mg[g]).map(([g, c]) => `<i style="height:${mg[g] / max * 100}%;background:${c}" title="${m} ${esc(g)} ¥${wan(mg[g])}"></i>`).join('');
      return `<div class="ps-col${sum(m) === peak ? ' peak' : sum(m) < avg ? ' low' : ''}"><div class="ps-stack" style="--h:${sum(m) / max * 100}%"><b class="ps-total">${wan(sum(m))}</b>${segs}</div><span>${Number(m.slice(5))}月</span></div>`;
    }).join('');
    const totals = Object.fromEntries(palette.map(([g]) => [g, months.reduce((a, m) => a + (cur.monthGroup.get(m)[g] || 0), 0)]));
    const legend = palette.filter(([g]) => totals[g]).map(([g, c]) => `<span><i style="background:${c}"></i>${esc(g)}<b>¥${wan(totals[g])}</b></span>`).join('');
    return `<div class="ps-chart"><div class="ps-grid-y">${grid}${avgLine}</div><div class="ps-cols">${cols}</div></div><div class="ps-legend">${legend}</div>`;
  }
  function trendFrame(months, vals, inner, kind) {
    const max = Math.max(1, ...vals), step = Math.max(1, Math.ceil(max / 4)), top = step * Math.ceil(max / step);
    const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
    return `<div class="ps-trend ps-trend-${kind}" style="--n:${months.length}">
      <div class="ps-trend-y">${ticks.map(t => `<span style="bottom:${t / top * 100}%">${t}</span>`).join('')}</div>
      <div class="ps-trend-plot">${ticks.map(t => `<i class="ps-trend-gl" style="bottom:${t / top * 100}%"></i>`).join('')}${vals.length > 1 ? `<span class="ps-avg" style="bottom:${vals.reduce((a, b) => a + b, 0) / vals.length / top * 100}%"><em>月均 ${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)}</em></span>` : ''}${inner(top)}</div>
      <div class="ps-trend-x">${months.map((m, i) => `<span title="${m}">${Number(m.slice(5))}月${!i || m.slice(5) === '01' ? `<small>${m.slice(0, 4)}</small>` : ''}</span>`).join('')}</div></div>`;
  }
  function area(cur) {
    const months = [...cur.monthOrders.keys()].sort().slice(-12);
    if (!months.length) return '<p class="ps-empty">暂无月度订单</p>';
    const vals = months.map(m => cur.monthOrders.get(m)), n = vals.length, peak = Math.max(...vals);
    return trendFrame(months, vals, top => {
      const pts = vals.map((v, i) => [(i + .5) / n * 100, 100 - v / top * 100]);
      const line = pts.map(([x, y], i) => i ? `C${((pts[i - 1][0] + x) / 2).toFixed(2)} ${pts[i - 1][1].toFixed(2)} ${((pts[i - 1][0] + x) / 2).toFixed(2)} ${y.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}` : `M${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');
      const fill = `${line} L${pts[n - 1][0].toFixed(2)} 100 L${pts[0][0].toFixed(2)} 100 Z`;
      return `<svg class="ps-trend-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="psTrendFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3B6BEA" stop-opacity=".2"/><stop offset="1" stop-color="#3B6BEA" stop-opacity="0"/></linearGradient></defs><path d="${fill}" fill="url(#psTrendFill)" stroke="none"/><path d="${line}" class="ps-trend-line" fill="none" stroke="#3B6BEA" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>` +
        vals.map((v, i) => `<span class="ps-dot${v === peak ? ' peak' : ''}" style="left:${pts[i][0]}%;bottom:${v / top * 100}%" title="${months[i]} ${v} 单"><b>${v}</b></span>`).join('');
    }, 'line').replace('<div class="ps-trend ', `<div role="img" aria-label="月度成交订单数折线图" class="ps-trend `);
  }
  function orderColumns(cur) {
    const months = [...cur.monthOrders].sort(([a], [b]) => a.localeCompare(b)).slice(-12);
    if (!months.length) return '<p class="ps-empty">暂无月度订单</p>';
    const vals = months.map(([, c]) => c), peak = Math.max(...vals);
    return trendFrame(months.map(([m]) => m), vals, top => `<div class="ps-trend-cols">${months.map(([m, c]) => `<div><i class="${c === peak ? 'peak' : ''}" style="height:${c / top * 100}%" title="${m} ${c} 单"><b>${c}</b></i></div>`).join('')}</div>`, 'bars');
  }
  function shareData(cats, previous, total, previousTotal, palette, field) {
    if (!total) return [];
    const current = new Map(cats.map(c => [c.cat, c[field]]));
    const before = new Map(previous?.map(c => [c.cat, c[field]]));
    return palette.map(([name, color]) => ({
      name, color, value: current.get(name) || 0, now: (current.get(name) || 0) / total * 100,
      before: previousTotal ? (before.get(name) || 0) / previousTotal * 100 : null
    }));
  }
  const shareAction = (attr, name) => attr ? ` ${attr}="${esc(name)}" role="button" tabindex="0"` : '';
  function shareList(data, style, empty, clickAttr) {
    if (!data.length) return `<li class="ps-empty">${empty}</li>`;
    const rows = style === 'radar' ? data.filter(row => row.now || row.before)
      : data.filter(row => row.now || row.before).sort((a, b) => b.now - a.now);
    return rows.map(({ name, color, now, before }) => {
      const change = before == null ? null : now - before;
      const comparison = change == null ? '' : `<small class="${change < 0 ? 'down' : change > 0 ? 'up' : 'flat'}" title="较对照期 ${change > 0 ? '+' : ''}${change.toFixed(1)} 个百分点">${change > 0 ? '▲' : change < 0 ? '▼' : '–'}${Math.abs(change).toFixed(1)}</small>`;
      return `<li${shareAction(clickAttr, name)}><span title="${esc(name)}"><i style="background:${color}"></i>${esc(name)}</span>
        ${style === 'bars' ? `<span class="ps-track"><b style="width:${Math.max(0, Math.min(100, now))}%;background:${color}"></b></span>` : ''}
        <em>${now.toFixed(1)}%${comparison}</em></li>`;
    }).join('');
  }
  function radar(data, title) {
    if (!data.length) return '';
    const axes = data.filter(row => row.name !== UNKNOWN && row.name !== ORDER_PENDING);
    const comparison = axes.some(row => row.before != null);
    const ceiling = Math.min(100, Math.max(20, Math.ceil(Math.max(...axes.flatMap(a => [a.now, a.before ?? 0])) / 10) * 10));
    const W = 440, H = 290, cx = W / 2, cy = H / 2 + 4, R = 100;
    const point = (i, r) => {
      const angle = -Math.PI / 2 + i * 2 * Math.PI / axes.length;
      return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)].map(n => Number(n.toFixed(2)));
    };
    const ring = r => axes.map((_, i) => point(i, r).join(',')).join(' ');
    const polygon = field => axes.map((a, i) => point(i, Math.max(0, Math.min(R, (a[field] ?? 0) / ceiling * R))).join(',')).join(' ');
    const levels = [0.25, 0.5, 0.75, 1];
    const spokes = axes.map(({ name, now }, i) => {
      const [x, y] = point(i, R), [tx, ty] = point(i, R + 12);
      const anchor = Math.abs(tx - cx) < 8 ? 'middle' : tx > cx ? 'start' : 'end';
      return `<path d="M${cx} ${cy} L${x} ${y}"/><text x="${tx}" y="${ty}" text-anchor="${anchor}" dominant-baseline="central">${esc(name)}<title>${now.toFixed(1)}%</title></text>`;
    }).join('');
    return `<svg class="ps-radar" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}雷达图">
      <g class="ps-radar-grid">${levels.map(p => `<polygon points="${ring(p * R)}"/>`).join('')}${spokes}</g>
      ${comparison ? `<polygon class="ps-radar-before" points="${polygon('before')}"/>` : ''}
      <polygon class="ps-radar-now" points="${polygon('now')}"/>
      <g class="ps-radar-ticks">${[0.5, 1].map(p => `<text x="${cx + 6}" y="${cy - p * R + 13}">${Number((p * ceiling).toFixed(1))}%</text>`).join('')}</g>
    </svg><div class="ps-radar-key"><span><i></i>本期</span>${comparison ? '<span><i></i>对照期</span>' : ''}</div>`;
  }
  function donut(data, fmt, centerLabel, clickAttr, isProduct) {
    const rows = data.filter(r => r.now > 0).sort((a, b) => b.now - a.now);
    if (!rows.length) return '';
    const big = rows.filter(r => r.now >= 3), small = rows.filter(r => r.now < 3);
    const segs = !isProduct && small.length > 1 ? [...big, { name: '其他', color: '#c4ccda', now: small.reduce((a, r) => a + r.now, 0), value: small.reduce((a, r) => a + r.value, 0), before: small.every(r => r.before == null) ? null : small.reduce((a, r) => a + (r.before || 0), 0), merged: small.map(r => r.name) }] : rows;
    const R = 46, C = 2 * Math.PI * R, gap = segs.length > 1 ? 1.4 : 0;
    let offset = 0;
    const arcs = segs.map((r, i) => {
      const action = isProduct ? ` ${clickAttr}="${esc(r.name)}"` : '';
      const len = r.now / 100 * C, arc = `<circle${action} class="${i ? '' : 'lead'}" cx="60" cy="60" r="${R}" stroke="${r.color}" stroke-dasharray="${Math.max(.1, len - (isProduct ? Math.min(gap, len / 3) : gap)).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"><title>${esc(r.name)} ${r.now.toFixed(1)}%</title></circle>`;
      offset += len; return arc;
    }).join('');
    const total = rows.reduce((a, r) => a + r.value, 0);
    const legend = segs.map((r, i) => {
      const d = r.before == null ? '' : r.now - r.before;
      const attr = r.merged ? ` title="${esc(r.merged.join('、'))}"` : shareAction(clickAttr, r.name);
      return `<li${attr} class="${i ? '' : 'lead'}"><span class="nm"><i style="background:${r.color}"></i>${esc(r.name)}</span><b>${fmt(r.value)}</b><em>${r.now.toFixed(1)}%</em>${d === '' ? '<small></small>' : `<small class="${d > 0.05 ? 'up' : d < -0.05 ? 'down' : 'flat'}" title="较对照期 ${pp(d)}">${d > 0.05 ? '▲' : d < -0.05 ? '▼' : '–'}${Math.abs(d).toFixed(1)}</small>`}</li>`;
    }).join('');
    return `<div class="ps-donut-wrap"><div class="ps-donut"><svg viewBox="0 0 120 120" role="img" aria-label="占比环形图"><circle class="track" cx="60" cy="60" r="${R}"/><g transform="rotate(-90 60 60)">${arcs}</g></svg><div class="ps-donut-c"><b>${fmt(total)}</b><span>${centerLabel}</span></div></div><ul class="ps-donut-legend">${legend}</ul></div>`;
  }
  function shareInsight(data, unit) {
    const rows = data.filter(r => r.now > 0).sort((a, b) => b.now - a.now);
    if (!rows.length) return '';
    const top = rows[0], movers = data.filter(r => r.before != null && Math.abs(r.now - r.before) >= 1).sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before));
    let text = `<b>${esc(top.name)}</b> ${unit}最多，占 <b>${top.now.toFixed(1)}%</b>`;
    const up = movers.find(r => r.now > r.before), down = movers.find(r => r.now < r.before);
    if (up) text += `；<span class="up">${esc(up.name)} ${pp(up.now - up.before)}</span>`;
    if (down) text += `；<span class="down">${esc(down.name)} ${pp(down.now - down.before)}</span>`;
    return text;
  }
  function renderShares(mode, data, style, empty, fmt, centerLabel) {
    const isProduct = mode === 'products';
    const chart = $(isProduct ? '#psProductRadar' : '#psOrderRadar');
    const list = $(isProduct ? '#psGroups' : '#psOrderGroups');
    const clickAttr = isProduct ? (state.cat ? 'data-product-detail' : 'data-cat') : 'data-order-filter';
    if (style === 'donut') {
      const html = data.length ? donut(data, fmt, centerLabel, clickAttr, isProduct) : '';
      chart.hidden = !html;
      chart.innerHTML = html;
      list.hidden = !!html;
      list.classList.remove('ps-share-legend');
      list.innerHTML = html ? '' : `<li class="ps-empty">${empty}</li>`;
      return;
    }
    list.hidden = false;
    const radarTitle = isProduct ? (state.cat ? '产品细分类占比' : '产品大类占比') : '订单类别占比';
    const canDrawRadar = data.length && (!isProduct || data.filter(row => row.name !== UNKNOWN).length >= 3);
    chart.hidden = style !== 'radar' || !canDrawRadar;
    chart.innerHTML = chart.hidden ? '' : radar(data, radarTitle);
    list.classList.toggle('ps-share-legend', !chart.hidden);
    list.innerHTML = shareList(data, chart.hidden ? 'bars' : style, empty, isProduct ? clickAttr : '');
  }
  const setInsight = (id, html) => { const el = $(id); el.innerHTML = html || ''; el.hidden = !html; };
  function quality(items) {
    const shown = items.filter(Boolean);
    $('#psQuality').hidden = !shown.length;
    $('#psQuality').innerHTML = shown.length ? `${ICONS.alert}<span>${shown.join('<i aria-hidden="true">·</i>')}</span>` : '';
  }
  function categoryDetails(selected) {
    const subsections = [...selected.subcategories.values()].sort((a, b) => b.amount - a.amount);
    return subsections.map(sub => {
      const items = [...sub.items.values()].sort((a, b) => b.amount - a.amount), max = items[0]?.amount || 0;
      const rows = items.map(i => `<li><span class="ps-n" title="${esc(i.name)}">${esc(i.name)}</span><span class="ps-track"><b style="width:${max ? Math.max(2, i.amount / max * 100) : 0}%"></b></span><span class="ps-v">¥${wan(i.amount)}<small>${i.qty ? i.qty + ' ' + esc(i.unit) + ' · ' : ''}${i.orders.size} 单</small></span></li>`).join('');
      return `<section class="ps-subcategory" data-subcategory="${esc(sub.name)}"><h4 tabindex="-1"><span>${esc(sub.name)}</span><b>¥${wan(sub.amount)}</b></h4><ul class="ps-items">${rows}</ul></section>`;
    }).join('');
  }
  function productRanks(rows) {
    const n = rows.length;
    return new Map(rows.map((row, i) => [row.cat, n < 3 ? '' : i < Math.ceil(n / 3) ? 'good' : i >= n - Math.ceil(n / 3) ? 'weak' : 'mid']));
  }
  const rankLabel = rank => ({good: '畅销', mid: '一般', weak: '偏弱'})[rank] || '—';
  function renderProducts(deals, p, comparison, prefs) {
    const category = state.cat;
    const tier = category ? '细分类' : '大类';
    const cur = aggregate(deals, p, category);
    const before = comparison ? aggregate(deals, comparison, category) : null;
    const selected = cur.cats.find(c => c.cat === category);
    const buckets = summary => category
      ? [...(summary?.cats.find(c => c.cat === category)?.subcategories.values() || [])]
        .map(sub => ({ ...sub, cat: sub.name })).sort((a, b) => b.amount - a.amount)
      : summary?.cats || [];
    const current = buckets(cur), previousBuckets = buckets(before);
    const palette = category
      ? [...new Set([...current, ...previousBuckets].map(c => c.cat))].sort((a,b) => a.localeCompare(b,'zh-CN'))
        .map((name, i) => [name, colors[i % colors.length]])
      : catalog.palette || GROUPS;
    const bucketColors = new Map(palette);
    const prevMap = new Map(previousBuckets.map(c => [c.cat, c.amount]));
    const real = current.filter(c => c.cat !== UNKNOWN && c.cat !== NO_DETAIL), max = real[0]?.amount || 0;
    $('#psProductScope').hidden = !category;
    $('#psProductScopeName').textContent = category;
    $('#psProductShareTitle').textContent = category ? category + ' · 细分类占比' : '产品大类占比';
    $('#psProductShareBack').hidden = !category;
    $('#psProductMonthlyBasis').textContent = '按产品' + tier + '堆叠 · 折合 CNY';
    $('#psProductRankTitle').textContent = '产品' + tier + '排行';
    $('#psProductRankHint').textContent = category ? '点击查看单品' : '点击查看细分类占比';
    const tagOf = productRanks(real);
    const unk = cur.cats.find(c => c.cat === UNKNOWN)?.amount || 0;
    const amountLeaders = real.slice(0, 3).map(c => [`<i class="ps-dot-c" style="background:${bucketColors.get(c.cat)}"></i>${esc(c.cat)}`, `¥${wan(c.amount)} <span class="ps-dim">${cur.total ? (c.amount / cur.total * 100).toFixed(0) : 0}%</span>`]);
    const known = cur.orderCount-cur.unconverted, previousKnown = (before?.orderCount||0)-(before?.unconverted||0);
    const avgDeal = known ? cur.total / known : 0, avgBefore = previousKnown ? before.total / previousKnown : 0;
    $('#psProductAmount').innerHTML = kpi('money', '产品成交额', cur.orderCount && !known ? '—' : '¥' + wan(cur.total), delta(cur.total, before?.total), amountLeaders);
    $('#psProductOrders').innerHTML = kpi('order', '涉及成交订单', cur.orderCount + '<small> 单</small>', delta(cur.orderCount, before?.orderCount), [
      ['平均单笔产品额', '¥' + wan(avgDeal) + (avgBefore ? ` <span class="${avgDeal >= avgBefore ? 'up' : 'down'}">${avgDeal >= avgBefore ? '▲' : '▼'}${Math.abs(growth(avgDeal, avgBefore)).toFixed(0)}%</span>` : '')], ['单笔最高产品额', '¥' + wan(cur.biggest)]
    ]);
    const moves = real.map(c => ({ c, old: prevMap.get(c.cat) || 0 })).map(x => ({ ...x, diff: x.c.amount - x.old, g: growth(x.c.amount, x.old) }));
    const lost = previousBuckets.filter(c => c.cat !== UNKNOWN && c.cat !== NO_DETAIL && !current.some(x => x.cat === c.cat)).map(c => ({ c: { cat: c.cat, amount: 0 }, old: c.amount, diff: -c.amount, g: -100 }));
    const risers = moves.filter(x => x.diff > 0).sort((x, y) => y.diff - x.diff), fallers = [...moves, ...lost].filter(x => x.diff < 0).sort((x, y) => x.diff - y.diff);
    const lead = real[0];
    const gtxt = x => x.old ? `${x.g >= 0 ? '▲' : '▼'}${Math.abs(x.g).toFixed(0)}%` : '新增';
    if (lead) {
      const lm = moves.find(x => x.c === lead);
      $('#psProductTypes').innerHTML = kpi('up', '领先' + tier, `<span class="ps-big-name" title="${esc(lead.cat)}">${esc(lead.cat)}</span>`,
        `占产品成交额 <b>${(lead.amount / cur.total * 100).toFixed(0)}%</b>${comparison ? ` · <span class="${lm.diff >= 0 ? 'up' : 'down'}">${gtxt(lm)}</span>` : ''}`,
        comparison ? risers.filter(x => x.c !== lead).slice(0, 3).map(x => [esc(x.c.cat), `<span class="up">+¥${wan(x.diff)}</span> <span class="ps-dim">${gtxt(x)}</span>`]).concat(risers.some(x => x.c !== lead) ? [] : [['其他' + tier + '没有增长', '—']]) : real.slice(1, 4).map(c => [esc(c.cat), '¥' + wan(c.amount)]));
      setTone('#psProductTypes', 'good');
    } else { $('#psProductTypes').innerHTML = kpi('up', '领先' + tier, '—', '该区间没有成交', []); setTone('#psProductTypes', ''); }
    if (comparison && fallers.length) {
      const w = fallers[0];
      $('#psProductCoverage').innerHTML = kpi('alert', '下滑最多', `<span class="ps-big-name" title="${esc(w.c.cat)}">${esc(w.c.cat)}</span>`, `<span class="down">-¥${wan(-w.diff)} · ▼${Math.abs(w.g).toFixed(0)}%</span> 较上一区间`,
        fallers.slice(1, 4).map(x => [esc(x.c.cat), `<span class="down">-¥${wan(-x.diff)}</span> <span class="ps-dim">▼${Math.abs(x.g).toFixed(0)}%</span>`]));
      setTone('#psProductCoverage', 'bad');
    } else if (comparison) {
      $('#psProductCoverage').innerHTML = kpi('check', '下滑' + tier, '0<small> 类</small>', '<span class="up">所有' + tier + '都没有下滑</span>', []);
      setTone('#psProductCoverage', 'good');
    } else {
      const weak = real.slice(-3).reverse();
      $('#psProductCoverage').innerHTML = kpi('alert', '贡献最低', weak[0] ? `<span class="ps-big-name" title="${esc(weak[0].cat)}">${esc(weak[0].cat)}</span>` : '—', weak[0] ? `只占 ${(weak[0].amount / cur.total * 100).toFixed(1)}% · 选择时间范围可对比涨跌` : '无对照区间', weak.slice(1).map(c => [esc(c.cat), '¥' + wan(c.amount)]));
      setTone('#psProductCoverage', weak[0] ? 'bad' : '');
    }
    quality([
      unk && !category && cur.total ? `<b>¥${wan(unk)}</b>（${(unk / cur.total * 100).toFixed(0)}%）产品金额未归类 <button type="button" class="link" data-cat="${esc(UNKNOWN)}">查看 →</button>` : '',
      cur.noDetail ? `<b>${cur.noDetail}</b> 单没有产品明细` : '',
      cur.unconverted ? `<b>${cur.unconverted}</b> 单待折算，未计入产品成交额` : ''
    ]);
    $('#psPendingCard').hidden = prefs.hidden.includes('pending') || !cur.pending.length;
    const months = [...cur.monthGroup.keys()].sort().slice(-12), msum = m => Object.values(cur.monthGroup.get(m)).reduce((x, y) => x + y, 0);
    if (months.length > 1 && months.some(m => msum(m) > 0)) {
      const best = months.reduce((x, y) => msum(y) > msum(x) ? y : x), mavg = months.reduce((x, m) => x + msum(m), 0) / months.length, last = months[months.length - 1];
      setInsight('#psMonthlyInsight', `<b>${Number(best.slice(5))} 月</b>最高 ¥${wan(msum(best))}，月均 ¥${wan(mavg)}；最近一个月 ${Number(last.slice(5))} 月 ¥${wan(msum(last))}，<span class="${msum(last) >= mavg ? 'up' : 'down'}">${msum(last) >= mavg ? '高于' : '低于'}月均 ${Math.abs((msum(last) - mavg) / mavg * 100).toFixed(0)}%</span>`);
    } else setInsight('#psMonthlyInsight', '');
    setInsight('#psRankInsight', comparison && (risers.length || fallers.length) ? [risers[0] ? `增长最快 <b>${esc(risers[0].c.cat)}</b> <span class="up">${gtxt(risers[0])}</span>` : '', fallers[0] ? `下滑最多 <b>${esc(fallers[0].c.cat)}</b> <span class="down">▼${Math.abs(fallers[0].g).toFixed(0)}%</span>` : ''].filter(Boolean).join('；') : real.length ? `前 3 个${tier}贡献 <b>${(real.slice(0, 3).reduce((x, c) => x + c.amount, 0) / cur.total * 100).toFixed(0)}%</b> 的成交额` : '');
    $('#psStacked').innerHTML = stacked(cur, palette);
    $('#psProductShareStyle').value = prefs.shareStyle;
    const productShares = shareData(current, previousBuckets, cur.total, before?.total, palette, 'amount');
    renderShares('products', productShares, prefs.shareStyle, '该区间没有产品成交额', v => '¥' + wan(v), '产品成交额');
    setInsight('#psProductShareInsight', shareInsight(productShares, '贡献'));
    const shown = state.showAll ? current : current.slice(0, 8);
    $('#psCats').innerHTML = shown.map(c => {
      const t = tagOf.get(c.cat) || '', old = prevMap.get(c.cat), pc = cur.total ? c.amount / cur.total * 100 : 0;
      const chg = comparison ? (old ? `${c.amount >= old ? '▲' : '▼'}${Math.abs((c.amount - old) / old * 100).toFixed(0)}%` : '新增') : '';
      return `<li><button class="ps-category-open" type="button" ${category ? 'data-product-detail' : 'data-cat'}="${esc(c.cat)}"><span class="ps-ch"><span>${esc(c.cat)}${t ? `<u class="${t}">${rankLabel(t)}</u>` : ''}</span><b>¥${wan(c.amount)} · ${pc.toFixed(1)}%</b></span><span class="ps-bar ${t}"><i style="width:${max ? Math.max(2, c.amount / max * 100) : 0}%"></i>${max && real.length > 2 ? `<em style="left:${(cur.total - (category ? 0 : unk)) / real.length / max * 100}%" title="${tier}平均 ¥${wan((cur.total - (category ? 0 : unk)) / real.length)}"></em>` : ''}</span><span class="ps-cf"><span>${c.orders.size} 单</span><span class="${old && c.amount < old ? 'down' : 'up'}">${chg}</span></span></button></li>`;
    }).join('') || '<li class="ps-empty">该区间没有成交订单</li>';
    $('#psMore').hidden = current.length <= 8;
    $('#psMore').textContent = state.showAll ? '收起' : '显示全部';
    $('#psDetail').hidden = !selected;
    if (selected) {
      $('#psDetailTitle').textContent = category + ' · 细分类与单品';
      $('#psItems').innerHTML = categoryDetails(selected);
    }
    $('#psPendingJump').hidden = category !== UNKNOWN || $('#psPendingCard').hidden;
    $('#psPending').innerHTML = cur.pending.sort((a,b) => Number(b.index != null) - Number(a.index != null) || b.amount - a.amount)
      .map(row => {
        const label = row.productId ? '编辑产品分类' : row.index != null ? '关联或新建产品' : '补充订单明细';
        return `<li><span><b>${esc(row.order)}</b> ${esc(row.client || '')} · ${esc(row.name)}</span>
          <button type="button" class="link" data-pending-order="${esc(row.orderId)}" data-pending-line="${row.index ?? ''}" data-pending-product="${esc(row.productId || '')}">${label}</button></li>`;
      }).join('') || '<li class="ps-empty">没有待归类的产品行</li>';
  }
  let orderRows = [];
  const orderFilter = $('#psOrderFilter');
  function syncOrderFilters() {
    const names = orderTypes(), selected = orderFilter.value;
    if (orderFilter.options.length === names.length + 1 &&
        names.every((name,i)=>orderFilter.options[i+1].value===name)) return;
    orderFilter.replaceChildren(new Option('全部类别',''),...names.map(name=>new Option(name,name)));
    orderFilter.value = names.includes(selected) ? selected : '';
  }
  const orderLink = order => `<a class="ps-repeat-order" href="#/order-detail?id=${esc(encodeURIComponent(order.id))}">${esc(order.orderNo || order.id)}</a>`;
  let customerKind = '', customerKinds = new Map(), customerOwners = new Map();
  const KIND_TAG = { new: '<em class="ps-kind new">新客</em>', old: '<em class="ps-kind old">老客</em>' };
  function renderOrderRows() {
    const selected = orderFilter.value;
    const rows = orderRows.filter(row => (!selected || row.category === selected) && (!customerKind || customerKinds.get(row.order.id) === customerKind));
    $('#psOrderRows').innerHTML = rows.map(({ order, date, category, source, raw, currency }) => `<tr>
      <td>${orderLink(order)}</td><td>${esc(order.clientName || '—')}${KIND_TAG[customerKinds.get(order.id)] || ''}</td><td>${date || '—'}</td><td>${esc(category)}</td><td>${esc(source)}</td>
      <td>${raw == null ? '—' : raw.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' ' + esc(currency)}</td>
      <td>${canSeeBusiness(order.owner) ? `<button type="button" class="link ps-order-edit" data-change-order-class="${esc(order.id)}">改分类</button>` : '—'}</td>
    </tr>`).join('') || '<tr><td colspan="7">所选区间没有该类别的成交订单</td></tr>';
  }
  function orderQuoteFunnel(quotes, deals, repeat, p) {
    return quoteFunnel({
      quotes, deals, orders: allOrders().filter(order=>!window.FTWOrderWorkflow.isCancelled(order)),
      customerOf: repeat.customerOf, first: repeat.first, quoteDate: quote=>window.CRMPrototype.day(quote.createdAt),
      inPeriod: date=>inPeriod(date,p)
    });
  }
  function renderOrdersAnalysis(deals, p, comparison, prefs) {
    syncOrderFilters();
    const quotes = window.getAllQuotations?.() || [];
    const sourceQuote = quotationLookup(quotes);
    const cur = aggregateOrders(deals, p, sourceQuote);
    const before = comparison ? aggregateOrders(deals, comparison, sourceQuote) : null;
    orderRows = cur.rows;
    const mixNow = customerMix(deals, p), mixBefore = comparison ? customerMix(deals, comparison) : null;
    customerKinds = mixNow.kinds; customerOwners = mixNow.owners;
    renderOrderRows();
    renderCustomerMix(cur, mixNow, mixBefore, !p.from && !p.to);
    const rep = repeatOrders(deals, p), repBefore = comparison ? repeatOrders(deals, comparison) : null;
    const funnel = orderQuoteFunnel(quotes,deals,rep,p);
    renderRepeat(rep,cur.orderCount,funnel);
    const months = [...cur.monthOrders].sort(([x], [y]) => x.localeCompare(y)).slice(-12), bestMonth = months.reduce((x, y) => !x || y[1] > x[1] ? y : x, null);
    $('#psOrderVolume').innerHTML = kpi('order', '成交订单', cur.orderCount + '<small> 单</small>', delta(cur.orderCount, before?.orderCount), [
      ['月均', months.length ? (cur.orderCount / months.length).toFixed(1) + ' 单' : '—'], ['最多的月份', bestMonth ? `${Number(bestMonth[0].slice(5))} 月 · ${bestMonth[1]} 单` : '—']
    ]);
    const converted = cur.orderCount - cur.unconverted, avgDeal = converted ? cur.total / converted : 0, avgBefore = before && before.orderCount - before.unconverted ? before.total / (before.orderCount - before.unconverted) : 0;
    $('#psOrderRevenue').innerHTML = kpi('money', '订单成交总额', cur.orderCount && cur.unconverted === cur.orderCount ? '—' : '¥' + wan(cur.total), delta(cur.total, before?.total), [
      ['平均单值', converted ? '¥' + wan(avgDeal) + (avgBefore ? ` <span class="${avgDeal >= avgBefore ? 'up' : 'down'}">${avgDeal >= avgBefore ? '▲' : '▼'}${Math.abs(growth(avgDeal, avgBefore)).toFixed(0)}%</span>` : '') : '—'],
      ['单笔最大', converted ? '¥' + wan(cur.biggest) : '—']
    ]);
    const active = cur.cats.filter(c => c.cat !== ORDER_PENDING && c.count).sort((x, y) => y.count - x.count || y.amount - x.amount);
    const prevCount = new Map((before?.cats || []).map(c => [c.cat, c.count]));
    if (active[0]) {
      const lead = active[0], old = prevCount.get(lead.cat) || 0;
      const changes = active.map(c => ({ c, d: c.count - (prevCount.get(c.cat) || 0) }));
      const ups = changes.filter(x => x.d > 0).sort((x, y) => y.d - x.d), up = ups.find(x => x.c !== lead) || null, down = [...changes, ...(before?.cats || []).filter(c => c.cat !== ORDER_PENDING && c.count && !active.some(x => x.cat === c.cat)).map(c => ({ c: { cat: c.cat }, d: -c.count }))].filter(x => x.d < 0).sort((x, y) => x.d - y.d)[0];
      $('#psOrderTypes').innerHTML = kpi('up', '领先类别', `<span class="ps-big-name" title="${esc(lead.cat)}">${esc(lead.cat)}</span>`, `${lead.count} 单 · 占 <b>${(lead.count / cur.orderCount * 100).toFixed(0)}%</b>${comparison ? ` · <span class="${lead.count >= old ? 'up' : 'down'}">${old ? (lead.count >= old ? '▲' : '▼') + Math.abs(lead.count - old) + ' 单' : '新增'}</span>` : ''}`,
        comparison ? [...ups.filter(x => x.c !== lead).slice(0, 2).map(x => [esc(x.c.cat), `<span class="up">▲${x.d} 单</span>`]), down ? [esc(down.c.cat), `<span class="down">▼${-down.d} 单</span>`] : ['下滑类别', '<span class="up">无</span>']].slice(-3) : active.slice(1, 3).map(c => [esc(c.cat), c.count + ' 单']));
      setTone('#psOrderTypes', 'good');
    } else { $('#psOrderTypes').innerHTML = kpi('up', '领先类别', '—', '该区间没有已归类订单', []); setTone('#psOrderTypes', ''); }
    const rate = cur.orderCount ? rep.rows.length / cur.orderCount * 100 : 0, rateBefore = repBefore && before?.orderCount ? repBefore.rows.length / before.orderCount * 100 : null;
    $('#psOrderCoverage').innerHTML = kpi('repeat', '复购率', cur.orderCount ? rate.toFixed(0) + '<small>%</small>' : '—', rateBefore == null ? '复购订单占成交订单' : `<span class="${rate >= rateBefore ? 'up' : 'down'}">${pp(rate - rateBefore)}</span> 较上一区间`, [
      ['复购订单', rep.rows.length + ' 单 · ' + rep.count + ' 位客户'], ['复购金额', rep.rows.length && rep.rows.length === rep.unconverted ? '—' : '¥' + wan(rep.total)]
    ]);
    setTone('#psOrderCoverage', rateBefore == null ? '' : rate >= rateBefore ? 'good' : 'bad');
    quality([cur.pending ? `<b>${cur.pending}</b> 单（${(cur.pending / cur.orderCount * 100).toFixed(0)}%）订单待归类 <button type="button" class="link" data-order-filter="${esc(ORDER_PENDING)}">去归类 →</button>` : '', cur.unconverted ? `<b>${cur.unconverted}</b> 单缺少金额或汇率，未计入成交额` : '']);
    if (months.length > 1) {
      const avg = cur.orderCount / months.length, peakN = bestMonth[1], peaks = months.filter(m => m[1] === peakN).map(m => Number(m[0].slice(5)) + '月'), last = months[months.length - 1];
      setInsight('#psTrendInsight', `月均 <b>${avg.toFixed(1)}</b> 单，${peaks.join('、')}最多（${peakN} 单）；最近一个月 ${last[1]} 单，<span class="${last[1] >= avg ? 'up' : 'down'}">${last[1] >= avg ? '高于' : '低于'}月均</span>`);
    } else setInsight('#psTrendInsight', '');
    const byAmount = prefs.shareBasis === 'amount';
    const shares = shareData(cur.cats, before?.cats, byAmount ? cur.total : cur.orderCount,
      byAmount ? before?.total : before?.orderCount, orderPalette(), byAmount ? 'amount' : 'count');
    renderShares('orders', shares, prefs.shareStyle, byAmount ? '该区间没有可折合的订单金额' : '该区间没有成交订单', byAmount ? v => '¥' + wan(v) : v => v + ' 单', byAmount ? '订单成交额' : '成交订单');
    setInsight('#psOrderShareInsight', shareInsight(shares, byAmount ? '金额' : '订单'));
    const uncategorized = shares.find(row => row.name === ORDER_PENDING)?.now;
    const notes = [byAmount ? '分母为已折合人民币的订单金额。' : '分母为本期全部成交订单。'];
    if (uncategorized) notes.push(`待归类占 ${uncategorized.toFixed(1)}%。`);
    if (byAmount && cur.unconverted) notes.push(`${cur.unconverted} 单缺少金额或汇率。`);
    $('#psOrderShareNote').textContent = notes.join(' ');
    $('#psOrderShareStyle').value = prefs.shareStyle;
    $('#psOrderShareBasis').value = prefs.shareBasis;
    $('#psOrderTrendStyle').value = prefs.trendStyle;
    $('#psArea').innerHTML = prefs.trendStyle === 'bars' ? orderColumns(cur) : area(cur);
    const catKinds = new Map();
    for (const row of cur.rows) { const k = catKinds.get(row.category) || { new: 0, old: 0, newC: new Set(), oldC: new Set() }; const kind = customerKinds.get(row.order.id), owner = customerOwners.get(row.order.id); if (kind === 'new' || kind === 'old') { k[kind]++; if (owner) k[kind + 'C'].add(owner); } catKinds.set(row.category, k); }
    $('#psOrderSummary').innerHTML = cur.cats.filter(c => c.count).map(c => { const k = catKinds.get(c.cat) || { new: 0, old: 0, newC: new Set(), oldC: new Set() }; return `<li><button type="button" data-order-filter="${esc(c.cat)}"><span>${esc(c.cat)}</span><b>${c.count} 单</b><small>${c.amount ? '¥' + wan(c.amount) : '—'}</small><span class="ps-cm-mini" aria-label="新客户 ${k.newC.size} 位 ${k.new} 单，老客户 ${k.oldC.size} 位 ${k.old} 单"><i class="new" style="flex:${k.new}"></i><i class="old" style="flex:${k.old}"></i><i class="rest" style="flex:${c.count - k.new - k.old}"></i></span><small class="ps-cm-split"><em class="n"><i></i>新客 <b>${k.newC.size}</b> 位 · ${k.new} 单</em><em class="o"><i></i>老客 <b>${k.oldC.size}</b> 位 · ${k.old} 单</em></small></button></li>`; }).join('');
  }

  function render() {
    if (!host.classList.contains('active')) return;
    const needsQuotes = state.mode === 'orders';
    const ready = currentUser != null && window.__crmCoreDataOwner === currentUser.id
      && (!needsQuotes || window.__crmQuoteDataOwner === currentUser.id);
    const status = dashStatus(needsQuotes ? ['core', 'quotes'] : ['core']);
    const dataName = needsQuotes ? '订单和报价数据' : '订单数据';
    host.setAttribute('aria-busy', String(!ready && status !== 'error'));
    $('#psResults').hidden = !ready;
    $('#psCustomize').disabled = !ready;
    $('#psStatus').hidden = ready && status !== 'error';
    $('#psRetry').hidden = status !== 'error';
    $('#psStatusText').textContent = status === 'error'
      ? (ready ? dataName + '刷新失败，当前显示上次加载的数据。' : dataName + '加载失败，请重试。')
      : '正在加载' + dataName + '…';
    if (!ready) return;
    $('#psCatalogNotice').hidden = needsQuotes || catalog.owner !== currentUser.id || !['pending', 'error'].includes(catalog.status);
    $('#psCatalogText').textContent = catalog.status === 'error'
      ? (catalog.matcher ? '产品库分类刷新失败，当前显示上次加载的分类。' : '产品库分类加载失败，请重新同步。')
      : '正在读取产品库分类…';
    $('#psRetryCatalog').hidden = catalog.status !== 'error';
    const catalogReady = catalog.owner === currentUser.id && catalog.matcher;
    $('#psProductPanel').hidden = needsQuotes || !catalogReady;
    if (!needsQuotes && !catalogReady) return;
    const deals = allOrders().filter(window.FTWOrderWorkflow.isDeal).map(order => ({ order, date: dateOf(order) }));
    const p = period(), comparison = previous(p), prefs = preferences();
    $('#psRangeText').textContent = (p.from || p.to ? `${p.from || '最早'} 至 ${p.to || '不限结束日期'}` : '全部时间') + (comparison ? `　对照 ${comparison.from} 至 ${comparison.to}` : '');
    applyCardLayout(prefs);
    if (state.mode === 'orders') renderOrdersAnalysis(deals, p, comparison, prefs);
    else renderProducts(deals, p, comparison, prefs);
  }
  function setMode(mode) {
    if (mode !== state.mode && cardDialog.open) cardDialog.close();
    state.mode = mode;
    const ordersMode = mode === 'orders';
    $('#psHeading').textContent = ordersMode ? '订单分析' : '产品分析';
    $('#psProductsLink').toggleAttribute('aria-current', !ordersMode);
    $('#psOrdersLink').toggleAttribute('aria-current', ordersMode);
    $(ordersMode ? '#psOrdersLink' : '#psProductsLink').setAttribute('aria-current', 'page');
    $('#psProductPanel').hidden = ordersMode;
    $('#psOrderCards').hidden = !ordersMode;
  }
  function changeOrderClass(id) {
    const actor = currentUser?.id, row = orderRows.find(item => String(item.order.id) === id);
    if (!actor || !row || !canSeeBusiness(row.order.owner)) return;
    openModal('归类订单 ' + (row.order.orderNo || id),
      orderCategoryField('psEditOrderClass', row.order.orderCategory, '暂未指定（有来源报价时沿用）'));
    const form = document.getElementById('modalForm');
    const selection = form.querySelector('#psEditOrderClass');
    let saving = false;
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || actor !== currentUser?.id) return;
      saving = true;
      const save = document.querySelector('#modalFoot [type=submit]');
      if (save) save.disabled = true;
      const orderCategory = selection.value;
      try {
        const result = await api('/api/orders/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ orderCategory }) });
        if (!result.ok) throw Error((await result.json().catch(() => null))?.error || '归类保存失败');
        const saved = await result.json();
        if (actor !== currentUser?.id) return;
        const order = orders.find(item => String(item.id) === id);
        if (order) order.orderCategory = saved.orderCategory;
        if (selection.isConnected) closeModal();
        render();
        toast('订单分类已保存');
      } catch (error) {
        if (actor === currentUser?.id) toast(error.message);
      } finally { saving = false; if (save) save.disabled = false; }
    };
  }

  const cardDialog = $('#psCardDialog'), cardForm = $('#psCardForm'), cardList = $('#psCardList');
  let draft;
  function renderCardList() {
    const dashboard = dashboards[state.mode];
    cardList.innerHTML = draft.cards.map((id, i) => {
      const label = dashboard.querySelector(`[data-card="${id}"]`).dataset.cardLabel;
      return `<li><label><input type="checkbox" value="${id}" ${draft.hidden.includes(id) ? '' : 'checked'}> ${esc(label)}</label>
        <button type="button" data-move-card="${i}" data-step="-1" aria-label="上移${esc(label)}" ${i === 0 ? 'disabled' : ''}>上移</button>
        <button type="button" data-move-card="${i}" data-step="1" aria-label="下移${esc(label)}" ${i === draft.cards.length - 1 ? 'disabled' : ''}>下移</button></li>`;
    }).join('');
  }
  $('#psCustomize').onclick = () => {
    draft = structuredClone(preferences());
    $('#psCardError').hidden = true;
    renderCardList();
    cardDialog.showModal();
  };
  $('#psCardCancel').onclick = () => cardDialog.close();
  $('#psCardDefault').onclick = () => { draft = structuredClone(defaults[state.mode]); $('#psCardError').hidden = true; renderCardList(); };
  cardList.addEventListener('change', event => {
    if (!event.target.matches('input[type=checkbox]')) return;
    draft.hidden = [...cardList.querySelectorAll('input:not(:checked)')].map(input => input.value);
    $('#psCardError').hidden = true;
  });
  cardList.addEventListener('click', event => {
    const button = event.target.closest('[data-move-card]');
    if (!button) return;
    const i = Number(button.dataset.moveCard), next = i + Number(button.dataset.step);
    [draft.cards[i], draft.cards[next]] = [draft.cards[next], draft.cards[i]];
    renderCardList();
    const buttons = [...cardList.children[next].querySelectorAll('button')];
    (buttons.find(b => b.dataset.step === button.dataset.step && !b.disabled) || buttons.find(b => !b.disabled)).focus();
  });
  cardForm.addEventListener('submit', event => {
    event.preventDefault();
    if (draft.hidden.length >= draft.cards.length) { $('#psCardError').hidden = false; return; }
    settings[state.mode] = draft;
    savePreferences();
    cardDialog.close();
    render();
  });
  for (const [id, field] of [['psProductShareStyle', 'shareStyle'], ['psOrderShareStyle', 'shareStyle'],
    ['psOrderShareBasis', 'shareBasis'], ['psOrderTrendStyle', 'trendStyle']]) {
    $('#' + id).onchange = event => {
      preferences()[field] = event.target.value;
      savePreferences();
      render();
    };
  }
  orderFilter.onchange = renderOrderRows;
  async function refreshProductAnalysis() {
    await refreshCatalog(true);
  }

  function reviewOrderProduct(button) {
    const order = allOrders().find(row => String(row.id) === button.dataset.pendingOrder);
    if (!order) return toast('订单已更新，请重新加载');
    const productId = button.dataset.pendingProduct;
    if (productId) {
      openProductModal(productId,{},refreshProductAnalysis);
      return;
    }
    if (!button.dataset.pendingLine) {
      openOrderModal(order.id);
      return;
    }
    const index = Number(button.dataset.pendingLine), item = order.items?.[index];
    if (!item) return toast('订单产品已修改，请刷新后重试');
    const {name,model,unit} = itemIdentity(item);
    const baseLink = { orderId:order.id,index,expected:itemKey(item) };
    const uid = currentUser?.id;
    openModal('关联订单产品',`<p><b>${esc(order.orderNo || order.id)}</b> · ${esc(name || model)}</p>
      <div class="field"><label for="psProductSearch">搜索产品库</label><input id="psProductSearch" value="${esc(name)}" placeholder="产品名称或型号"></div>
      <div id="psProductMatches" role="status"></div><button type="button" class="btn-ghost" id="psCreateProduct">新建产品并关联</button>`,{plain:true,noFooter:true});
    const search = document.getElementById('psProductSearch'), results = document.getElementById('psProductMatches');
    const create = document.getElementById('psCreateProduct');
    const endpoint = '/api/orders/' + encodeURIComponent(order.id) + '/product-link';
    const afterLink = async () => {
      try { await loadAll(); }
      catch { toast('产品已关联，订单列表刷新失败，请重新加载页面'); }
    };
    let serial = 0, timer, linking = false;
    async function find() {
      const version = ++serial;
      results.textContent = '正在查找产品…';
      try {
        const data = await catalogApi('/api/products/catalog?pageSize=8&q='+encodeURIComponent(search.value.trim()));
        if (!results.isConnected || uid !== currentUser?.id || version !== serial || linking) return;
        const items = data.items.filter(product => product.status !== '停用');
        results.innerHTML = items.map(product => `<button type="button" class="catalog-picker-item" data-link-product="${esc(product.id)}">
          <b>${esc(product.name)}</b><small>${esc(product.model || product.code || '')} · ${esc(product.categoryGroup || '待归类')}</small></button>`).join('') || '<p>没有匹配的产品</p>';
      } catch (error) {
        if (results.isConnected && version === serial) results.textContent = error.message;
      }
    }
    search.oninput = () => { clearTimeout(timer); timer = setTimeout(find,180); };
    create.onclick = () => {
      const prefill = {name,model,unit,status:'待完善'};
      openProductModal(null,prefill,afterLink,null,baseLink);
    };
    results.onclick = async event => {
      const selected = event.target.closest('[data-link-product]');
      if (!selected || linking || uid !== currentUser?.id) return;
      linking = true;
      search.disabled = create.disabled = true;
      try {
        await catalogApi(endpoint,{method:'PATCH',body:JSON.stringify({...baseLink,productId:selected.dataset.linkProduct})});
        if (results.isConnected) closeModal();
        toast('产品已关联');
        await afterLink();
      } catch (error) { toast(error.message); }
      finally { linking = false; search.disabled = create.disabled = false; }
    };
    find();
  }

  const dateForm = $('#psCustom');
  const start = $('#psFrom'), end = $('#psTo'), dateError = $('#psDateError');
  function showDateError(message = '', fields = []) {
    dateError.textContent = message;
    dateError.hidden = !message;
    for (const field of [start, end]) field.setAttribute('aria-invalid', String(fields.includes(field)));
  }
  dateForm.addEventListener('input', () => showDateError());
  dateForm.addEventListener('submit', e => {
    e.preventDefault();
    const from = start.value, to = end.value;
    const invalid = [start, end].filter(input => !input.validity.valid);
    if (invalid.length) return showDateError('请输入有效日期。', invalid);
    if (!from && !to) return showDateError('至少填写一个日期。', [start, end]);
    if (from && to && from > to) return showDateError('开始日期不能晚于结束日期。', [start, end]);
    showDateError();
    Object.assign(state, { range: 'custom', from, to });
    render();
  });
  host.addEventListener('click', e => {
    const r = e.target.closest('[data-range]');
    if (r) {
      const custom = r.dataset.range === 'custom';
      host.querySelectorAll('[data-range]').forEach(x => x.setAttribute('aria-pressed', String(x === r)));
      dateForm.hidden = !custom;
      showDateError();
      if (!custom) {
        state.range = r.dataset.range;
        render();
      }
      return;
    }
    if (e.target.closest('#psRetry')) {
      loadAll().catch(error => console.error('产品订单分析加载失败', error));
      return;
    }
    const quoteButton = e.target.closest('[data-repeat-quote]');
    if (quoteButton) {
      const id = quoteButton.dataset.repeatQuote;
      if (window.getAllQuotations?.().some(quote=>String(quote.id)===id)) {
        switchView('quotations');
        window.crmSalesOpen('quotes',id);
      }
      return;
    }
    const rcBtn = e.target.closest('#psRepeatCustSeg [data-mode]');
    if (rcBtn) { repeatCustMode = rcBtn.dataset.mode; renderRepeatCustomers(); return; }
    const kindBtn = e.target.closest('[data-customer-kind]');
    if (kindBtn) { customerKind = customerKind === kindBtn.dataset.customerKind ? '' : kindBtn.dataset.customerKind; $('#psCustomerMix').querySelectorAll('[data-customer-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.customerKind === customerKind))); if (customerKind) $('#psOrderRecords').open = true; renderOrderRows(); return; }
    const filter = e.target.closest('[data-order-filter]');
    if (filter) { orderFilter.value = filter.dataset.orderFilter; $('#psOrderRecords').open = true; renderOrderRows(); return; }
    const edit = e.target.closest('[data-change-order-class]');
    if (edit) { changeOrderClass(edit.dataset.changeOrderClass); return; }
    if (e.target.closest('#psRetryCatalog')) { refreshCatalog(); return; }
    const pendingProduct = e.target.closest('[data-pending-order]');
    if (pendingProduct) { reviewOrderProduct(pendingProduct); return; }
    if (e.target.closest('#psPendingJump')) {
      $('#psPendingCard').scrollIntoView({behavior:'smooth',block:'center'});
      $('#psPendingCard button')?.focus({preventScroll:true});
      return;
    }
    if (e.target.closest('#psMore')) { state.showAll = !state.showAll; render(); return; }
    if (e.target.closest('[data-product-clear]')) {
      const selected = state.cat;
      setProductCategory('');
      const legend = $('#psProductPanel').querySelector(`[data-cat="${CSS.escape(selected)}"]:not(circle)`);
      (legend || productFilterHeading()).focus({preventScroll:true});
      return;
    }
    const row = e.target.closest('[data-cat]');
    if (row) {
      setProductCategory(row.getAttribute('data-cat'));
      const heading = productFilterHeading();
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'nearest'});
      return;
    }
    const item = e.target.closest('[data-product-detail]');
    if (item) {
      const name = item.getAttribute('data-product-detail');
      const heading = $(`#psItems [data-subcategory="${CSS.escape(name)}"] h4`);
      const target = heading || $('#psDetailTitle');
      if (!$('#psDetail').hidden) {
        target.focus({preventScroll:true});
        target.scrollIntoView({block:'center'});
      }
    }
  });
  function setProductCategory(category) {
    state.cat = category;
    state.showAll = false;
    render();
  }
  function productFilterHeading() {
    const share = $('#psProductShareTitle');
    if (!share.closest('[data-card]').hidden) return share;
    if (state.cat) return $('#psProductScopeName');
    const ranking = $('#psProductRankTitle');
    return ranking.closest('[data-card]').hidden ? $('#psCustomize') : ranking;
  }
  host.addEventListener('keydown', e => {
    const row = e.target.closest('li[role="button"][data-cat], li[role="button"][data-product-detail]');
    if (!row || !['Enter',' '].includes(e.key)) return;
    e.preventDefault();
    row.click();
  });
  const reportFormat = window.FTWAnalysisPDF;
  const reportMoney = reportFormat.money;
  const reportPct = reportFormat.pct;

  function productReport(deals, p, comparison) {
    const category = state.cat, cur = aggregate(deals, p, category);
    const before = comparison ? aggregate(deals, comparison, category) : null;
    const buckets = data => category
      ? [...(data?.cats[0]?.subcategories.values() || [])].map(row => ({...row, cat:row.name})).sort((a,b)=>b.amount-a.amount)
      : data?.cats || [];
    const current = buckets(cur), old = new Map(buckets(before).map(row=>[row.cat,row]));
    const allCats = [...new Set([...current.map(row=>row.cat),...old.keys()])];
    const byName = new Map(current.map(row=>[row.cat,row]));
    const saleRanks = productRanks(current.filter(row=>row.cat!==UNKNOWN && row.cat!==NO_DETAIL));
    const rankings = allCats.map(name => {
      const row = byName.get(name), previous = old.get(name), amount = row?.amount || 0;
      return [name,rankLabel(saleRanks.get(name)),row?.orders.size || 0,reportMoney(amount),reportPct(amount,cur.total),
        before ? reportMoney(previous?.amount || 0) : '—',
        before ? reportMoney(amount-(previous?.amount || 0)) : '—'];
    });
    const orderLines = [];
    for (const {order,date} of deals) {
      if (!inPeriod(date,p)) continue;
      const {hasItems,lines} = transactionLines(order);
      const currency = String(order.currency || 'USD').trim().toUpperCase();
      for (const line of lines) {
        if (category && line.categoryGroup !== category) continue;
        const amount = line.sub == null ? null : orderCny(order,line.sub);
        orderLines.push({order,date,hasItems,line,currency,amount});
      }
    }
    orderLines.sort((a,b)=>b.date.localeCompare(a.date));
    const monthly = [...cur.monthGroup].sort(([a],[b])=>a.localeCompare(b));
    const pending = orderLines.filter(({line})=>line.categoryGroup===UNKNOWN);
    return {
      filters: [category ? '产品大类 '+category : '全部产品大类'],
      notes: ['产品成交额按订单产品行统计，运费及杂费单独列示。无产品明细的订单按现有分析口径归入待归类。',
        '汇总沿用工作台折算口径。明细的原币金额或折算缺失时标为待核对。涉及订单可能跨多个类别。'],
      sections: [
        {title:'指标概览', columns:['指标','本期','对照区间'], rows:[
          ['产品成交额（CNY）',reportMoney(cur.total),before?reportMoney(before.total):'—'],
          ['涉及成交订单',cur.orderCount,before?.orderCount],
          ['待归类产品行',cur.pending.length,before?.pending.length],
          ['订单未登记产品明细',cur.noDetail,before?.noDetail],
          ['缺少可用折算的订单',cur.unconverted,before?.unconverted],
          ['运费及杂费（CNY）',reportMoney(cur.fees),before?reportMoney(before.fees):'—']
        ]},
        {title:category?'细分类排行与占比':'产品大类排行与占比',
          bars:{label:'本期金额前 8 类 · CNY',rows:current.slice(0,8).map(row=>[row.cat,row.amount,reportMoney(row.amount)])},
          columns:['类型','排名分档','本期订单数','本期金额（CNY）','本期占比','对照金额（CNY）','金额变化（CNY）'],rows:rankings},
        {title:'月度产品成交额',note:'列出筛选范围内所有出现的月份和分类。无日期记录无法分月。',
          columns:['月份',category?'细分类':'产品大类','成交额（CNY）'],
          rows:monthly.flatMap(([month,values])=>Object.entries(values).sort((a,b)=>b[1]-a[1]).map(([name,value])=>[month,name,reportMoney(value)]))},
        {title:'细分类与单品汇总',columns:['大类','细分类','单品','数量','单位','涉及订单','金额（CNY）'],
          rows:cur.cats.flatMap(group=>[...group.subcategories.values()].sort((a,b)=>b.amount-a.amount)
            .flatMap(sub=>[...sub.items.values()].sort((a,b)=>b.amount-a.amount)
              .map(item=>[group.cat,sub.name,item.name,item.qty,item.unit||'—',item.orders.size,reportMoney(item.amount)])))},
        {title:'待归类产品明细 · '+pending.length+' 行',columns:['订单号','客户','下单日期','产品','归类情况','金额（CNY）'],
          rows:pending.map(({order,date,line,hasItems,amount})=>[order.orderNo||order.id,order.clientName,date,line.name,
            !hasItems?'订单未登记产品明细':line.productId?'产品档案分类待完善':'未关联产品档案',reportMoney(amount)])},
        {title:'成交产品与费用明细 · '+orderLines.length+' 行',
          columns:['订单号','客户','下单日期','产品 / 费用','大类','细分类','数量 / 单位','原币小计','折合 CNY'],
          rows:orderLines.map(({order,date,line,currency,amount,hasItems})=>[order.orderNo||order.id,order.clientName,date,line.name,line.categoryGroup,
            line.subcategory||'—',hasItems?[line.qty,line.unit].filter(x=>x!=='').join(' '):'—',
            line.sub==null?'待核对':reportMoney(line.sub)+' '+currency,reportMoney(amount)])}
      ]
    };
  }

  function orderReport(deals, p, comparison) {
    const quotes = window.getAllQuotations?.() || [], source = quotationLookup(quotes);
    const cur = aggregateOrders(deals,p,source), before = comparison ? aggregateOrders(deals,comparison,source) : null;
    const mix = customerMix(deals,p), oldMix = comparison ? customerMix(deals,comparison).mix : null;
    const oldCats = new Map(before?.cats.map(row=>[row.cat,row]));
    const repeat = repeatOrders(deals,p), previousRepeat = comparison ? repeatOrders(deals,comparison) : null;
    const funnel = orderQuoteFunnel(quotes,deals,repeat,p);
    const names = {new:'新客户',old:'老客户',unknown:'未识别'};
    const gaps = repeat.custRows.reduce((n,c)=>n+c.gapCount,0);
    const monthRows = new Map([...cur.monthOrders].map(([month,count])=>[month,{count,amount:0}]));
    for (const {order,date,raw} of cur.rows) {
      const month = monthRows.get(date.slice(0,7));
      if (month) month.amount += orderCny(order,raw) || 0;
    }
    return {
      notes: ['成交订单按工作台现有口径统计。订单分类以订单记录为准，未填写时沿用来源报价分类。',
        '新老客户按首次成交日期区分。复购为客户第 2 笔及以后的成交订单。',
        '订单与客户明细涵盖本统计区间，包含折叠卡片及全部活跃客户。金额缺失或汇率待核对的订单保留在明细。'],
      sections: [
        {title:'指标概览',columns:['指标','本期','对照区间'],rows:[
          ['成交订单',cur.orderCount,before?.orderCount],
          ['成交额（CNY）',cur.orderCount && cur.orderCount===cur.unconverted?'待核对':reportMoney(cur.total),
            before ? (before.orderCount && before.orderCount===before.unconverted?'待核对':reportMoney(before.total)) : '—'],
          ['单笔最大（CNY）',cur.orderCount===cur.unconverted?'—':reportMoney(cur.biggest),'—'],
          ['平均单值（CNY）',cur.orderCount && cur.orderCount!==cur.unconverted?reportMoney(cur.total/cur.orderCount):'—','—'],
          ['待归类订单',cur.pending,before?.pending],['金额或汇率待核对',cur.unconverted,before?.unconverted],
          ['复购订单占比',reportPct(repeat.rows.length,cur.orderCount),before?reportPct(previousRepeat.rows.length,before.orderCount):'—']
        ]},
        {title:'订单类别与占比',
          bars:{label:'各类别成交订单数',rows:cur.cats.filter(row=>row.count).map(row=>[row.cat,row.count])},
          columns:['类别','本期订单数','订单占比','成交额（CNY）','金额占比','对照订单数','对照金额（CNY）'],
          rows:[...new Set([...cur.cats.map(row=>row.cat),...oldCats.keys()])].map(name=>{
            const row=cur.cats.find(item=>item.cat===name), old=oldCats.get(name);
            return [name,row?.count||0,reportPct(row?.count||0,cur.orderCount),reportMoney(row?.amount||0),
              reportPct(row?.amount||0,cur.total),before?(old?.count||0):'—',before?reportMoney(old?.amount||0):'—'];
          })},
        {title:'月度成交订单',columns:['月份','成交订单','成交额（CNY）'],rows:[...monthRows].sort(([a],[b])=>a.localeCompare(b))
          .map(([month,row])=>[month,row.count,reportMoney(row.amount)])},
        {title:'新老客户构成',columns:['客户类型','客户数','成交订单','成交额（CNY）','对照客户数','对照订单数'],
          rows:Object.entries(mix.mix).map(([key,row])=>[names[key],key==='unknown'?'—':row.customers.size,row.orders,reportMoney(row.amount),
            oldMix&&key!=='unknown'?oldMix[key].customers.size:'—',oldMix?.[key].orders])},
        {title:'各类别新老客户',columns:['订单类别','新客数','新客订单','老客数','老客订单','未识别订单'],
          rows:cur.cats.filter(row=>row.count).map(row=>{
            const groups={new:new Set(),old:new Set()}, counts={new:0,old:0,unknown:0};
            for (const {order,category} of cur.rows) if(category===row.cat) {
              const key=mix.kinds.get(order.id)||'unknown';
              counts[key]++;
              if (groups[key]) groups[key].add(mix.owners.get(order.id));
            }
            return [row.cat,groups.new.size,counts.new,groups.old.size,counts.old,counts.unknown];
          })},
        {title:'复购与报价转化',
          note:'报价按创建日期筛选，同报价单号计一次。通过可对应的非取消订单确认转化。调整次数为版本号减 1。首单后转化只统计客户首次成交日之后创建的报价。',
          columns:['指标','结果'],rows:[
          ['复购订单',repeat.rows.length],['复购客户',repeat.count],['活跃客户',repeat.custRows.length],
          ['复购客户率',reportPct(repeat.count,repeat.custRows.length)],
          ['平均复购间隔',gaps?Math.round(repeat.custRows.reduce((n,c)=>n+(c.avgGap||0)*c.gapCount,0)/gaps)+' 天':'—'],
          ['复购客户人均复购订单',repeat.count?(repeat.rows.length/repeat.count).toFixed(1):'—'],
          ['复购订单金额（CNY）',repeat.rows.length && repeat.rows.length===repeat.unconverted?'待核对':reportMoney(repeat.total)],
          ['复购订单金额或汇率待核对',repeat.unconverted],['客户或日期无法确认的订单',repeat.unknown],
          ['报价单数',funnel.count],['已成交报价数',funnel.converted],['报价转化率',percent(funnel.converted,funnel.count)],
          ['平均调整次数',meanEdits(funnel.averageEdits)],['首单后转化率',percent(funnel.postConverted,funnel.postFirst)],
          ['成交订单中可对应报价',funnel.matched+' / '+cur.orderCount]
        ]},
        {title:'客户复购明细 · '+repeat.custRows.length+' 位',
          columns:['客户','区间订单','复购订单','报价单','报价转化率','首单后转化率','成交订单平均调整','平均复购间隔','最近下单','金额（CNY）'],
          rows:repeat.custRows.map(row=>{
            const q=funnel.customers.get(row.customer), edits=funnel.dealEdits.get(row.customer);
            return [row.name,row.periodOrders,row.repeatOrders,q?.count,percent(q?.converted,q?.count),
              percent(q?.postConverted,q?.postFirst),meanEdits(edits?edits.sum/edits.count:null),
              row.avgGap==null?'—':Math.round(row.avgGap)+' 天',row.lastDate,reportMoney(row.amount)];
          })},
        {title:'复购订单明细 · '+repeat.rows.length+' 单',columns:['订单号','客户','下单日期','首单日期','原币金额','折合 CNY'],
          rows:repeat.rows.map(({order,name,date,firstDate,amount,currency})=>[order.orderNo||order.id,name,date,firstDate,
            amount==null?'待核对':reportMoney(amount)+' '+currency,reportMoney(orderCny(order,amount))])},
        {title:'报价调整超过 1 次的订单 · '+funnel.adjustments.length+' 单',
          columns:['订单号','客户','下单日期','报价单号','版本','调整次数','订单金额'],
          rows:funnel.adjustments.map(({order,quote,date,version,edits})=>[order.orderNo||order.id,order.clientName||quote.clientName,
            date,quote.quoteNo,'V'+version,edits,amountOf(order.amount)==null?'待核对':reportMoney(order.amount)+' '+(order.currency||'USD')])},
        {title:'成交订单明细 · '+cur.rows.length+' 单',
          columns:['订单号','客户','下单日期','客户类型','订单类别','归类依据','原币金额','折合 CNY'],
          rows:cur.rows.map(({order,date,category,source,raw,currency})=>[order.orderNo||order.id,order.clientName,date,
            names[mix.kinds.get(order.id)],category,source,raw==null?'待核对':reportMoney(raw)+' '+currency,reportMoney(orderCny(order,raw))])}
      ]
    };
  }

  function analysisReport() {
    const orderMode = state.mode === 'orders';
    const owner = currentUser?.id;
    const status = dashStatus(orderMode ? ['core','quotes'] : ['core']);
    if (!owner || window.__crmCoreDataOwner !== owner || status === 'error'
        || (orderMode ? window.__crmQuoteDataOwner !== owner : catalog.owner !== owner || catalog.status !== 'ready')) {
      toast('分析数据尚未就绪，请重新加载后导出');
      return;
    }
    const p = period(), comparison = previous(p);
    const deals = allOrders().filter(window.FTWOrderWorkflow.isDeal).map(order=>({order,date:dateOf(order)}));
    const report = orderMode ? orderReport(deals,p,comparison) : productReport(deals,p,comparison);
    return {
      ...report, title: orderMode ? '订单分析' : '产品分析', landscape: true,
      filters: [p.from || p.to ? '本期 '+(p.from || '最早')+' 至 '+(p.to || '不限结束日期') : '全部时间',
        ...(comparison ? ['对照 '+comparison.from+' 至 '+comparison.to] : []), ...(report.filters || [])]
    };
  }
  reportFormat.bind('psExportPdf', analysisReport);

  window.loadProdStats = render;
  window.setProdStatsMode = setMode;
  const onViewActivated = window.onViewActivated;
  window.onViewActivated = view => {
    onViewActivated?.(view);
    if (view === 'prodstats') refreshCatalog();
  };
  document.addEventListener('ftw:session-change', () => {
    if (catalog.owner !== currentUser?.id) {
      catalog = { owner: null, status: 'idle', matcher: null };
      state.cat = ''; state.showAll = false;
      orderRows = [];
      orderFilter.value = '';
      customerKind = ''; customerKinds = new Map(); customerOwners = new Map();
      $('#psOrderRecords').open = false;
      if (cardDialog.open) cardDialog.close();
    }
  });
  window.addEventListener('ftw:orderExchangeReady', render);
  window.addEventListener('ftw:dataReady', () => {
    if (host.classList.contains('active')) refreshCatalog(true);
  });
  window.addEventListener('ftw:quotationsChanged', () => { if (state.mode === 'orders') render(); });
  // Startup can activate a bookmarked view before this script finishes loading.
  setMode(/^#\/?orderstats$/.test(location.hash) ? 'orders' : 'products');
  if (host.classList.contains('active')) { render(); refreshCatalog(); }
})();
