// ai-agent.js — AI 管家编排层（2026-12-11 35B 能力升级）
// 职责：接收前端会话历史 → 组装系统提示词（工具协议 + 数据概况）→ 调用 LLM
//       → 解析 <<<AI_ACTION>>> 动作块 → 查询/统计工具在服务端执行（严格带 RBAC 过滤）→ 多轮循环。
// 写入类动作不在服务端静默执行：返回给前端渲染 ActionCard，由用户确认后走现有 REST 接口
//       （自动继承 RBAC 权限 / 参数校验 / 通用审计拦截，审计侧通过 X-AI-Action 头标记来源）。
// 依赖全部由 server.js 注入（readJson / RBAC / AI 辅助函数），本模块无状态、无直接 IO。

import './public/client-code.js';

const clientCodes = globalThis.FTWClientCode;
const AGENT_MAX_LOOPS = 8;          // 单次请求内 LLM 调用上限（查询工具循环）
const AGENT_LLM_TIMEOUT = 55000;    // 单次 LLM 调用超时（毫秒）
const AGENT_TOTAL_TIMEOUT = Number(process.env.FTW_AGENT_TOTAL_TIMEOUT) || 55000; // 整次请求总预算（对齐 cpolar ~60s 网关上限）
const AGENT_MAX_ACTIONS = 5;        // 单次请求返回的写动作上限
const AGENT_TOOL_RESULT_LIMIT = 12000; // 注入回对话的工具结果字符上限（适配 35B 上下文分析）
const AGENT_MSG_CHAR_LIMIT = 20000; // 单条消息内容上限（防大文件文本/超长粘贴打爆上下文）

const QUERY_TOOLS = new Set([
  'query_clients',
  'query_client_detail',
  'query_inquiries',
  'query_quotations',
  'query_quotation_detail',
  'query_orders',
  'query_order_detail',
  'query_doc_numbers',
  'sales_analytics',
  'crm_stats',
  'query_products',
  'query_product_detail',
  'query_tasks',
  'query_comms',
  'query_shipments',
  'query_suppliers',
]);

// ---------------- 通用日期 / 单号 / 金额辅助 ----------------
function shanghaiToday() {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(new Date());
}

function toDayStr(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'string') {
    const t = v.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
      const d = t.slice(0, 10);
      const [y, m, day] = d.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, day));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === day) return d;
      return '';
    }
    if (/^\d+$/.test(t)) return toDayStr(Number(t));
    const parsed = Date.parse(t);
    return Number.isFinite(parsed) ? toDayStr(parsed) : '';
  }
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(v));
  }
  return '';
}

function orderDay(o) {
  return toDayStr(o?.orderDate) || toDayStr(o?.createdAt);
}

function quoteDay(q) {
  return toDayStr(q?.createdAt) || toDayStr(q?.updatedAt);
}

function quoteTotalAmount(q) {
  if (q && q.totalAmount != null && Number.isFinite(Number(q.totalAmount))) return Number(q.totalAmount);
  const items = Array.isArray(q?.items) ? q.items : [];
  let sum = 0;
  for (const it of items) {
    const qty = Number(it?.qty);
    const price = Number(it?.unitPrice);
    if (Number.isFinite(qty) && Number.isFinite(price)) sum += qty * price;
  }
  return Math.round(sum * 100) / 100;
}

function docNoParts(value) {
  const s = String(value == null ? '' : value).normalize('NFKC').trim();
  if (!s || s === '未填写') return null;
  // 1) 前缀 + 2位业务员编号 + 可选分隔符 + 4位年份(20XX) + 序号 + 可选子号 + 可选尾字母
  let m = s.match(/^([A-Za-z]{1,4}\d{2})[-_]?(20\d{2})(\d+?)(?:[-_](\d+))?[A-Za-z]*$/);
  if (m) {
    return { prefix: m[1].toUpperCase(), year: Number(m[2]), seq: Number(m[3]), sub: m[4] ? Number(m[4]) : 0, raw: s };
  }
  // 2) 前缀 + 2位业务员编号 + 可选分隔符 + 2位年份(15-39 → 2015-2039) + 序号 + 可选子号 + 可选尾字母
  //    正确兼容 ST92260158、ST92260152-1、ST922500126、ST922400122CN、ST9223860920、CA9823072801、CA92-220126001 等全部历史格式
  m = s.match(/^([A-Za-z]{1,4}\d{2})[-_]?(\d{2})(\d+?)(?:[-_](\d+))?[A-Za-z]*$/);
  if (m) {
    const yy = Number(m[2]);
    if (yy >= 15 && yy <= 39) {
      return { prefix: m[1].toUpperCase(), year: 2000 + yy, seq: Number(m[3]), sub: m[4] ? Number(m[4]) : 0, raw: s };
    }
  }
  // 3) 其他带 -sub 的数字单号
  m = s.match(/(\d{4,})\s*[-_]\s*(\d+)[A-Za-z]*$/);
  if (m) {
    const tail = m[1].slice(-6);
    const yy = tail.length >= 6 ? Number(tail.slice(0, 2)) : 0;
    const year = yy >= 15 && yy <= 39 ? 2000 + yy : 0;
    return { prefix: '', year, seq: Number(year ? tail.slice(2) : tail), sub: Number(m[2]), raw: s };
  }
  // 4) 兜底：纯数字或其他格式
  m = s.match(/(\d+)(?!.*\d)/);
  if (!m) return null;
  const tail = m[1].slice(-6);
  const yy = tail.length >= 6 ? Number(tail.slice(0, 2)) : 0;
  const year = yy >= 15 && yy <= 39 ? 2000 + yy : 0;
  const seq = Number(year ? tail.slice(2) : tail);
  return Number.isFinite(seq) ? { prefix: '', year, seq, sub: 0, raw: s } : null;
}

function compareDocNo(aVal, bVal, dir = -1) {
  const pa = docNoParts(aVal), pb = docNoParts(bVal);
  const sa = String(aVal == null ? '' : aVal).normalize('NFKC').trim();
  const sb = String(bVal == null ? '' : bVal).normalize('NFKC').trim();
  if (!pa && !pb) return sa.localeCompare(sb) * dir;
  if (!pa) return 1;
  if (!pb) return -1;
  if (pa.year !== pb.year) return (pa.year - pb.year) * dir;
  if (pa.seq !== pb.seq) return (pa.seq - pb.seq) * dir;
  if (pa.sub !== pb.sub) return (pa.sub - pb.sub) * dir;
  return sa.localeCompare(sb) * dir;
}

