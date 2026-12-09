import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { upsertCatalog } from '../db/dal.js';
import { createCatalogRoutes } from '../catalog-routes.js';
import { parseDocumentIsolated } from '../doc-parser.js';
import { handleAiAgent } from '../ai-agent.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('upsertCatalog performs incremental upsert and selective deletes without full-table wipe', async () => {
  const calls = [];
  const conn = {
    beginTransaction: async () => calls.push('begin'),
    query: async (sql, args) => calls.push([sql, args]),
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
  };
  await upsertCatalog(
    { products: [{ id: 'p1', name: 'Conveyor' }], 'product-history': [{ id: 'h1', productId: 'p1' }] },
    conn,
    { 'product-category-settings': ['old-cat'] },
  );
  const sqls = calls.filter(Array.isArray).map(([sql]) => sql);
  assert(sqls.some((s) => s.includes('INSERT INTO `products`') && s.includes('ON DUPLICATE KEY UPDATE')));
  assert(sqls.some((s) => s.includes('INSERT INTO `product_history`') && s.includes('ON DUPLICATE KEY UPDATE')));
  assert(sqls.some((s) => s === 'DELETE FROM `product_category_settings` WHERE id IN (?)'));
  assert(!sqls.some((s) => /^DELETE FROM `(products|product_history)`$/.test(s)));
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('catalog routes use incremental upsert and targeted reads when canUpsert is enabled', async () => {
  const fullReads = [];
  const upserts = [];
  const productMap = new Map([
    ['p1', { id: 'p1', name: '滚筒机', status: '在用', updatedAt: 100 }],
    ['p2', { id: 'p2', name: '滚筒机旧', status: '在用', updatedAt: 100 }],
  ]);
  const historyMap = new Map([
    ['h1', { id: 'h1', productId: 'p2', disposition: 'linked', unitPrice: 100, currency: 'USD', kind: '客户对外报价', date: '2026-10-01' }],
    ['h2', { id: 'h2', productId: null, disposition: 'review', unitPrice: 50, currency: 'USD', kind: '客户对外报价', date: '2026-10-02' }],
  ]);
  let bodyInput = null;
  const route = createCatalogRoutes({
    root,
    read: async (base) => {
      if (base === 'product-category-settings') return [];
      fullReads.push(base);
      return [];
    },
    write: async () => { throw new Error('should not full-write'); },
    commit: async () => { throw new Error('should not full-commit'); },
    canUpsert: () => true,
    upsertCatalog: async (collections, removals) => { upserts.push({ collections, removals }); },
    readProductsById: async (ids) => ids.map((id) => productMap.get(id)).filter(Boolean),
    readHistoryByIds: async (ids) => ids.map((id) => historyMap.get(id)).filter(Boolean),
    readHistoryByProductIds: async (ids) => [...historyMap.values()].filter((r) => ids.includes(r.productId)),
    body: async () => bodyInput,
    send: (res, status, value) => { res.status = status; res.value = value; },
    audit: () => {},
  });
  const admin = { id: 'admin', name: 'Admin', role: 'admin' };
  const call = async (p, method, body) => {
    bodyInput = body;
    const res = { setHeader() {} };
    await route({}, res, new URL('http://local' + p), p, method, admin);
    return res;
  };

  assert.equal((await call('/api/products', 'POST', { name: '新设备' })).status, 201);
  assert.equal((await call('/api/products/p1', 'PUT', { name: '滚筒机V2' })).status, 200);
  assert.equal((await call('/api/products/bulk', 'POST', { ids: ['p1'], patch: { status: '待完善' } })).status, 200);
  assert.equal((await call('/api/products/review/h2', 'POST', { action: 'link', productId: 'p1' })).status, 200);
  assert.equal((await call('/api/products/merge', 'POST', { keepId: 'p1', removeIds: ['p2'] })).status, 200);
  assert.equal((await call('/api/products/p2/detail', 'GET')).status, 200);
  assert.deepEqual(fullReads, []);
  assert.equal(upserts.length, 5);
  assert.equal(upserts[3].collections['product-history'][0].id, 'h2');
  assert.equal(upserts[4].collections['product-history'][0].productId, 'p1');
});

test('parseDocumentIsolated parses text and enforces worker isolation', async () => {
  const txt = await parseDocumentIsolated('.txt', Buffer.from('\uFEFFHello CRM\nLine 2', 'utf8'));
  assert.equal(txt, 'Hello CRM\nLine 2');
  await assert.rejects(() => parseDocumentIsolated('.pdf', Buffer.from('not-a-pdf')), /Invalid PDF|解析/);
});

