import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/order-workflow.js';
import { handleAiAgent } from '../ai-agent.js';

function makeStore() {
  return {
    CLIENTS_FILE: [
      { id: 'c1', company: 'Alpha Corp', country: '美国', stage: '成交', owner: 'u1', ownerName: 'Alice' },
      { id: 'c2', company: 'Beta GmbH', country: '德国', stage: '成交', owner: 'u2', ownerName: 'Bob' },
      { id: 'c3', company: 'Gamma Co', country: '美国', stage: '跟进中', owner: 'u1', ownerName: 'Alice', nextFollowUp: '2026-01-01' },
    ],
    QUOTATIONS_FILE: [
      { id: 'q1', quoteNo: 'ST96240183', clientId: 'c2', clientName: 'Beta GmbH', status: '已过期', currency: 'USD', totalAmount: 1000, version: 1, createdAt: Date.parse('2024-11-18T00:00:00Z'), owner: 'u2', ownerName: 'Bob' },
      { id: 'q2', quoteNo: 'ST96260166', clientId: 'c2', clientName: 'Beta GmbH', status: '已发送', currency: 'USD', totalAmount: 20000, version: 2, createdAt: Date.parse('2026-12-07T00:00:00Z'), owner: 'u2', ownerName: 'Bob' },
      { id: 'q3', quoteNo: 'ST92260167', clientId: 'c1', clientName: 'Alpha Corp', status: '已转订单', currency: 'USD', totalAmount: 10000, version: 1, createdAt: Date.parse('2026-12-11T00:00:00Z'), owner: 'u1', ownerName: 'Alice', orderId: 'o1' },
      { id: 'q4', quoteNo: 'ST92260152-1', clientId: 'c1', clientName: 'Alpha Corp', status: '草稿', currency: 'USD', totalAmount: 5000, version: 1, createdAt: Date.parse('2026-11-13T00:00:00Z'), owner: 'u1', ownerName: 'Alice' },
    ],
    ORDERS_FILE: [
      // 2023 10 位长单号（历史上曾因截尾 6 位 860920 误排在 2026 年前）
      { id: 'o_old23', orderNo: 'ST9223860920', clientId: 'c1', clientName: 'DemoCo, S.A', country: '美国', amount: 1000, currency: 'USD', status: '已完成', orderDate: '2023-09-07', paidPercent: 100, owner: 'u1', ownerName: 'Alice', orderFx: { rate: 7.2, cnyAmount: 7200 } },
      // 2025 9 位长单号
      { id: 'o_old25', orderNo: 'ST922500126', clientId: 'c1', clientName: 'Alpha Corp', country: '美国', amount: 2000, currency: 'USD', status: '已完成', orderDate: '2025-08-25', paidPercent: 100, owner: 'u1', ownerName: 'Alice', orderFx: { rate: 7.2, cnyAmount: 14400 } },
      // 2025 历史成交（让 Alpha Corp 成为 2026 老客户复购）
      { id: 'o0', orderNo: 'ST92250019-1', clientId: 'c1', clientName: 'Alpha Corp', country: '美国', amount: 5000, currency: 'USD', status: '已完成', orderDate: '2025-08-10', paidPercent: 100, owner: 'u1', ownerName: 'Alice', orderFx: { rate: 7.2, cnyAmount: 36000 } },
      // 2026 成交单 1（Alpha, u1）
      { id: 'o1', orderNo: 'ST92260167', clientId: 'c1', clientName: 'Alpha Corp', country: '美国', amount: 10000, currency: 'USD', status: '生产中', orderDate: '2026-06-15', paidPercent: 30, owner: 'u1', ownerName: 'Alice', orderCategory: '输送机', orderFx: { rate: 7.0, cnyAmount: 70000 } },
      // 2026 成交单 2（Beta, u2，新客户首单）
      { id: 'o2', orderNo: 'ST96260166', clientId: 'c2', clientName: 'Beta GmbH', country: '德国', amount: 20000, currency: 'USD', status: '已完成', orderDate: '2026-09-20', paidPercent: 100, owner: 'u2', ownerName: 'Bob', orderCategory: '窑炉', orderFx: { rate: 7.0, cnyAmount: 140000 } },
      // 2026 未成交（待收预付款）
      { id: 'o3', orderNo: 'ST92260168', clientId: 'c3', clientName: 'Gamma Co', country: '美国', amount: 8000, currency: 'USD', status: '待收预付款', orderDate: '2026-10-01', paidPercent: 0, owner: 'u1', ownerName: 'Alice', orderFx: { rate: 7.0, cnyAmount: 56000 } },
      // 2026 已取消
      { id: 'o4', orderNo: 'ST96260160', clientId: 'c2', clientName: 'Beta GmbH', country: '德国', amount: 3000, currency: 'USD', status: '已取消', orderDate: '2026-05-01', owner: 'u2', ownerName: 'Bob' },
    ],
    INQ_FILE: [
      { id: 'i1', clientName: 'Alpha Corp', product: '滚筒机', status: '成交', receivedAt: '2026-06-01', owner: 'u1', ownerName: 'Alice' },
    ],
    COMM_FILE: [
      { id: 'm1', clientId: 'c1', clientName: 'Alpha Corp', channel: 'WhatsApp', date: '2026-12-10', content: '确认交期', owner: 'u1', ownerName: 'Alice' },
      { id: 'm2', clientId: 'c2', clientName: 'Beta GmbH', channel: '邮件', date: '2026-12-10', content: 'SECRET_BOB_NOTE', owner: 'u2', ownerName: 'Bob' },
    ],
    TASKS_FILE: [
      { id: 't1', title: '跟进 Alpha 尾款', status: '待办', priority: '高', dueDate: '2026-01-05', owner: 'u1', ownerName: 'Alice' },
      { id: 't2', title: 'Bob 私有任务', status: '待办', priority: '中', dueDate: '2026-12-20', owner: 'u2', ownerName: 'Bob' },
    ],
    CONTACTS_FILE: [],
    SALES_FILE: {
      __company__: { yearMonthly: { '2026-01': 100000, '2026-06': 200000 } },
      u1: { yearMonthly: { '2026-01': 50000, '2026-06': 50000 } },
    },
    SHIP_FILE: [],
    SUPP_FILE: [],
  };
}