function normNameKey(v) {
  return String(v || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getOrderWorkflow(ctx) {
  if (ctx?.orderWorkflow) return ctx.orderWorkflow;
  if (globalThis.FTWOrderWorkflow) return globalThis.FTWOrderWorkflow;
  const isCancelled = (o) => ['已取消', 'Cancelled'].includes(o?.status);
  const stage = (o) => ({ '已确认': '待收预付款', '已收款': '待发货' }[o?.status] || o?.status || '待确认');
  const payment = (o) => {
    const amount = Number.isFinite(Number(o?.amount)) ? Number(o.amount) : null;
    const paidAmt = o?.paidAmount != null && o.paidAmount !== '' ? Number(o.paidAmount) : null;
    const paidPct = o?.paidPercent != null && o.paidPercent !== '' ? Number(o.paidPercent) : null;
    const received = paidAmt != null ? paidAmt : (paidPct != null && amount != null ? Math.round(amount * paidPct) / 100 : (['已收款', '已完成'].includes(o?.status) && amount != null ? amount : 0));
    const outstanding = amount != null ? Math.max(0, Math.round((amount - received) * 100) / 100) : null;
    return { amount, received, outstanding, known: amount != null };
  };
  const isDeal = (o) => !isCancelled(o) && (['生产中', '待收尾款', '待发货', '已发货', '已完成'].includes(stage(o)) || payment(o).received > 0 || Number(o?.productionProgress) === 100);
  const collection = (o) => {
    const p = payment(o);
    return { operational: stage(o), pendingBalance: !isCancelled(o) && p.outstanding > 0 && (p.received > 0 || stage(o) === '待收尾款') };
  };
  return { stage, isCancelled, isDeal, payment, collection };
}

function orderToCny(order, amount, ctx) {
  if (amount == null || !Number.isFinite(Number(amount))) return null;
  const num = Number(amount);
  const cur = String(order?.currency || 'USD').toUpperCase();
  if (cur === 'CNY' || cur === 'RMB') return Math.round(num * 100) / 100;
  const fxRate = Number(order?.orderFx?.rate);
  if (Number.isFinite(fxRate) && fxRate > 0) return Math.round(num * fxRate * 100) / 100;
  if (ctx?.convertToCny) {
    const v = ctx.convertToCny(num, cur);
    if (v != null && Number.isFinite(v)) return Math.round(v * 100) / 100;
  }
  return null;
}

// ---------------- 动作块解析（容错：围栏/尾随空白/非法 JSON 跳过） ----------------
function parseAgentActions(raw) {
  const blocks = [];
  const source = String(raw || '');
  const re = /<<<AI_ACTION>>>\s*([\s\S]*?)\s*<<<END>>>/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    let obj = null;
    const s0 = m[1];
    try { obj = JSON.parse(s0); } catch {
      const s1 = s0.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      try { obj = JSON.parse(s1); } catch { obj = null; }
    }
    if (obj && typeof obj.tool === 'string') {
      blocks.push({ tool: obj.tool, params: (obj.params && typeof obj.params === 'object') ? obj.params : {}, say: String(obj.say || '').slice(0, 200) });
    }
  }
  const cleaned = source.replace(/<<<AI_ACTION>>>\s*[\s\S]*?\s*<<<END>>>/g, '');
  return { text: cleaned.trim(), blocks };
}

// 每次对话请求只索引当前账号可见的客户。跨工具复用，避免逐单读取档案或按同名误关联。
function makeClientDirectory(ctx) {
  let directory;
  return async () => {
    if (!directory) {
      const rows = await ctx.readJson(ctx.files.CLIENTS_FILE) || [];
      const owners = ctx.buildVisibleOwners(ctx.user);
      const clients = owners ? rows.filter((c) => owners.has(c.owner)) : rows;
      directory = { clients, find: clientCodes.index(clients) };
    }
    return directory;
  };
}

// ---------------- 数据概况（快速注入上下文，严格按 RBAC 过滤） ----------------
async function buildStatsSummary(ctx, getClients) {
  const { readJson, files, user, buildVisibleOwners } = ctx;
  const va = buildVisibleOwners(user);
  const vis = (l) => (va ? l.filter((o) => va.has(o.owner)) : l);
  const today = shanghaiToday();
  const thisYear = today.slice(0, 4);
  const wf = getOrderWorkflow(ctx);
  try {
    const [{ clients }, rawInqs, rawQuotes, rawOrders, rawTasks] = await Promise.all([
      getClients(),
      readJson(files.INQ_FILE),
      files.QUOTATIONS_FILE ? readJson(files.QUOTATIONS_FILE) : Promise.resolve([]),
      readJson(files.ORDERS_FILE),
      readJson(files.TASKS_FILE),
    ]);
    const inqs = vis(rawInqs || []);
    const quotes = vis(rawQuotes || []);
    const orders = vis(rawOrders || []);
    const tasks = vis(rawTasks || []);
    const byStage = {}; clients.forEach((c) => { const s = c.stage || '未补充'; byStage[s] = (byStage[s] || 0) + 1; });
    const byStatus = {}; inqs.forEach((q) => { const s = q.status || '未知'; byStatus[s] = (byStatus[s] || 0) + 1; });
    const overdue = clients.filter((c) => c.nextFollowUp && c.nextFollowUp < today && (c.stage || '') !== '流失').length;
    const dueToday = clients.filter((c) => c.nextFollowUp === today).length;
    const openTasks = tasks.filter((t) => !['已完成', '已取消'].includes(t.status || '')).length;
    const yearDeals = orders.filter((o) => wf.isDeal(o) && orderDay(o).startsWith(thisYear));
    const yearDealClientSet = new Set(yearDeals.map((o) => o.clientId || normNameKey(o.clientName)).filter(Boolean));
    const latestQuote = quotes.map((q) => q.quoteNo).filter(Boolean).sort((a, b) => compareDocNo(a, b, -1))[0] || '';
    const latestOrder = orders.map((o) => o.orderNo).filter(Boolean).sort((a, b) => compareDocNo(a, b, -1))[0] || '';
    const roleLabel = user?.role === 'admin' ? '管理员（全公司数据）' : user?.role === 'manager' ? '经理（团队数据）' : '业务员（本人数据）';
    return [
      `- 当前账号：${user?.name || user?.username || '用户'}（${roleLabel}），今天是 ${today}`,
      `- 客户 ${clients.length} 家（按阶段：${Object.entries(byStage).map(([k, v]) => k + v).join('、') || '无'}）`,
      `- 询盘 ${inqs.length} 条（按状态：${Object.entries(byStatus).map(([k, v]) => k + v).join('、') || '无'}）`,
      `- 报价单 ${quotes.length} 份${latestQuote ? `（可见最新单号 ${latestQuote}）` : ''}；订单 ${orders.length} 笔${latestOrder ? `（可见最新单号 ${latestOrder}）` : ''}`,
      `- ${thisYear} 年成交订单 ${yearDeals.length} 笔，成交客户 ${yearDealClientSet.size} 家；未完结任务 ${openTasks} 条`,
      `- 超期未跟进客户 ${overdue} 家，今日应跟进 ${dueToday} 家`,
      `（详细统计、单号排号、明细与排行请调用下方工具获取实时真实数据）`,
    ].join('\n');
  } catch {
    return `（数据概况暂不可用，今天是 ${today}。请直接使用查询工具。）`;
  }
}

// ---------------- 系统提示词（工具协议 v3 · 适配 35B 模型） ----------------
function agentSystemPrompt(statsSummary) {
  return `你是外贸 CRM 系统的智能 AI 管家，协助用户高效查询经营数据、核查报价与订单进展、管理客户/询盘/任务/沟通与产品报价。使用中文，结论清晰、准确、可执行。

## 工具协议
你可以在回复中嵌入"动作块"调用工具（支持一次输出多个查询块并行获取数据），格式严格遵守：
<<<AI_ACTION>>>
{"tool":"工具名","params":{...},"say":"给用户的一句说明"}
<<<END>>>

## 查询与分析工具（服务端实时执行，严格遵循当前账号权限）
客户档案编号 clientCode（格式 KH-年份-流水号-国家代码）与内部 clientId 不同。客户、询盘、报价、订单、任务、沟通、出货列表可用 keyword 搜编号或合并前旧号，也可用 clientCode 单独筛选。按编号查询客户请显示当前编号和公司名，编号缺失时勿推测。修改数据时先查到真实 ID，勿把编号当 ID、拼入公司名或写入对外单证。
1. 经营统计与排号：
- query_doc_numbers：查询报价单/订单当前编到多少号、各业务员前缀最新单号及建议下一个流水号。params: kind("quotations"/"orders"/"both"，默认"both"), year(如"2026"，可选), prefix(如"ST92"/"ST96"，可选)
- sales_analytics：经营与成交深度统计（成交客户数、新老客户复购、成交订单数、折算人民币总额、原币种汇总、已收/待收尾款、报价转单率、询盘转化、业绩目标完成率、按月/国家/业务员/订单大类/客户排行）。params: year(如"2026"，默认当年), month(可选"01"-"12"), groupBy(可选"month"/"country"/"owner"/"category"/"client"), ownerName(可选按业务员筛选), clientCode(可选按客户编号或旧号筛选)
- crm_stats：全盘 CRM 概况（客户/询盘/报价/订单/任务分布与超期提醒）。params: 无

2. 报价管理：
- query_quotations：查询报价单列表（默认按报价单号最新倒序）。params: keyword(报价号/客户/项目/联系人，可选), status(草稿/已发送/客户确认/已转订单/客户拒绝/已过期，可选), clientId(可选), ownerName(可选), year(如"2026"，可选), days(最近N天，可选), sortBy("quote_no"/"created_at"/"amount"，默认"quote_no"), limit(默认10，最大30)
- query_quotation_detail：查询单份报价单完整明细、版本记录与关联订单。params: quotationId 或 quoteNo(二选一)

3. 订单管理：
- query_orders：查询订单列表。params: keyword(订单号/客户/国家/备注，可选), status(待确认/待收预付款/生产中/待收尾款/待发货/已发货/已完成/已取消，可选), clientId(可选), ownerName(可选), year(如"2026"，可选), days(最近N天，可选), onlyDeals(true=仅看成交单，可选), pendingBalance(true=仅看有尾款待收，可选), sortBy("order_date"/"order_no"/"amount"，默认"order_date"), limit(默认10，最大30)
- query_order_detail：订单完整详情（含产品明细、收款、生产进度、关联报价）。params: orderId 或 orderNo(二选一)

4. 客户 / 询盘 / 沟通 / 任务 / 供应链：
- query_clients：查询客户列表。params: keyword(客户编号/旧号/公司/联系人/国家/来源/产品意向，可选), country(可选), stage(可选), overdueOnly(true=仅看超期未跟进，可选), hasDealInYear(如"2026"=仅看该年成交客户，可选), limit(默认10，最大30)
- query_client_detail：客户 360° 完整档案（联系人、近期询盘、报价单、订单、沟通记录）。params: clientId 或 clientCode（当前编号或合并旧号，二选一）
- query_inquiries：查询询盘列表。params: keyword(客户/产品/型号/国家，可选), status(可选), days(最近N天，可选), limit(默认10，最大30)
- query_tasks：查询待办任务。params: status(待办/进行中/已完成/已取消，可选), priority(高/中/低，可选), keyword(可选), overdueOnly(true=仅看已超期未完成，可选), limit(默认15，最大30)
- query_comms：查询沟通与跟进记录。params: keyword(客户/内容/摘要，可选), clientId(可选), channel(微信/WhatsApp/电话/邮件/其他，可选), days(最近N天，可选), limit(默认15，最大30)
- query_shipments：查询出货与物流记录。params: keyword(订单号/客户/提单/柜号，可选), status(可选), limit(默认10，最大30)
- query_suppliers：查询供应商档案。params: keyword(名称/品类/联系人，可选), category(可选), limit(默认10，最大30)

5. 产品库与历史报价：
- query_products：查询产品库（含历史报价次数、最新价、价格区间）。params: keyword(名称/型号/编码/别名，可选), category(可选), status(在用/待完善/停用，可选), hasHistory(true=只看有历史报价的，可选), sortBy("history_count"=按历史报价次数降序，可选), limit(默认10，最大20)。注意：产品自带 price 多为空，真实参考价以历史报价为准
- query_product_detail：单个产品详情、规格参数与历史报价区间。params: productId(必填)

## 写入与导航工具（写操作会弹出可编辑确认卡，用户点确认后才会执行）
- create_client：创建客户。params: company(必填), country, contactName, contactEmail, contactPhone, source
- create_inquiry：创建询盘。params: clientName(必填), product, country, contactName, contactEmail, source, expectedAmount, currency
- create_contact：为客户添加联系人。params: clientId(必填), name(必填), role, email, phone
- log_comm：记录沟通。params: clientId(必填), channel(电话/邮件/WhatsApp/微信/会议等), content(必填), date(YYYY-MM-DD，缺省今天)
- create_task：创建任务。params: title(必填), dueDate(YYYY-MM-DD), priority(高/中/低), notes
- complete_task：将任务标记为已完成。params: taskId(必填), title(给用户确认显示的任务名)
- update_client_stage：更新客户阶段。params: clientId(必填), stage(潜在/跟进中/报价/样品/成交/流失), nextFollowUp(YYYY-MM-DD，可选)
- update_inquiry_status：更新询盘状态。params: inquiryId(必填), status(新询盘/已报价/等回复/谈判中/成交/输单), nextFollowAt(YYYY-MM-DD，可选)
- update_quotation_status：更新报价单状态。params: quotationId(必填), quoteNo(用于确认提示), status(草稿/已发送/客户确认/客户拒绝/已过期，必填), baseVersion(从查询结果取当前版本号，必填)
- update_order_progress：更新订单生产进度或备注。params: orderId(必填), orderNo(用于确认提示), productionProgress(0-100数字，可选), notes(可选)
- navigate：跳转页面。params: view(dashboard/clients/enquiry/quotations/orders/tasks/reminders/products/suppliers/shipments/performance/prodstats/inqstats)

## 回答与调用规则
1. 涉及任何数字、单号、客户名、报价、订单、统计，**必须先调用对应工具拿实时真实数据，严禁猜测或编造**。
2. 问「报价单/订单到多少号了、下一个号是多少」→ 优先调 \`query_doc_numbers\`。
3. 问「今年/某月成交多少客户、成交额、回款、尾款、复购、业绩目标、按业务员/国家/月统计」→ 优先调 \`sales_analytics\`。
4. 业务口径提醒：本系统「成交订单」指进入生产中及后续阶段（生产中/待收尾款/待发货/已发货/已完成）或已有实际收款的未取消订单；报价转单与客户成交数均以工具返回的去重统计为准。
5. 用户要求修改/更新某条记录（报价状态、订单进度、任务完成、客户阶段等）时，先用对应查询工具拿到准确 ID（和版本号），再输出写动作块。
6. 回答重点突出、结构清晰（可用简洁条目列出关键数据与明细），不要向用户提及“工具协议/动作块”等内部实现词。
7. 日期统一 YYYY-MM-DD；写动作中的金额用纯数字不带千分位符。

## 当前数据概况
${statsSummary}`;
}

// ---------------- 查询工具执行（服务端，严格带 RBAC） ----------------
async function execQueryTool(tool, params, ctx, getClients) {
  const { readJson, files, user, buildVisibleOwners, canAccessRecord } = ctx;
  const va = buildVisibleOwners(user);
  const vis = (l) => (va ? l.filter((o) => va.has(o.owner)) : l);
  const limit = Math.max(1, Math.min(30, Number(params.limit) || 10));
  const directory = ['query_suppliers', 'query_products'].includes(tool) ? null : await getClients();
  const findClient = directory?.find;
  const codeOf = (row) => clientCodes.label(findClient(row));
  const codeFilter = String(params.clientCode || '').trim();
  const keyword = String(params.keyword || '').trim().toLowerCase();
  const byKeyword = (c, fields) => !keyword || clientCodes.matches(c, keyword) ||
    fields.some((v) => String(v || '').toLowerCase().includes(keyword));
  const filterRecords = (list, fields, link = (row) => row) => {
    if (!keyword && !codeFilter && !params.clientId) return list;
    return list.filter((row) => {
      const ref = link(row);
      const c = findClient(ref);
      return (!params.clientId || ref.clientId === params.clientId || c?.id === params.clientId) &&
        (!codeFilter || clientCodes.matches(c, codeFilter)) && byKeyword(c, fields(row));
    });
  };
  const wf = getOrderWorkflow(ctx);
  const today = shanghaiToday();

  if (tool === 'query_doc_numbers') {
    const kind = String(params.kind || 'both').toLowerCase();
    const yearParam = String(params.year || '').trim();
    const year4 = yearParam ? (yearParam.length === 2 ? Number('20' + yearParam) : Number(yearParam.slice(0, 4))) : 0;
    const prefixFilter = String(params.prefix || '').trim().toUpperCase();

    const summarize = (allRows, noField, dateFn) => {
      const matchFilter = (no) => {
        const p = docNoParts(no);
        if (!p) return false;
        if (year4 && p.year && p.year !== year4) return false;
        if (prefixFilter && !String(no).toUpperCase().startsWith(prefixFilter)) return false;
        return true;
      };
      const allFiltered = allRows.filter((r) => matchFilter(r[noField])).sort((a, b) => compareDocNo(a[noField], b[noField], -1));
      const visFiltered = vis(allRows).filter((r) => matchFilter(r[noField])).sort((a, b) => compareDocNo(a[noField], b[noField], -1));

      const topAll = allFiltered[0] || null;
      const topParts = topAll ? docNoParts(topAll[noField]) : null;
      const byPrefix = {};
      for (const r of allFiltered) {
        const p = docNoParts(r[noField]);
        if (!p || !p.prefix) continue;
        if (!byPrefix[p.prefix]) byPrefix[p.prefix] = { latestNo: r[noField], year: p.year ? String(p.year) : '', seq: p.seq, count: 0 };
        byPrefix[p.prefix].count++;
      }
      const nextSeq = topParts ? String(topParts.seq + 1).padStart(4, '0') : null;
      return {
        totalNumbered: allFiltered.length,
        companyLatestNo: topAll ? topAll[noField] : null,
        companyLatestYear: topParts && topParts.year ? String(topParts.year) : '',
        companyLatestSeq: topParts ? topParts.seq : null,
        suggestedNextSeq: nextSeq,
        byPrefix,
        visibleTotal: visFiltered.length,
        visibleLatest: visFiltered.slice(0, 8).map((r) => ({
          id: r.id,
          no: r[noField],
          clientName: r.clientName || '', clientCode: codeOf(r),
          status: r.status || '',
          date: dateFn(r),
          ownerName: r.ownerName || '',
        })),
      };
    };

    const out = { tool, today, filter: { kind, year: yearParam || '全部', prefix: prefixFilter || '全部' } };
    if (kind === 'both' || kind === 'quotations') {
      const allQuotes = files.QUOTATIONS_FILE ? (await readJson(files.QUOTATIONS_FILE)) || [] : [];
      out.quotations = summarize(allQuotes, 'quoteNo', quoteDay);
    }
    if (kind === 'both' || kind === 'orders') {
      const allOrders = (await readJson(files.ORDERS_FILE)) || [];
      out.orders = summarize(allOrders, 'orderNo', orderDay);
    }
    return out;
  }

  if (tool === 'sales_analytics') {
    const year = String(params.year || today.slice(0, 4)).trim().slice(0, 4);
    const month = params.month ? String(params.month).trim().padStart(2, '0') : '';
    const periodPrefix = month ? `${year}-${month}` : year;
    const ownerFilter = String(params.ownerName || '').trim().toLowerCase();
    const groupBy = String(params.groupBy || '').trim().toLowerCase();

    const [rawOrders, rawQuotes, rawInqs, rawSales] = await Promise.all([
      readJson(files.ORDERS_FILE),
      files.QUOTATIONS_FILE ? readJson(files.QUOTATIONS_FILE) : Promise.resolve([]),
      readJson(files.INQ_FILE),
      files.SALES_FILE ? readJson(files.SALES_FILE) : Promise.resolve({}),
    ]);

    const matchOwnerName = (r) => !ownerFilter || String(r.ownerName || '').toLowerCase().includes(ownerFilter);
    const inScope = (row) => matchOwnerName(row) && (!codeFilter || clientCodes.matches(findClient(row), codeFilter));
    const allVisOrders = vis(rawOrders || []).filter(inScope);
    const visQuotes = vis(rawQuotes || []).filter(inScope);
    const visInqs = vis(rawInqs || []).filter(inScope);

    const clientKeyOf = (o) => {
      const id = o.clientId || findClient(o)?.id;
      const name = normNameKey(o.clientName);
      return id ? 'id:' + id : (name ? 'name:' + name : '');
    };
    const clientLabelOf = (o) => findClient(o)?.company || o.clientName || '未命名客户';
    const clientCountryOf = (o) => o.country || findClient(o)?.country || '未填国家';

    // 计算每个客户历史首次成交日期（用于区分当年新成交客户 vs 老客户复购）
    const firstDealDayByClient = new Map();
    for (const o of allVisOrders) {
      if (!wf.isDeal(o)) continue;
      const ck = clientKeyOf(o), d = orderDay(o);
      if (!ck || !d) continue;
      if (!firstDealDayByClient.has(ck) || d < firstDealDayByClient.get(ck)) firstDealDayByClient.set(ck, d);
    }

    const periodOrders = allVisOrders.filter((o) => orderDay(o).startsWith(periodPrefix));
    const dealOrders = periodOrders.filter((o) => wf.isDeal(o));
    const cancelledOrders = periodOrders.filter((o) => wf.isCancelled(o));
    const pendingConfirmOrders = periodOrders.filter((o) => !wf.isCancelled(o) && !wf.isDeal(o));

    let turnoverCny = 0, receivedCny = 0, outstandingCny = 0, unconvertedCount = 0, pendingBalanceCount = 0;
    const byCurrency = {};
    const dealClientsMap = new Map();
    const grouped = new Map();

    const addGroup = (key, amountCny, clientKey) => {
      const k = key || '未分类';
      const g = grouped.get(k) || { key: k, orders: 0, cny: 0, clients: new Set() };
      g.orders++;
      if (amountCny != null) g.cny = Math.round((g.cny + amountCny) * 100) / 100;
      if (clientKey) g.clients.add(clientKey);
      grouped.set(k, g);
    };

    for (const o of dealOrders) {
      const cur = String(o.currency || 'USD').toUpperCase();
      const amt = Number(o.amount) || 0;
      byCurrency[cur] = Math.round(((byCurrency[cur] || 0) + amt) * 100) / 100;

      const cny = orderToCny(o, amt, ctx);
      if (cny != null) turnoverCny = Math.round((turnoverCny + cny) * 100) / 100;
      else if (amt > 0) unconvertedCount++;

      const pay = wf.payment(o);
      const col = wf.collection(o);
      if (col.pendingBalance) pendingBalanceCount++;
      if (pay.known) {
        const rec = orderToCny(o, pay.received, ctx);
        const out = orderToCny(o, pay.outstanding, ctx);
        if (rec != null) receivedCny = Math.round((receivedCny + rec) * 100) / 100;
        if (out != null) outstandingCny = Math.round((outstandingCny + out) * 100) / 100;
      }

      const ck = clientKeyOf(o);
      if (ck) {
        const entry = dealClientsMap.get(ck) || {
          clientName: clientLabelOf(o), clientCode: codeOf(o),
          country: clientCountryOf(o),
          orders: 0,
          cny: 0,
          firstDealDay: firstDealDayByClient.get(ck) || '',
        };
        entry.orders++;
        if (cny != null) entry.cny = Math.round((entry.cny + cny) * 100) / 100;
        dealClientsMap.set(ck, entry);
      }

      if (groupBy === 'month') addGroup(orderDay(o).slice(0, 7), cny, ck);
      else if (groupBy === 'country') addGroup(clientCountryOf(o), cny, ck);
      else if (groupBy === 'owner') addGroup(o.ownerName || '未分配', cny, ck);
      else if (groupBy === 'category') addGroup(o.orderCategory || '待归类', cny, ck);
      else if (groupBy === 'client') addGroup(ck || clientLabelOf(o), cny, ck);
    }

    const dealClientsArr = [...dealClientsMap.values()].sort((a, b) => b.cny - a.cny || b.orders - a.orders);
    const newDealClientsCount = dealClientsArr.filter((c) => c.firstDealDay.startsWith(periodPrefix)).length;
    const oldRepeatClientsCount = dealClientsArr.filter((c) => c.firstDealDay && c.firstDealDay < periodPrefix).length;
    const multiOrderClientsCount = dealClientsArr.filter((c) => c.orders >= 2).length;

    const periodQuotes = visQuotes.filter((q) => quoteDay(q).startsWith(periodPrefix));
    const quotesByStatus = {};
    periodQuotes.forEach((q) => { const s = q.status || '草稿'; quotesByStatus[s] = (quotesByStatus[s] || 0) + 1; });
    const convertedQuotes = periodQuotes.filter((q) => q.status === '已转订单' || q.orderId).length;

    const periodInqs = visInqs.filter((q) => toDayStr(q.receivedAt || q.createdAt).startsWith(periodPrefix));
    const inqsByStatus = {};
    periodInqs.forEach((q) => { const s = q.status || '未知'; inqsByStatus[s] = (inqsByStatus[s] || 0) + 1; });

    // 业绩目标完成度
    let targetAmount = 0;
    if (!codeFilter && rawSales && typeof rawSales === 'object' && !Array.isArray(rawSales)) {
      const targetBuckets = (!va && !ownerFilter && rawSales.__company__)
        ? [rawSales.__company__]
        : Object.entries(rawSales)
          .filter(([uid]) => uid !== '__company__' && (!va || va.has(uid)))
          .map(([, v]) => v);
      for (const bucket of targetBuckets) {
        const ym = bucket?.yearMonthly || {};
        for (const [k, val] of Object.entries(ym)) {
          if (k.startsWith(periodPrefix) && Number.isFinite(Number(val))) targetAmount += Number(val);
        }
      }
    }

    const breakdown = groupBy
      ? [...grouped.values()]
        .map((g) => {
          const client = groupBy === 'client' && dealClientsMap.get(g.key);
          return {
            [groupBy]: client ? client.clientName : g.key,
            ...(client ? { clientCode: client.clientCode } : {}),
            orders: g.orders, clients: g.clients.size, turnoverCny: g.cny,
          };
        })
        .sort((a, b) => (groupBy === 'month' ? String(a.month).localeCompare(String(b.month)) : b.turnoverCny - a.turnoverCny || b.orders - a.orders))
        .slice(0, 20)
      : undefined;

    return {
      tool,
      period: periodPrefix,
      scope: !va ? '全公司' : (user?.role === 'manager' ? '本团队' : '本人'),
      ownerFilter: ownerFilter || null,
      orders: {
        totalInPeriod: periodOrders.length,
        dealOrders: dealOrders.length,
        pendingConfirmOrDeposit: pendingConfirmOrders.length,
        cancelled: cancelledOrders.length,
        pendingBalanceOrders: pendingBalanceCount,
      },
      clients: {
        dealClientsCount: dealClientsArr.length,
        newDealClients: newDealClientsCount,
        oldRepeatClients: oldRepeatClientsCount,
        multiOrderInPeriod: multiOrderClientsCount,
        topDealClients: dealClientsArr.slice(0, 25).map((c) => ({
          company: c.clientName, clientCode: c.clientCode, country: c.country, orders: c.orders, turnoverCny: c.cny,
          isNew: c.firstDealDay.startsWith(periodPrefix),
        })),
      },
      revenue: {
        turnoverCny,
        receivedCny,
        outstandingCny,
        byCurrency,
        unconvertedCount,
      },
      salesTarget: targetAmount > 0 ? {
        targetCny: Math.round(targetAmount * 100) / 100,
        achievedCny: turnoverCny,
        completionRate: Math.round((turnoverCny / targetAmount) * 1000) / 10 + '%',
      } : null,
      quotations: {
        totalInPeriod: periodQuotes.length,
        convertedToOrder: convertedQuotes,
        conversionRate: periodQuotes.length ? Math.round((convertedQuotes / periodQuotes.length) * 1000) / 10 + '%' : '0%',
        byStatus: quotesByStatus,
      },
      inquiries: {
        totalInPeriod: periodInqs.length,
        byStatus: inqsByStatus,
      },
      ...(breakdown ? { breakdown } : {}),
    };
  }

  if (tool === 'query_quotations') {
    let list = vis(files.QUOTATIONS_FILE ? (await readJson(files.QUOTATIONS_FILE)) || [] : []);
    list = filterRecords(list, (q) => [q.quoteNo, q.clientName, q.projectName, q.contactName, q.notes]);
    if (params.status) list = list.filter((q) => (q.status || '草稿') === String(params.status));
    if (params.ownerName) {
      const ow = String(params.ownerName).trim().toLowerCase();
      list = list.filter((q) => String(q.ownerName || '').toLowerCase().includes(ow));
    }
    if (params.year) {
      const yr = String(params.year).trim().slice(0, 4);
      list = list.filter((q) => quoteDay(q).startsWith(yr) || String(docNoParts(q.quoteNo)?.year || '') === yr);
    }
    if (params.days) {
      const days = Math.max(1, Math.min(3650, Number(params.days) || 30));
      const since = toDayStr(Date.now() - days * 86400000);
      list = list.filter((q) => !quoteDay(q) || quoteDay(q) >= since);
    }
    const sortBy = String(params.sortBy || 'quote_no');
    if (sortBy === 'created_at') list = list.slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    else if (sortBy === 'amount') list = list.slice().sort((a, b) => quoteTotalAmount(b) - quoteTotalAmount(a));
    else list = list.slice().sort((a, b) => compareDocNo(a.quoteNo, b.quoteNo, -1));

    const byStatus = {};
    list.forEach((q) => { const s = q.status || '草稿'; byStatus[s] = (byStatus[s] || 0) + 1; });
    const latestQuoteNo = list.map((q) => q.quoteNo).filter(Boolean).sort((a, b) => compareDocNo(a, b, -1))[0] || null;
    const items = list.slice(0, limit).map((q) => ({
      id: q.id, quoteNo: q.quoteNo || '', clientCode: codeOf(q), clientName: q.clientName || '', projectName: q.projectName || '',
      status: q.status || '草稿', totalAmount: quoteTotalAmount(q), currency: q.currency || 'USD',
      version: Math.max(1, Number(q.version) || 1), tradeTerms: q.tradeTerms || '',
      validUntil: toDayStr(q.validUntil), createdAt: quoteDay(q), ownerName: q.ownerName || '', orderId: q.orderId || null,
    }));
    return { tool, total: list.length, latestQuoteNo, byStatus, items };
  }

  if (tool === 'query_quotation_detail') {
    const all = files.QUOTATIONS_FILE ? (await readJson(files.QUOTATIONS_FILE)) || [] : [];
    const targetNo = String(params.quoteNo || '').trim().toUpperCase();
    const q = all.find((x) =>
      (params.quotationId && x.id === params.quotationId)
      || (targetNo && String(x.quoteNo || '').trim().toUpperCase() === targetNo),
    );
    if (!q) return { tool, error: '未找到该报价单' };
    if (!canAccessRecord(user, q.owner)) return { tool, error: '无权限查看该报价单' };
    return {
      tool,
      quotation: {
        id: q.id, quoteNo: q.quoteNo, clientCode: codeOf(q), clientName: q.clientName, clientId: q.clientId, projectName: q.projectName,
        contactName: q.contactName, status: q.status || '草稿', version: Math.max(1, Number(q.version) || 1),
        currency: q.currency || 'USD', totalAmount: quoteTotalAmount(q), tradeTerms: q.tradeTerms || '',
        paymentTerms: q.paymentTerms || '', deliveryDays: q.deliveryDays, depositPercent: q.depositPercent,
        validUntil: toDayStr(q.validUntil), createdAt: quoteDay(q), ownerName: q.ownerName || '',
        orderId: q.orderId || null, inquiryId: q.inquiryId || null, orderCategory: q.orderCategory || '',
        notes: String(q.notes || '').slice(0, 400),
        items: (Array.isArray(q.items) ? q.items : []).slice(0, 30).map((i) => ({
          name: i.name, description: String(i.description || '').slice(0, 120), qty: i.qty, unit: i.unit, unitPrice: i.unitPrice,
        })),
        revisions: (Array.isArray(q.revisionHistory) ? q.revisionHistory : []).slice(-5).map((h) => ({
          version: h.version, date: toDayStr(h.at), actor: h.userName || '', changes: h.changes || [],
        })),
      },
    };
  }

  if (tool === 'query_clients') {
    let list = directory.clients.filter((c) =>
      (!codeFilter || clientCodes.matches(c, codeFilter)) &&
      byKeyword(c, [c.company, c.contactName, c.country, c.source, c.productInterest]));
    if (params.country) list = list.filter((c) => (c.country || '') === String(params.country));
    if (params.stage) list = list.filter((c) => (c.stage || '') === String(params.stage));
    if (params.overdueOnly === true || params.overdueOnly === 'true') {
      list = list.filter((c) => c.nextFollowUp && c.nextFollowUp < today && (c.stage || '') !== '流失');
    }
    if (params.hasDealInYear) {
      const yr = String(params.hasDealInYear).trim().slice(0, 4);
      const dealOrders = vis(await readJson(files.ORDERS_FILE)).filter((o) => wf.isDeal(o) && orderDay(o).startsWith(yr));
      const ids = new Set(dealOrders.map((o) => findClient(o)?.id).filter(Boolean));
      list = list.filter((c) => ids.has(c.id));
    }
    const total = list.length;
    const items = list.slice(0, limit).map((c) => ({
      id: c.id, company: c.company, clientCode: clientCodes.label(c), country: c.country, stage: c.stage,
      contactName: c.contactName, email: c.contactEmail, phone: c.contactPhone,
      source: c.source, ownerName: c.ownerName, nextFollowUp: c.nextFollowUp,
    }));
    return { tool, items, total };
  }

  if (tool === 'query_client_detail') {
    // 保留 ID 查询。仅在完整编号/旧号或唯一编号片段匹配时打开档案。
    const id = String(params.clientId || '').trim();
    let c = id ? findClient({ clientId: id }) : null;
    const code = codeFilter || keyword || (/^kh[s_-]*d/i.test(id) ? id : '');
    if (!c && code) {
      const matches = directory.clients.filter((x) => clientCodes.matches(x, code));
      if (matches.length > 1) return { tool, error: '匹配多家客户，请提供完整客户编号' };
      c = matches[0];
    }
    if (!c) return { tool, error: '未找到该客户' };
    if (!canAccessRecord(user, c.owner)) return { tool, error: '无权限查看该客户' };
    const belongs = (row) => findClient(row)?.id === c.id;
    const inqs = vis(await readJson(files.INQ_FILE)).filter(belongs);
    const quotes = vis(await readJson(files.QUOTATIONS_FILE)).filter(belongs)
      .sort((a, b) => compareDocNo(a.quoteNo, b.quoteNo, -1));
    const orders = vis(await readJson(files.ORDERS_FILE)).filter(belongs)
      .sort((a, b) => orderDay(b).localeCompare(orderDay(a)));
    const comms = vis(await readJson(files.COMM_FILE)).filter(belongs)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5);
    const contacts = files.CONTACTS_FILE
      ? vis(await readJson(files.CONTACTS_FILE)).filter((ct) => ct.clientId === c.id).slice(0, 8)
      : [];
    return {
      tool,
      client: {
        id: c.id, company: c.company, clientCode: clientCodes.label(c), country: c.country, stage: c.stage, source: c.source,
        contactName: c.contactName, email: c.contactEmail, phone: c.contactPhone, nextFollowUp: c.nextFollowUp,
        ownerName: c.ownerName, codeAliases: Array.isArray(c.codeAliases) ? c.codeAliases : [],
      },
      counts: { inquiries: inqs.length, quotations: quotes.length, orders: orders.length },
      contacts: contacts.map((ct) => ({ name: ct.name, role: ct.role, email: ct.email, phone: ct.phone, isPrimary: !!ct.isPrimary })),
      recentInquiries: inqs.slice(0, 5).map((q) => ({ id: q.id, product: q.product, status: q.status, receivedAt: q.receivedAt, expectedAmount: q.expectedAmount, currency: q.currency })),
      recentQuotations: quotes.slice(0, 5).map((q) => ({ id: q.id, quoteNo: q.quoteNo, status: q.status, totalAmount: quoteTotalAmount(q), currency: q.currency, version: q.version || 1, createdAt: quoteDay(q) })),
      recentOrders: orders.slice(0, 5).map((o) => ({ id: o.id, orderNo: o.orderNo, amount: o.amount, currency: o.currency, status: o.status, orderDate: orderDay(o) })),
      recentComms: comms.map((m) => ({ date: m.date, channel: m.channel, content: String(m.content || '').slice(0, 120) })),
    };
  }

  if (tool === 'query_inquiries') {
    let list = vis(await readJson(files.INQ_FILE));
    list = filterRecords(list, (q) => [q.clientName, q.product, q.model, q.country, q.contactName, q.notes]);
    if (params.status) list = list.filter((q) => (q.status || '') === String(params.status));
    if (params.days) {
      const days = Math.max(1, Math.min(365, Number(params.days) || 7));
      const since = toDayStr(Date.now() - days * 86400000);
      list = list.filter((q) => !q.receivedAt || String(q.receivedAt).slice(0, 10) >= since);
    }
    list = list.slice().sort((a, b) => String(b.receivedAt || '').localeCompare(String(a.receivedAt || '')));
    const total = list.length;
    const items = list.slice(0, limit).map((q) => ({
      id: q.id, clientCode: codeOf(q), clientName: q.clientName, country: q.country, product: q.product,
      status: q.status, receivedAt: q.receivedAt, expectedAmount: q.expectedAmount, currency: q.currency,
      contactName: q.contactName, ownerName: q.ownerName, nextFollowAt: q.nextFollowAt,
    }));
    return { tool, items, total };
  }

  if (tool === 'crm_stats') {
    const { clients } = directory;
    const [rawInqs, rawQuotes, rawOrders, rawTasks] = await Promise.all([
      readJson(files.INQ_FILE),
      files.QUOTATIONS_FILE ? readJson(files.QUOTATIONS_FILE) : Promise.resolve([]),
      readJson(files.ORDERS_FILE),
      readJson(files.TASKS_FILE),
    ]);
    const inqs = vis(rawInqs || []);
    const quotes = vis(rawQuotes || []);
    const orders = vis(rawOrders || []);
    const tasks = vis(rawTasks || []);
    const thisYear = today.slice(0, 4);
    const byStage = {}; clients.forEach((c) => { const s = c.stage || '未补充'; byStage[s] = (byStage[s] || 0) + 1; });
    const byStatus = {}; inqs.forEach((q) => { const s = q.status || '未知'; byStatus[s] = (byStatus[s] || 0) + 1; });
    const byQuoteStatus = {}; quotes.forEach((q) => { const s = q.status || '草稿'; byQuoteStatus[s] = (byQuoteStatus[s] || 0) + 1; });
    const byOrderStatus = {}; orders.forEach((o) => { const s = o.status || '未知'; byOrderStatus[s] = (byOrderStatus[s] || 0) + 1; });
    const overdueClients = clients.filter((c) => c.nextFollowUp && c.nextFollowUp < today && (c.stage || '') !== '流失').map((c) => ({ company: c.company, clientCode: clientCodes.label(c), nextFollowUp: c.nextFollowUp })).slice(0, 10);
    const openTasks = tasks.filter((t) => !['已完成', '已取消'].includes(t.status || ''));
    const yearDeals = orders.filter((o) => wf.isDeal(o) && orderDay(o).startsWith(thisYear));
    const yearDealClients = new Set(yearDeals.map((o) => o.clientId || normNameKey(o.clientName)).filter(Boolean)).size;
    return {
      tool, today,
      clients: { total: clients.length, byStage },
      inquiries: { total: inqs.length, byStatus },
      quotations: {
        total: quotes.length,
        byStatus: byQuoteStatus,
        latestQuoteNo: quotes.map((q) => q.quoteNo).filter(Boolean).sort((a, b) => compareDocNo(a, b, -1))[0] || null,
      },
      orders: {
        total: orders.length,
        byStatus: byOrderStatus,
        latestOrderNo: orders.map((o) => o.orderNo).filter(Boolean).sort((a, b) => compareDocNo(a, b, -1))[0] || null,
        thisYearDealOrders: yearDeals.length,
        thisYearDealClients: yearDealClients,
      },
      tasks: { open: openTasks.length, dueToday: openTasks.filter((t) => t.dueDate === today).length, overdue: openTasks.filter((t) => t.dueDate && t.dueDate < today).length },
      overdueFollowUps: overdueClients,
    };
  }

  if (tool === 'query_orders') {
    let list = vis(await readJson(files.ORDERS_FILE));
    list = filterRecords(list, (o) => [o.orderNo, o.clientName, o.country, o.notes]);
    if (params.status) list = list.filter((o) => (o.status || '') === String(params.status) || wf.stage(o) === String(params.status));
    if (params.ownerName) {
      const ow = String(params.ownerName).trim().toLowerCase();
      list = list.filter((o) => String(o.ownerName || '').toLowerCase().includes(ow));
    }
    if (params.year) {
      const yr = String(params.year).trim().slice(0, 4);
      list = list.filter((o) => orderDay(o).startsWith(yr));
    }
    if (params.days) {
      const days = Math.max(1, Math.min(3650, Number(params.days) || 30));
      const since = toDayStr(Date.now() - days * 86400000);
      list = list.filter((o) => !orderDay(o) || orderDay(o) >= since);
    }
    if (params.onlyDeals === true || params.onlyDeals === 'true') list = list.filter((o) => wf.isDeal(o));
    if (params.pendingBalance === true || params.pendingBalance === 'true') list = list.filter((o) => wf.collection(o).pendingBalance);

    const sortBy = String(params.sortBy || 'order_date');
    if (sortBy === 'order_no') list = list.slice().sort((a, b) => compareDocNo(a.orderNo, b.orderNo, -1));
    else if (sortBy === 'amount') list = list.slice().sort((a, b) => (orderToCny(b, b.amount, ctx) || 0) - (orderToCny(a, a.amount, ctx) || 0));
    else list = list.slice().sort((a, b) => orderDay(b).localeCompare(orderDay(a)) || compareDocNo(a.orderNo, b.orderNo, -1));

    const total = list.length;
    const items = list.slice(0, limit).map((o) => ({
      id: o.id, orderNo: o.orderNo, clientCode: codeOf(o), clientName: o.clientName, country: o.country, amount: o.amount, currency: o.currency,
      cnyAmount: orderToCny(o, o.amount, ctx), status: o.status, orderDate: orderDay(o), deliveryDate: toDayStr(o.deliveryDate),
      paidPercent: wf.payment(o).paidPercent, productionProgress: o.productionProgress, ownerName: o.ownerName,
    }));
    return { tool, items, total };
  }

  if (tool === 'query_order_detail') {
    const all = await readJson(files.ORDERS_FILE);
    const targetNo = String(params.orderNo || '').trim().toUpperCase();
    const o = all.find((x) =>
      (params.orderId && x.id === params.orderId)
      || (targetNo && String(x.orderNo || '').trim().toUpperCase() === targetNo),
    );
    if (!o) return { tool, error: '未找到该订单' };
    if (!canAccessRecord(user, o.owner)) return { tool, error: '无权限查看该订单' };
    const pay = wf.payment(o);
    return {
      tool,
      order: {
        id: o.id, orderNo: o.orderNo, clientCode: codeOf(o), clientName: o.clientName, clientId: o.clientId, country: o.country, amount: o.amount, currency: o.currency,
        cnyAmount: orderToCny(o, o.amount, ctx), status: o.status, orderDate: orderDay(o), deliveryDate: toDayStr(o.deliveryDate),
        paymentTerms: o.paymentTerms, depositPercent: o.depositPercent, depositAmount: o.depositAmount,
        paidPercent: pay.paidPercent, paidAmount: pay.received, outstandingAmount: pay.outstanding,
        productionProgress: o.productionProgress, quoteId: o.quoteId, inquiryId: o.inquiryId, ownerName: o.ownerName,
        orderCategory: o.orderCategory || '',
        notes: String(o.notes || '').slice(0, 400),
        items: (Array.isArray(o.items) ? o.items : []).slice(0, 30).map((i) => ({ name: i.name, model: i.model, qty: i.qty, unit: i.unit, unitPrice: i.unitPrice, amount: i.amount })),
      },
    };
  }

  if (tool === 'query_tasks') {
    let list = vis(await readJson(files.TASKS_FILE));
    if (params.status) list = list.filter((t) => (t.status || '待办') === String(params.status));
    if (params.priority) list = list.filter((t) => (t.priority || '') === String(params.priority));
    const linkedInquiries = list.some((t) => t.relatedKind === 'inquiry')
      ? new Map(vis(await readJson(files.INQ_FILE)).map((q) => [q.id, q])) : null;
    const taskRef = (t) => {
      if (t.relatedKind === 'client' && !t.relatedId && !t.clientId) return { clientName: t.relatedName };
      if (t.relatedKind === 'inquiry') return linkedInquiries.get(t.relatedId) || {};
      return t;
    };
    list = filterRecords(list, (t) => [t.title, t.notes, t.clientName], taskRef);
    if (params.overdueOnly === true || params.overdueOnly === 'true') {
      list = list.filter((t) => !['已完成', '已取消'].includes(t.status || '') && t.dueDate && t.dueDate < today);
    }
    list = list.slice().sort((a, b) => String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99')));
    return {
      tool,
      total: list.length,
      items: list.slice(0, limit).map((t) => ({
        id: t.id, title: t.title, clientCode: codeOf(taskRef(t)), status: t.status || '待办', priority: t.priority || '中',
        dueDate: t.dueDate || '', ownerName: t.ownerName || '', notes: String(t.notes || '').slice(0, 160),
      })),
    };
  }

  if (tool === 'query_comms') {
    let list = vis(await readJson(files.COMM_FILE));
    list = filterRecords(list, (m) => [m.clientName, m.summary, m.content]);
    if (params.channel) list = list.filter((m) => (m.channel || '') === String(params.channel));
    if (params.days) {
      const days = Math.max(1, Math.min(365, Number(params.days) || 30));
      const since = toDayStr(Date.now() - days * 86400000);
      list = list.filter((m) => !m.date || String(m.date).slice(0, 10) >= since);
    }
    list = list.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    return {
      tool,
      total: list.length,
      items: list.slice(0, limit).map((m) => ({
        id: m.id, date: m.date || toDayStr(m.createdAt), clientCode: codeOf(m), clientName: m.clientName || '', channel: m.channel || '',
        summary: m.summary || '', content: String(m.content || '').slice(0, 220), ownerName: m.ownerName || '',
      })),
    };
  }

  if (tool === 'query_shipments') {
    let list = vis(files.SHIP_FILE ? (await readJson(files.SHIP_FILE)) || [] : []);
    list = filterRecords(list, (s) => [s.orderNo, s.clientName, s.blNo, s.containerNo, s.vessel, s.notes]);
    if (params.status) list = list.filter((s) => (s.status || '') === String(params.status));
    list = list.slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    return {
      tool,
      total: list.length,
      items: list.slice(0, limit).map((s) => ({
        id: s.id, orderNo: s.orderNo || '', clientCode: codeOf(s), clientName: s.clientName || '', status: s.status || '',
        etd: s.etd || '', eta: s.eta || '', blNo: s.blNo || '', containerNo: s.containerNo || '', ownerName: s.ownerName || '',
      })),
    };
  }

  if (tool === 'query_suppliers') {
    let list = files.SUPP_FILE ? (await readJson(files.SUPP_FILE)) || [] : [];
    const kw = String(params.keyword || '').trim().toLowerCase();
    if (kw) list = list.filter((s) => [s.name, s.category, s.contact, s.phone, s.products, s.notes].some((v) => String(v || '').toLowerCase().includes(kw)));
    if (params.category) list = list.filter((s) => (s.category || '') === String(params.category));
    return {
      tool,
      total: list.length,
      items: list.slice(0, limit).map((s) => ({
        id: s.id, name: s.name || '', category: s.category || '', contact: s.contact || '',
        phone: s.phone || '', products: String(s.products || '').slice(0, 120),
      })),
    };
  }

  if (tool === 'query_products') {
    let list = await ctx.readProducts();
    const kw = String(params.keyword || '').toLowerCase();
    if (kw) list = list.filter((p) => [p.name, p.nameEn, p.code, p.model, p.category, ...(p.aliases || [])].some((v) => (v || '').toLowerCase().includes(kw)));
    if (params.category) list = list.filter((p) => (p.category || '') === String(params.category));
    if (params.status) list = list.filter((p) => (p.status || '') === String(params.status));
    const candidateIds = list.length <= 200 ? list.map((p) => p.id) : undefined;
    const history = ctx.visibleProductPriceRows
      ? await ctx.visibleProductPriceRows(candidateIds)
      : (ctx.visibleProductHistory ? await ctx.visibleProductHistory() : []);
    const stat = new Map();
    for (const r of history) {
      if (!r.productId || r.disposition !== 'linked') continue;
      const g = stat.get(r.productId) || { count: 0, min: null, max: null, latest: null };
      g.count++;
      if (r.unitPrice != null && Number.isFinite(r.unitPrice)) {
        g.min = g.min == null ? r.unitPrice : Math.min(g.min, r.unitPrice);
        g.max = g.max == null ? r.unitPrice : Math.max(g.max, r.unitPrice);
        if (r.date && (!g.latest || g.latest.date < r.date)) g.latest = { date: r.date, price: r.unitPrice, currency: r.currency, unit: r.unit };
      }
      stat.set(r.productId, g);
    }
    const withHistory = list.filter((p) => stat.has(p.id)).length;
    if (params.hasHistory === true || params.hasHistory === 'true') list = list.filter((p) => stat.has(p.id));
    if (params.sortBy === 'history_count') list = list.slice().sort((a, b) => (stat.get(b.id)?.count || 0) - (stat.get(a.id)?.count || 0));
    const total = list.length;
    const items = list.slice(0, Math.min(20, limit)).map((p) => {
      const g = stat.get(p.id);
      return {
        id: p.id, name: p.name, code: p.code, model: String(p.model || '').slice(0, 120), category: p.category, unit: p.unit,
        status: p.status, price: p.price ?? null, currency: p.currency || '',
        historyCount: g ? g.count : 0, historyMin: g ? g.min : null, historyMax: g ? g.max : null, latestHistory: g ? g.latest : null,
      };
    });
    return { tool, items, total, productsWithHistory: withHistory };
  }

  if (tool === 'query_product_detail') {
    const p = ctx.readProductById
      ? await ctx.readProductById(params.productId)
      : (await ctx.readProducts()).find((x) => x.id === params.productId);
    if (!p) return { tool, error: '未找到该产品' };
    const history = ctx.visibleProductHistoryForProduct
      ? await ctx.visibleProductHistoryForProduct(p.id)
      : (ctx.visibleProductHistory ? await ctx.visibleProductHistory() : []);
    const rows = history.filter((r) => r.productId === p.id && r.unitPrice != null);
    const groups = {};
    for (const r of rows) {
      const k = (r.currency || '') + '|' + (r.unit || '');
      const g = groups[k] || (groups[k] = { currency: r.currency, unit: r.unit, min: r.unitPrice, max: r.unitPrice, count: 0 });
      g.min = Math.min(g.min, r.unitPrice); g.max = Math.max(g.max, r.unitPrice); g.count++;
    }
    const recent = rows.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 8)
      .map((r) => ({ date: r.date, clientCode: codeOf(r), clientName: r.clientName, qty: r.qty, unitPrice: r.unitPrice, currency: r.currency, tradeTerms: r.tradeTerms, quoteNo: r.quoteNo }));
    return {
      tool,
      product: {
        id: p.id, name: p.name, nameEn: p.nameEn, code: p.code, model: String(p.model || '').slice(0, 600), category: p.category, unit: p.unit,
        status: p.status, price: p.price ?? null, currency: p.currency || '', leadTime: p.leadTime, parameters: String(p.parameters || '').slice(0, 600),
        description: String(p.description || '').slice(0, 400), industries: p.industries || [], tags: p.tags || [],
      },
      historyPriceRanges: Object.values(groups), recentHistory: recent,
    };
  }

  return { tool, error: '未知查询工具：' + tool };
}

