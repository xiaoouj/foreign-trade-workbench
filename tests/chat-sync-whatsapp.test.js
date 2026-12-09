import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createChatSyncRoutes } from '../chat-sync.js';

function makeEnv() {
  const store = { clients: [], contacts: [], 'chat-bindings': [], inquiries: [], comms: [], tasks: [] };
  const users = [{ id: 'u_admin', username: 'admin', name: '管理员', role: 'admin' }];
  let seq = 1;
  const genId = () => 'id_' + (seq++);
  const isBusinessManager = (u) => !!u && ['admin', 'manager'].includes(u.role);
  const canAccessRecord = (u, ownerId) => isBusinessManager(u) || (!!ownerId && ownerId === u.id);
  const visibleRecords = (rows, u) => rows.filter((r) => canAccessRecord(u, r.owner));
  const route = createChatSyncRoutes({
    read: async (base) => JSON.parse(JSON.stringify(store[base] || [])),
    write: async (base, rows) => { store[base] = JSON.parse(JSON.stringify(rows)); },
    body: async (req) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString('utf8');
      return raw ? JSON.parse(raw) : {};
    },
    send: (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); },
    users: () => users,
    resolveAiCfg: () => ({ baseUrl: 'http://127.0.0.1:1', model: 'none', apiKey: '', timeout: 300 }),
    joinUrl: (b, s) => b + s,
    aiHeaders: () => ({}),
    abortAfter: (ms) => AbortSignal.timeout(ms),
    isBusinessManager, canAccessRecord, visibleRecords,
    logAudit: () => {},
    genId,
    now: () => 1795420800000,
  });
  return { store, users, route };
}