async function runAgent(user, toolBlocks, store) {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    const content = calls === 1
      ? toolBlocks.map((b) => `<<<AI_ACTION>>>\n${JSON.stringify(b)}\n<<<END>>>`).join('\n')
      : '已核查完成。';
    return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
  };
  try {
    let out;
    const files = Object.fromEntries(Object.keys(store).map((k) => [k, k]));
    await handleAiAgent({}, { messages: [{ role: 'user', content: '测试提问' }] }, {
      user,
      files,
      readJson: async (f) => store[f] || [],
      buildVisibleOwners: (u) => (u.role === 'admin' ? null : new Set([u.id])),
      canAccessRecord: (u, owner) => u.role === 'admin' || u.id === owner,
      resolveAiCfg: async () => ({ baseUrl: 'http://mock', model: 'qwen4-35b' }),
      joinUrl: (a, b) => a + b,
      aiHeaders: () => ({}),
      abortAfter: () => undefined,
      aiErrMsg: (e) => String(e.message || e),
      sendJson: (res, status, data) => { out = { status, data }; },
    });
    return out;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('query_doc_numbers returns accurate latest quote/order numbers without leaking foreign clients to sales', async () => {
  const store = makeStore();
  const adminRes = await runAgent({ id: 'admin', role: 'admin', name: '管理员' }, [{ tool: 'query_doc_numbers', params: { kind: 'both' } }], store);
  assert.equal(adminRes.status, 200);
  const qt = adminRes.data.queryResults[0].result.quotations;
  assert.equal(qt.companyLatestNo, 'ST92260167');
  assert.equal(qt.suggestedNextSeq, '0168');
  assert.equal(qt.byPrefix.ST96.latestNo, 'ST96260166');
  assert.equal(qt.byPrefix.ST92.latestNo, 'ST92260167');
  const od = adminRes.data.queryResults[0].result.orders;
  assert.equal(od.companyLatestNo, 'ST92260168');
  assert.equal(od.suggestedNextSeq, '0169');

  const salesRes = await runAgent({ id: 'u1', role: 'sales', name: 'Alice' }, [{ tool: 'query_doc_numbers', params: { kind: 'quotations', year: '2026' } }], store);
  const sQt = salesRes.data.queryResults[0].result.quotations;
  assert.equal(sQt.companyLatestNo, 'ST92260167');
  assert.equal(sQt.visibleTotal, 2);
  assert(!JSON.stringify(sQt.visibleLatest).includes('Beta GmbH'));
});

test('sales_analytics calculates 2026 deal clients, repeat clients, revenue, targets and enforces RBAC', async () => {
  const store = makeStore();
  const adminRes = await runAgent({ id: 'admin', role: 'admin', name: '管理员' }, [
    { tool: 'sales_analytics', params: { year: '2026', groupBy: 'country' } },
  ], store);
  const a = adminRes.data.queryResults[0].result;
  assert.equal(a.orders.dealOrders, 2);
  assert.equal(a.orders.pendingConfirmOrDeposit, 1);
  assert.equal(a.orders.cancelled, 1);
  assert.equal(a.clients.dealClientsCount, 2);
  assert.equal(a.clients.newDealClients, 1);
  assert.equal(a.clients.oldRepeatClients, 1);
  assert.equal(a.revenue.turnoverCny, 210000);
  assert.equal(a.revenue.receivedCny, 161000);
  assert.equal(a.revenue.outstandingCny, 49000);
  assert.equal(a.salesTarget.targetCny, 300000);
  assert.equal(a.salesTarget.completionRate, '70%');
  assert.equal(a.quotations.totalInPeriod, 3);
  assert.equal(a.quotations.convertedToOrder, 1);
  assert.equal(a.breakdown.length, 2);

  // Sales u1 only sees own deal (Alpha Corp, 70000 CNY, target 100000)
  const salesRes = await runAgent({ id: 'u1', role: 'sales', name: 'Alice' }, [
    { tool: 'sales_analytics', params: { year: '2026' } },
  ], store);
  const sa = salesRes.data.queryResults[0].result;
  assert.equal(sa.clients.dealClientsCount, 1);
  assert.equal(sa.revenue.turnoverCny, 70000);
  assert.equal(sa.salesTarget.targetCny, 100000);
  assert(!JSON.stringify(sa).includes('Beta GmbH'));
});

test('query_quotations, query_quotation_detail, query_tasks and query_comms enforce sorting and RBAC', async () => {
  const store = makeStore();
  const adminRes = await runAgent({ id: 'admin', role: 'admin' }, [
    { tool: 'query_quotations', params: { sortBy: 'quote_no' } },
  ], store);
  assert.deepEqual(
    adminRes.data.queryResults[0].result.items.map((x) => x.quoteNo),
    ['ST92260167', 'ST96260166', 'ST92260152-1', 'ST96240183'],
  );

  const salesRes = await runAgent({ id: 'u1', role: 'sales' }, [
    { tool: 'query_quotation_detail', params: { quoteNo: 'ST96260166' } },
    { tool: 'query_tasks', params: { overdueOnly: true } },
    { tool: 'query_comms', params: {} },
  ], store);
  assert.match(salesRes.data.queryResults[0].result.error, /无权限/);
  assert.equal(salesRes.data.queryResults[1].result.total, 1);
  assert.equal(salesRes.data.queryResults[2].result.total, 1);
  assert(!JSON.stringify(salesRes.data).includes('SECRET_BOB_NOTE'));
});
