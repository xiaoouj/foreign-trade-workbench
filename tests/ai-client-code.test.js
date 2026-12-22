import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import '../public/order-workflow.js';
import { handleAiAgent } from '../ai-agent.js';

const current = 'KH-2026-0001-CN';
const old = 'KH-2024-0008-US';
const hidden = 'KH-2026-0020-DE';
const owner = 'u1';
const linked = { clientId: 'a', clientName: 'Alpha', owner };
const fixture = {
  CLIENTS_FILE: [
    { id: 'a', owner, company: 'Alpha', clientCode: current, codeAliases: [old], nextFollowUp: '2020-01-02' },
    { id: 'b', owner, company: 'Beta' },
    { id: 'c', owner: 'u2', company: 'Private', clientCode: hidden, codeAliases: ['KH-2024-0012-DE'] },
    { id: 'd', owner, company: 'Duplicate', clientCode: 'KH-2026-0002-CN' },
    { id: 'e', owner, company: 'Duplicate', clientCode: 'KH-2026-0003-CN' },
  ],
  INQ_FILE: [{ id: 'i', owner, clientName: ' Alpha ', product: 'Conveyor', receivedAt: '2026-05-01' }],
  QUOTATIONS_FILE: [{ id: 'q', ...linked, quoteNo: 'ST92260001', createdAt: '2026-05-01' }],
  ORDERS_FILE: [
    { id: 'o', ...linked, orderNo: 'ST92260001', amount: 120, currency: 'CNY', status: '已完成', orderDate: '2026-05-01' },
    { id: 'private', ...linked, owner: 'u2', orderNo: 'PRIVATE' },
    { id: 'other', ...linked, clientId: 'b', orderNo: 'OTHER' },
  ],
  COMM_FILE: [
    { id: 'm', ...linked, content: 'call' },
    { id: 'privateClient', ...linked, clientId: 'c' },
    { id: 'ambiguous', clientName: 'Duplicate', owner },
  ],
  TASKS_FILE: [
    { id: 't', owner, relatedKind: 'client', relatedId: 'a' },
    { id: 'ti', owner, relatedKind: 'inquiry', relatedId: 'i' },
  ],
  SHIP_FILE: [{ id: 's', owner, clientName: 'ALPHA' }],
  CONTACTS_FILE: [],
};

async function query(blocks) {
  const original = globalThis.fetch;
  let out, calls = 0, clientReads = 0;
  globalThis.fetch = async () => {
    const content = ++calls === 1 ? blocks.map(([tool, params = {}]) =>
      '<<<AI_ACTION>>>' + JSON.stringify({ tool, params }) + '<<<END>>>').join('\n') : 'Done';
    return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
  };
  try {
    await handleAiAgent({}, { messages: [{ role: 'user', content: '客户档案' }] }, {
      user: { id: owner, role: 'sales' },
      files: Object.fromEntries(Object.keys(fixture).map((key) => [key, key])),
      readJson: async (key) => {
        if (key === 'CLIENTS_FILE') clientReads++;
        return fixture[key];
      },
      buildVisibleOwners: () => new Set([owner]),
      canAccessRecord: (_, id) => id === owner,
      readProductById: async (id) => ({ id, name: 'Conveyor' }),
      visibleProductHistoryForProduct: async (id) => [{ ...linked, productId: id, unitPrice: 10 }],
      resolveAiCfg: async () => ({ baseUrl: 'http://mock', model: 'mock' }),
      joinUrl: (base, suffix) => base + suffix, aiHeaders: () => ({}),
      abortAfter: () => undefined, aiErrMsg: (e) => e.message,
      sendJson: (_, status, data) => { out = { status, data }; },
    });
    assert.equal(out.status, 200);
    assert.equal(clientReads, 1, 'one visible client index per request');
    return out.data.queryResults.map((r) => r.result);
  } finally {
    globalThis.fetch = original;
  }
}