test('handleAiAgent enforces total deadline and stops when client disconnects', async () => {
  const slowModel = http.createServer((req, res) => {
    setTimeout(() => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: '<<<AI_ACTION>>>{"tool":"crm_stats","params":{}}<<<END>>>' } }] }));
    }, 300);
  });
  slowModel.listen(0, '127.0.0.1');
  await once(slowModel, 'listening');
  const port = slowModel.address().port;
  try {
    let out = null;
    const clientAbort = new AbortController();
    setTimeout(() => clientAbort.abort(), 80);
    await handleAiAgent({}, { messages: [{ role: 'user', content: '查统计' }] }, {
      user: { id: 'admin', role: 'admin' },
      sendJson: (res, status, data) => { out = { status, data }; },
      clientSignal: clientAbort.signal,
      resolveAiCfg: async () => ({ baseUrl: `http://127.0.0.1:${port}`, model: 'test', timeout: 5000 }),
      joinUrl: (b, p) => b + p,
      aiHeaders: () => ({}),
      abortAfter: (ms) => AbortSignal.timeout(ms),
      aiErrMsg: (e) => String(e.message || e),
      readJson: async () => [],
      buildVisibleOwners: () => null,
      canAccessRecord: () => true,
      files: { CLIENTS_FILE: 'c', INQ_FILE: 'i', ORDERS_FILE: 'o', TASKS_FILE: 't' },
    });
    assert.equal(out, null);
  } finally {
    slowModel.close();
  }
});

test('CRM import analyze does not block order saves, mail routes return 410, and slow logs record', { timeout: 45000 }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ftw-perf-'));
  const probe = http.createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const port = probe.address().port; await new Promise((r) => probe.close(r));
  const password = crypto.randomUUID();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, FTW_DATA_DIR: dir, FTW_STORAGE: 'json', FTW_ADMIN_PASSWORD: password, PORT: String(port), FTW_SLOW_LOG_MS: '150' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  t.after(async () => { if (child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit'); } await fs.rm(dir, { recursive: true, force: true }); });

  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    if (child.exitCode !== null) throw Error(log);
    try { if ((await fetch(base + '/api/version')).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const req = (p, method = 'GET', body, tok) => fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const admin = await (await req('/api/login', 'POST', { username: 'admin', password })).json();
  const tok = admin.token;

  // 1) Mail routes retired
  for (const [m, p] of [['GET', '/api/mail/accounts'], ['POST', '/api/mail/send'], ['GET', '/api/mail/sent'], ['GET', '/api/mail/imap']]) {
    assert.equal((await req(p, m, m === 'POST' ? { to: 'x@y.com' } : undefined, tok)).status, 410);
  }

  // 2) Slow CRM import analyze must NOT block concurrent order saves
  let releaseModel;
  let modelHit;
  const hitPromise = new Promise((r) => { modelHit = r; });
  const mockLlm = http.createServer((rq, rs) => {
    modelHit();
    releaseModel = () => {
      rs.setHeader('Content-Type', 'application/json');
      rs.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ clients: [{ company: 'Acme Ltd', country: 'US' }], contacts: [], inquiries: [], comms: [] }) } }] }));
    };
  });
  mockLlm.listen(0, '127.0.0.1'); await once(mockLlm, 'listening');
  t.after(() => mockLlm.close());
  await req('/api/ai/config', 'PUT', { baseUrl: `http://127.0.0.1:${mockLlm.address().port}`, model: 'mock', timeout: 10000 }, tok);

  const created = await (await req('/api/crm-imports', 'POST', {
    filename: 'leads.txt',
    data: Buffer.from('Customer: Acme Ltd, USA', 'utf8').toString('base64'),
  }, tok)).json();
  assert(created.id);

  const analyzePromise = req(`/api/crm-imports/${created.id}/analyze`, 'POST', {}, tok);
  await hitPromise;
  // Delay > FTW_SLOW_LOG_MS so slow log fires too
  await new Promise((r) => setTimeout(r, 200));
  const saveOrder = await req('/api/orders', 'POST', { orderNo: 'PERF-001', clientName: 'Fast Client', amount: 100, currency: 'USD' }, tok);
  assert.equal(saveOrder.status, 201);
  releaseModel();
  const analyzeRes = await analyzePromise;
  assert.equal(analyzeRes.status, 200);
  const analyzeJson = await analyzeRes.json();
  assert.equal(analyzeJson.status, 'review');

  // 3) Slow request log written
  await new Promise((r) => setTimeout(r, 100));
  const slowLog = await fs.readFile(path.join(dir, 'logs', 'slow-requests.jsonl'), 'utf8');
  assert(slowLog.includes(`/api/crm-imports/${created.id}/analyze`), slowLog);
});