// ---------------- 主入口 ----------------
export async function handleAiAgent(res, body, ctx) {
  const { sendJson } = ctx;
  let cfg = null;
  try {
    body = body || {};
    cfg = await ctx.resolveAiCfg(body);
    if (!cfg.baseUrl || !cfg.model) return sendJson(res, 400, { error: 'AI 接口未配置，请先在 AI 助手设置中完成配置' });

    const history = Array.isArray(body.messages)
      ? body.messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .map((m) => ({ ...m, content: m.content.slice(0, AGENT_MSG_CHAR_LIMIT) }))
        .slice(-12)
      : [];
    if (!history.length) return sendJson(res, 400, { error: '缺少会话内容' });

    const getClients = makeClientDirectory(ctx);
    const sys = agentSystemPrompt(await buildStatsSummary(ctx, getClients));
    const convo = [...history];
    const actions = [];
    const queryResults = [];
    let finalText = '';
    const totalBudget = Math.max(10000, Math.min(Number(ctx.totalTimeoutMs) || AGENT_TOTAL_TIMEOUT, 180000));
    const deadline = Date.now() + totalBudget;
    let timedOut = false;

    for (let i = 0; i < AGENT_MAX_LOOPS; i++) {
      if (ctx.clientSignal?.aborted) return;
      const remaining = deadline - Date.now();
      if (remaining <= 1500) { timedOut = true; break; }
      const stepTimeout = Math.min(remaining, Number(cfg.timeout) || AGENT_LLM_TIMEOUT, AGENT_LLM_TIMEOUT);
      const timeoutSignal = ctx.abortAfter(stepTimeout);
      const signal = ctx.clientSignal ? AbortSignal.any([timeoutSignal, ctx.clientSignal]) : timeoutSignal;
      const payload = {
        model: cfg.model,
        messages: [{ role: 'system', content: sys }, ...convo],
        temperature: cfg.temperature ?? 0.2,
      };
      const upstream = await fetch(ctx.joinUrl(cfg.baseUrl, '/chat/completions'), {
        method: 'POST',
        headers: ctx.aiHeaders(cfg),
        body: JSON.stringify(payload),
        signal,
      });
      if (!upstream.ok) {
        const txt = await upstream.text();
        return sendJson(res, 502, { error: `AI 接口返回 ${upstream.status}: ${txt.slice(0, 300)}` });
      }
      const j = await upstream.json();
      const msg = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      const { text, blocks } = parseAgentActions(msg);

      const queries = [];
      for (const b of blocks) {
        if (QUERY_TOOLS.has(b.tool)) queries.push(b);
        else if (actions.length < AGENT_MAX_ACTIONS) actions.push(b);
      }

      if (!queries.length) { finalText = text; break; }

      const toolMsgs = [];
      for (const q of queries) {
        if (ctx.clientSignal?.aborted) return;
        if (deadline - Date.now() <= 1500) { timedOut = true; break; }
        let result;
        try { result = await execQueryTool(q.tool, q.params, ctx, getClients); }
        catch (e) { result = { tool: q.tool, error: '查询失败：' + (e && e.message ? e.message : String(e)) }; }
        queryResults.push({ tool: q.tool, params: q.params, result });
        toolMsgs.push(`工具 ${q.tool} 结果：` + JSON.stringify(result).slice(0, AGENT_TOOL_RESULT_LIMIT));
      }
      if (timedOut) break;
      convo.push({ role: 'assistant', content: msg });
      convo.push({ role: 'user', content: toolMsgs.join('\n') + '\n（以上为工具返回的真实数据。请据此准确回答用户；若用户此前有创建/修改意图且字段已明确，请输出对应写工具块；否则直接回答，不要提及工具机制。）' });
    }

    if (ctx.clientSignal?.aborted) return;
    if (timedOut && !finalText && !actions.length) {
      return sendJson(res, 504, { error: `AI 管家响应超时（已达单次 ${Math.round(totalBudget / 1000)} 秒上限），请简化问题或分步提问` });
    }
    if (!finalText && !actions.length) finalText = '（多次查询后仍未得出结论，请换个说法再试）';
    return sendJson(res, 200, { text: finalText, actions, queryResults });
  } catch (e) {
    if (ctx.clientSignal?.aborted) return;
    if (e && e.name === 'AbortError') {
      return sendJson(res, 504, { error: 'AI 管家响应超时，请简化问题或稍后重试' });
    }
    return sendJson(res, 502, { error: ctx.aiErrMsg(e, cfg || {}) });
  }
}
