import './public/client-code.js';
import './public/country.js';
import './public/order-workflow.js';

export const identityFields = ['clientCode','codeAliases','originalCreatedAt','codeDatePending'];
export const stateKey = 'client-code-sequences';
const shanghai = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
const dayOf = ms => shanghai.format(new Date(Number(ms)));
const codePattern = /^KH-([1-9]\d{3})-(\d{4})-([A-Z]{2})$/;

function validDate(day, today) {
  if (typeof day !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(day) || day > today) return false;
  const t = Date.parse(day+'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === day;
}

export function confirmCreationDate(client, day, now=Date.now()) {
  if (!client.codeDatePending || client.clientCode) {
    throw Object.assign(new Error('建档日期已确定，请刷新后核对'),{status:409});
  }
  if (!validDate(day,dayOf(now))) throw Object.assign(new Error('请确认有效的建档日期，不能晚于今天'),{status:400});
  client.originalCreatedAt ??= client.createdAt ?? null;
  client.createdAt = Date.parse(day+'T00:00:00+08:00');
  client.codeDatePending = false;
}

function firstOrderDates(clients, orders, today) {
  const lookup = globalThis.FTWClientCode.index(clients), first = new Map();
  for (const order of orders) {
    if (globalThis.FTWOrderWorkflow.isCancelled(order) || !validDate(order.orderDate,today)) continue;
    const c = lookup(order);
    if (!c || (!order.clientId && c.owner && order.owner && c.owner!==order.owner)) continue;
    if (!first.has(c.id) || order.orderDate < first.get(c.id)) first.set(c.id,order.orderDate);
  }
  return first;
}

// An empty ledger at first deployment defines the historical cohort. Later orders never re-date it.
// Reserve numbers only after both the date and the country are known.
export function prepareClients(clients, state, {orders, now=Date.now()}={}) {
  const migrate = state == null;
  if (!Array.isArray(clients) || (migrate && !Array.isArray(orders))) throw new Error('客户编码初始化资料不完整');
  if (!migrate && (state.version !== 1 || !state.last || Array.isArray(state.last) || typeof state.last!=='object')) {
    throw new Error('客户编号流水记录异常，已暂停发号');
  }
  const last = {...state?.last};
  for (const [year,n] of Object.entries(last)) {
    if (!/^[1-9]\d{3}$/.test(year) || !Number.isInteger(n) || n<0 || n>9999) throw new Error('客户编号年度流水异常');
  }
  const used = new Set(), ids = new Set(), pending = [], today=dayOf(now);
  const first = migrate ? firstOrderDates(clients,orders,today) : null;
  const summary = {clients:clients.length,firstOrder:0,issued:0,pendingDate:0,pendingCountry:0,unissued:0};
  for (const c of clients) {
    if (!c.id || ids.has(c.id)) throw new Error('客户内部 ID 缺失或重复，已暂停发号');
    ids.add(c.id);
    if (migrate && (c.clientCode || c.codeAliases?.length || c.codeDatePending)) throw new Error('客户编号流水记录缺失，禁止重新编号');
    if (migrate) {
      c.originalCreatedAt = c.createdAt ?? null;
      c.codeDatePending = true;
      if (first.has(c.id)) {
        confirmCreationDate(c,first.get(c.id),now);
        summary.firstOrder++;
      }
    }
    c.codeDatePending = !!c.codeDatePending;
    c.codeAliases ??= [];
    if (!Array.isArray(c.codeAliases)) throw new Error('客户历史编号无效');
    for (const code of [c.clientCode,...c.codeAliases].filter(Boolean)) {
      const m=codePattern.exec(code), slot=m && m[1]+'-'+m[2];
      if (!m || !Number(m[2]) || used.has(slot) || !(last[m[1]]>=Number(m[2]))) throw new Error('客户编号重复或与年度流水不符');
      used.add(slot);
    }
    if (c.clientCode) continue;
    c.clientCode = null;
    const country = globalThis.FTWCountry.resolve(c.country)?.code;
    if (!country) summary.pendingCountry++;
    if (c.codeDatePending) summary.pendingDate++;
    if (!country || c.codeDatePending) { summary.unissued++; continue; }
    if (c.createdAt == null || !Number.isFinite(Number(c.createdAt)) || !validDate(dayOf(c.createdAt),today)) throw new Error('客户建档时间无效');
    pending.push({c,country});
  }
  // Stable tie-break for multiple customers with the same first order day.
  pending.sort((a,b)=>a.c.createdAt-b.c.createdAt || (a.c.id<b.c.id?-1:a.c.id>b.c.id?1:0));
  for (const {c,country} of pending) {
    const year=dayOf(c.createdAt).slice(0,4);
    const n=(last[year] || 0)+1;
    if (n>9999) throw Object.assign(new Error(year+' 年客户编号已达 9999，不能重复发号'),{status:409});
    last[year]=n;
    c.clientCode='KH-'+year+'-'+String(n).padStart(4,'0')+'-'+country;
    summary.issued++;
  }
  return {summary, state:{version:1, migratedAt:state?.migratedAt ?? now, last}, changed:migrate || pending.length>0};
}

export function mergeIdentities(merged, sources) {
  // Preserve the survivor's identity. A merged-away identifier stays searchable and is never reissued.
  merged.codeAliases = [...new Set([...(merged.codeAliases||[]),...sources.flatMap(c=>[c.clientCode,...(c.codeAliases||[])])].filter(Boolean))];
}