test('AI client search resolves compact current and merged codes, preserves names and handles blank codes', async () => {
  const [list, oldList, detail, blank, multiple] = await query([
    ['query_clients', { keyword: 'kh20260001cn' }],
    ['query_clients', { clientCode: 'KH 2024 0008 US' }],
    ['query_client_detail', { clientCode: 'kh20240008us' }],
    ['query_clients', { keyword: 'Beta' }],
    ['query_client_detail', { clientCode: 'KH-2026' }],
  ]);
  assert.equal(list.total, 1);
  assert.deepEqual(list, oldList);
  assert.equal(list.items[0].clientCode, current);
  assert.equal(list.items[0].company, 'Alpha');
  assert.equal(detail.client.id, 'a');
  assert.equal(detail.client.clientCode, current);
  assert.deepEqual(detail.client.codeAliases, [old]);
  assert.deepEqual(detail.counts, { inquiries: 1, quotations: 1, orders: 1 });
  assert.equal(blank.items[0].clientCode, '');
  assert.match(multiple.error, /多家/);
});

test('AI filters linked lists by aliases with ID precedence and unique legacy names only', async () => {
  const tools = ['query_inquiries', 'query_quotations', 'query_orders', 'query_comms', 'query_tasks', 'query_shipments'];
  const lists = await query(tools.map((tool) => [tool, { keyword: 'kh20240008us' }]));
  for (const list of lists) {
    assert.equal(list.total, list.tool === 'query_tasks' ? 2 : 1, list.tool);
    assert.ok(list.items.every((r) => r.clientCode === current));
  }
  const [hiddenSearch, hiddenDetail, comms, byClient] = await query([
    ['query_clients', { keyword: hidden }],
    ['query_client_detail', { clientCode: 'kh20240012de' }],
    ['query_comms'],
    ['query_orders', { clientCode: old }],
  ]);
  assert.equal(hiddenSearch.total, 0);
  assert.equal(hiddenDetail.client, undefined);
  assert.ok(comms.items.filter((m) => m.id !== 'm').every((m) => m.clientCode === ''));
  assert.equal(byClient.total, 1);
  assert.equal(byClient.items[0].clientName, 'Alpha');
  assert.ok(!JSON.stringify([hiddenSearch, hiddenDetail, comms, byClient]).includes(hidden));
});

test('AI detail and aggregate results return current codes alongside original names and document numbers', async () => {
  const [q, o, doc, stats, sales, product] = await query([
    ['query_quotation_detail', { quotationId: 'q' }], ['query_order_detail', { orderId: 'o' }],
    ['query_doc_numbers'], ['crm_stats'],
    ['sales_analytics', { year: '2026', groupBy: 'client', clientCode: old }],
    ['query_product_detail', { productId: 'p' }],
  ]);
  assert.equal(q.quotation.quoteNo, 'ST92260001');
  assert.equal(o.order.clientName, 'Alpha');
  assert.equal(sales.breakdown[0].client, 'Alpha');
  assert.equal(sales.revenue.turnoverCny, 120);
  for (const row of [q.quotation, o.order, doc.quotations.visibleLatest[0], doc.orders.visibleLatest[0],
    stats.overdueFollowUps[0], sales.breakdown[0], sales.clients.topDealClients[0], product.recentHistory[0]]) {
    assert.equal(row.clientCode, current);
  }
});

test('AI cards escape current and merged codes and retain the internal client link', () => {
  const context = {
    window: {}, document: { readyState: 'loading', addEventListener() {} },
    FTWOrderWorkflow: globalThis.FTWOrderWorkflow,
    esc: (s) => String(s ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
  };
  vm.runInNewContext(readFileSync(new URL('../public/ai.js', import.meta.url), 'utf8'), context);
  const render = context.window.agentQueryCardHtml;
  const client = { id: 'a', company: 'Alpha', clientCode: current, codeAliases: [old, '<tag>'] };
  const detail = render({ tool: 'query_client_detail', result: { client } });
  assert.ok(detail.includes(current) && detail.includes(old) && detail.includes('data-ag-c="a"'));
  assert.ok(!detail.includes('<tag>'));
  for (const tool of ['query_clients', 'query_inquiries', 'query_quotations', 'query_orders', 'query_comms', 'query_tasks', 'query_shipments']) {
    assert.ok(render({ tool, result: { total: 1, items: [client] } }).includes(current), tool);
  }
});