test('chat-sync WhatsApp: phone-based binding, @lid customerId binding, group skip', async (t) => {
  const { store, users, route } = makeEnv();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      const handled = await route(req, res, url, url.pathname, req.method, users[0]);
      if (!handled) { res.writeHead(404); res.end('nf'); }
    } catch (e) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (p, method = 'GET', input, expect = 200) => {
    const res = await fetch(base + p, { method, headers: input !== undefined ? { 'Content-Type': 'application/json' } : {}, body: input === undefined ? undefined : JSON.stringify(input) });
    const json = await res.json();
    assert.equal(res.status, expect, JSON.stringify(json));
    return json;
  };

  // 1) 有真实手机号：未匹配 -> 建档（phone 绑定）
  const buyer = { name: 'Ahmed', company: 'Ahmed Trading LLC', phone: '971501234567', email: '' };
  const messages = [
    { id: 'w1', side: 'buyer', sender: 'Ahmed', sentAt: '10:01', text: 'Hi, price for 5 conveyors?' },
    { id: 'w2', side: 'seller', sender: '我', sentAt: '10:05', text: 'USD 6000 each FOB' },
  ];
  const m1 = await call('/api/chat-sync/match', 'POST', { channel: 'whatsapp', customerId: '', imInquiryId: '', buyer });
  assert.equal(m1.matched, false);

  const c1 = await call('/api/chat-sync/commit', 'POST', {
    mode: 'create', channel: 'whatsapp', customerId: '', imInquiryId: '', buyer,
    clientDraft: { company: 'Ahmed Trading LLC', contactName: 'Ahmed', contactPhone: '971501234567', country: '阿联酋' },
    summary: '客户询问5台输送机价格', messages,
    inquiry: { action: 'create', product: '输送机', status: '已报价' },
  });
  assert.equal(c1.ok, true);
  assert.equal(c1.binding.channel, 'whatsapp');
  assert.equal(c1.binding.externalType, 'phone');
  assert.equal(c1.binding.externalKey, '971501234567');
  assert.equal(c1.comm.channel, 'WhatsApp');

  // 2) 再次打开同一号码 -> binding 命中
  const m2 = await call('/api/chat-sync/match', 'POST', { channel: 'whatsapp', customerId: '', imInquiryId: '', buyer });
  assert.equal(m2.matched, true);
  assert.equal(m2.matchType, 'binding');
  assert.deepEqual(m2.syncedMessageIds, ['w1', 'w2']);

  // 3) @lid（无手机号，用 chatId 作为 customerId）也能绑定
  const lidBuyer = { name: 'Lid User', company: 'Lid Co', phone: '', email: '' };
  const c2 = await call('/api/chat-sync/commit', 'POST', {
    mode: 'create', channel: 'whatsapp', customerId: '99887766@lid', imInquiryId: '', buyer: lidBuyer,
    clientDraft: { company: 'Lid Co', contactName: 'Lid User' }, summary: '初步接触', messages: [{ id: 'L1', side: 'buyer', text: 'hello' }],
  });
  assert.equal(c2.ok, true);
  assert.equal(c2.binding.externalType, 'customerId');
  assert.equal(c2.binding.externalKey, '99887766@lid');
  const m3 = await call('/api/chat-sync/match', 'POST', { channel: 'whatsapp', customerId: '99887766@lid', imInquiryId: '', buyer: lidBuyer });
  assert.equal(m3.matched, true);

  // 4) 手机号后 8 位匹配（客户档案里号码带国家码/分隔符）
  store.clients.push({ id: 'c_phone', company: 'Pre Existing', contactPhone: '+1 415-555-0199', owner: 'u_admin', ownerName: '管理员' });
  const m4 = await call('/api/chat-sync/match', 'POST', { channel: 'whatsapp', customerId: '', buyer: { name: 'X', company: 'Y', phone: '4155550199' } });
  // 4155550199 与 +1 415-555-0199 后8位一致 -> 命中 phone
  assert.equal(m4.client.id, 'c_phone');
  assert.equal(m4.matchType, 'phone');

  // 5) 手动绑定无任何外部标识（customerId/imInquiryId/phone 均为空）-> clientId 兜底必成
  store.inquiries.push({ id: 'iq_manual', clientId: 'c_phone', product: 'Conveyor', status: '已报价', owner: 'u_admin', updatedAt: 100 });
  const bNoExt = await call('/api/chat-sync/bind', 'POST', {
    channel: 'whatsapp', clientId: 'c_phone', customerId: '', imInquiryId: '', buyer: { name: 'Mr. Satish Nair', phone: '' },
  });
  assert.equal(bNoExt.ok, true);
  assert.equal(bNoExt.binding.externalType, 'clientId');
  assert.equal(bNoExt.binding.externalKey, 'client:c_phone');
  assert.equal(bNoExt.inquiries.length, 1);

  // 6) 同时带 @c.us customerId 与 phone 绑定后，仅凭 phone 或仅凭 customerId 均可命中
  const bCus = await call('/api/chat-sync/bind', 'POST', {
    channel: 'whatsapp', clientId: 'c_phone', customerId: '14155550199@c.us', imInquiryId: '', buyer: { name: 'Pre Existing', phone: '14155550199' },
  });
  assert.equal(bCus.binding.externalType, 'customerId');
  assert.equal(bCus.binding.externalKey, '14155550199@c.us');
  const m5ByPhoneOnly = await call('/api/chat-sync/match', 'POST', {
    channel: 'whatsapp', customerId: '', buyer: { name: 'Other', phone: '4155550199' },
  });
  assert.equal(m5ByPhoneOnly.matched, true);
  assert.equal(m5ByPhoneOnly.matchType, 'binding');
  assert.equal(m5ByPhoneOnly.client.id, 'c_phone');

  // 7) header 兜底标识（wa-header:...）绑定与再次匹配
  const bHdr = await call('/api/chat-sync/bind', 'POST', {
    channel: 'whatsapp', clientId: 'c_phone', customerId: 'wa-header:Mr. Satish Nair', imInquiryId: '', buyer: { name: 'Mr. Satish Nair', phone: '' },
  });
  assert.equal(bHdr.binding.externalType, 'customerId');
  assert.equal(bHdr.binding.externalKey, 'wa-header:Mr. Satish Nair');
  const m6ByHdr = await call('/api/chat-sync/match', 'POST', {
    channel: 'whatsapp', customerId: 'wa-header:Mr. Satish Nair', buyer: { name: 'Mr. Satish Nair', phone: '' },
  });
  assert.equal(m6ByHdr.matched, true);
  assert.equal(m6ByHdr.matchType, 'binding');
  assert.equal(m6ByHdr.client.id, 'c_phone');
});
