import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const midnight = (day) => Date.parse(day + 'T00:00:00+08:00');
const forged = {
  clientCode: 'KH-2000-9999-US', codeAliases: ['KH-1999-0001-CA'],
  createdAt: 1, originalCreatedAt: 2, codeDatePending: true,
};

// These overrides live only in the disposable child. UTC is still in 2026 while
// Shanghai is in 2027. Keep the clock moving for timeouts and ID generation.
const startScript = `
  import { Server } from 'node:http';
  const NativeDate = Date;
  const delta = NativeDate.parse('2026-12-31T16:05:00Z') - NativeDate.now();
  globalThis.Date = class extends NativeDate {
    static now() { return NativeDate.now() + delta; }
    constructor(...args) { super(...(args.length ? args : [NativeDate.now() + delta])); }
  };
  globalThis.fetch = async () => { throw new Error('No external requests in client API fixtures'); };
  const listen = Server.prototype.listen;
  Server.prototype.listen = function (...args) {
    this.once('listening', () => process.send(this.address().port));
    return listen.call(this, 0, '127.0.0.1', args.at(-1));
  };
  // PDF parsing is outside this fixture. Allow imports on hosts without native canvas bindings.
  globalThis.DOMMatrix ??= class {};
  await import('./server.js');
`;

async function fixture(t, clients = [], orders = []) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ftw-client-code-'));
  const password = randomUUID();
  let child, base, admin;
  async function stop() {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      await exited;
    }
  }
  t.after(async () => {
    await stop();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });
  await fs.writeFile(path.join(dir, 'clients.json'), JSON.stringify(clients));
  await fs.writeFile(path.join(dir, 'orders.json'), JSON.stringify(orders));

  async function request(route, method = 'GET', body, user = admin, statuses = [200]) {
    const response = await fetch(base + '/api/' + route, {
      method, signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: 'Bearer ' + user.token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.ok(statuses.includes(response.status), method + ' ' + route + ' → ' + response.status + ' ' + JSON.stringify(data));
    return data;
  }
  const login = (username) => request('login', 'POST', { username, password }, null);
  async function restart() {
    await stop();
    child = spawn(process.execPath, ['--input-type=module', '--eval', startScript], {
      cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: { ...process.env, FTW_STORAGE: 'json', FTW_DATA_DIR: dir, FTW_ADMIN_PASSWORD: password, PORT: '0', TZ: 'UTC' },
    });
    let log = '';
    child.stdout.on('data', chunk => { log += chunk; });
    child.stderr.on('data', chunk => { log += chunk; });
    const port = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Startup timed out: ' + log)), 20000);
      child.once('error', reject);
      child.once('exit', () => { clearTimeout(timeout); reject(Error('Startup failed: ' + log)); });
      child.once('message', value => { clearTimeout(timeout); resolve(value); });
    });
    base = 'http://127.0.0.1:' + port;
    admin = await login('admin');
  }
  const post = (route, body, user) => request(route, 'POST', body, user, [201]);
  const update = (id, body, user) => request('clients/' + id, 'PUT', body, user);
  const search = (code, user) => request('clients?code=' + encodeURIComponent(code), 'GET', undefined, user);
  await restart();
  await post('users', { username: 'rep', role: 'sales', password });
  return { request, post, update, search, restart, dir, rep: await login('rep') };
}

test('first startup uses earliest eligible order, keeps original dates and defers ambiguous or incomplete records', { timeout: 60000 }, async t => {
  const imported = Date.parse('2026-08-31T23:30:00Z');
  const clients = [
    ['b', 'Beta', '美国'], ['a', 'Alpha', '中国'], ['older', 'Earlier', '德国'],
    ['unknown', 'No country', ''], ['pending', 'No order', '日本'],
    ['dup1', 'Twin', '法国'], ['dup2', 'Twin', '法国'], ['invalid', 'Invalid', '加拿大'],
  ].map(([id, company, country]) => ({ id, company, country, owner: 'legacy', createdAt: imported }));
  const orders = [
    ['a', '2026-06-30', 'Old Alpha'], ['a', '2026-01-01', 'Old Alpha'],
    ['a', '2023-01-01', 'Alpha', '已取消'], ['', '2026-03-01', ' Beta '],
    ['older', '2025-12-31', 'Earlier'], ['unknown', '2025-10-13', 'No country'],
    ['', '2023-01-02', 'Twin'], ['deleted-id', '2024-01-01', 'No order'],
    ['invalid', '2025-02-29', 'Invalid'], ['invalid', '2027-01-02', 'Invalid'],
    ['invalid', '', 'Invalid'], ['invalid', '2020-02-29', 'Invalid', '已取消'],
  ].map(([clientId, orderDate, clientName, status = '已完成'], i) => ({
    id: 'o' + i, clientId, clientName, orderDate, owner: 'legacy', status, createdAt: imported, currency: 'CNY',
  }));
  const { request, update, search, rep, restart, dir } = await fixture(t, clients, orders);
  const backups = path.join(dir, '.backups', 'client-codes');
  const files = await fs.readdir(backups);
  assert.equal(files.length, 1);
  const backup = JSON.parse(await fs.readFile(path.join(backups, files[0]), 'utf8'));
  assert.deepEqual(backup.clients, clients);
  const read = async () => Object.fromEntries((await request('clients')).map(c => [c.id, c]));
  const first = await read();
  for (const [id, day, code] of [
    ['a', '2026-01-01', 'KH-2026-0001-CN'], ['b', '2026-03-01', 'KH-2026-0002-US'],
    ['older', '2025-12-31', 'KH-2025-0001-DE'], ['unknown', '2025-10-13', ''],
  ]) {
    assert.equal(first[id].createdAt, midnight(day), id);
    assert.equal(first[id].originalCreatedAt, imported);
    assert.equal(first[id].clientCode || '', code);
    assert.equal(first[id].codeDatePending, false);
  }
  for (const id of ['pending', 'dup1', 'dup2', 'invalid']) {
    assert.equal(first[id].codeDatePending, true, id);
    assert.ok(!first[id].clientCode);
  }
  assert.equal((await search('kh20260001cn'))[0].id, 'a');
  assert.deepEqual(await search('kh20260001'), []);
  assert.deepEqual(await search('kh20260001cn', rep), []);

  const confirmedCreationDate = '2026-04-12';
  await request('clients/pending', 'PUT', { confirmedCreationDate }, rep, [403]);
  await update('pending', { owner: rep.id });
  for (const day of ['2026-02-29', '2027-01-02']) {
    await request('clients/pending', 'PUT', { confirmedCreationDate: day }, rep, [400, 422]);
  }
  const pending = await update('pending', { ...forged, codeDatePending: false }, rep);
  assert.equal(pending.codeDatePending, true);
  assert.ok(!pending.clientCode);
  const confirmed = await update('pending', { confirmedCreationDate }, rep);
  assert.equal(confirmed.createdAt, midnight(confirmedCreationDate));
  assert.equal(confirmed.originalCreatedAt, imported);
  assert.equal(confirmed.codeDatePending, false);
  assert.equal(confirmed.clientCode, 'KH-2026-0003-JP');
  assert.equal((await search('kh20260003jp', rep))[0].id, 'pending');
  await request('clients/pending', 'PUT', { confirmedCreationDate: '2025-12-31' }, rep, [409]);
  assert.equal((await update('unknown', { country: '英国' })).clientCode, 'KH-2025-0002-GB');

  await restart();
  const again = await read();
  assert.deepEqual(await fs.readdir(backups), files);
  assert.equal(again.a.clientCode, first.a.clientCode);
  assert.equal(again.a.originalCreatedAt, imported);
  assert.equal(again.pending.clientCode, confirmed.clientCode);
  assert.equal(again.pending.createdAt, confirmed.createdAt);
  assert.equal(again.invalid.codeDatePending, true);
});

test('new IDs use Shanghai year, survive edits and chained merges, and never recycle deleted numbers after restart', { timeout: 60000 }, async t => {
  const { request, post, update, search, restart, rep } = await fixture(t);
  const create = (company, country) => post('clients', { company, country, ...forged });
  const keep = await create('Keep', '中国');
  assert.equal(keep.clientCode, 'KH-2027-0001-CN');
  assert.deepEqual(keep.codeAliases, []);
  assert.equal(keep.codeDatePending, false);
  assert.ok(keep.createdAt >= midnight('2027-01-01') && keep.createdAt < midnight('2027-01-02'));
  assert.notEqual(keep.originalCreatedAt, forged.originalCreatedAt);
  const edited = await update(keep.id, { ...forged, company: 'Renamed', country: '美国' });
  assert.equal(edited.clientCode, keep.clientCode);
  assert.deepEqual(edited.codeAliases, []);
  assert.equal(edited.createdAt, keep.createdAt);
  assert.equal(edited.codeDatePending, false);
  const incomplete = await create('Missing country', '');
  assert.ok(!incomplete.clientCode);
  assert.equal(incomplete.codeDatePending, false);
  const second = await update(incomplete.id, { country: '德国' });
  assert.equal(second.clientCode, 'KH-2027-0002-DE');
  const third = await create('Third', '日本');
  const merge = (a, b) => request('clients/merge', 'POST', { keepId: a.id, removeIds: [b.id] });
  await merge(second, third);
  const { client } = await merge(keep, second);
  assert.equal(client.clientCode, keep.clientCode);
  assert.equal(client.company, 'Renamed');
  assert.deepEqual(client.codeAliases.slice().sort(), [second.clientCode, third.clientCode].sort());
  const highest = await create('Highest', '美国');
  assert.equal(highest.clientCode, 'KH-2027-0004-US');
  await request('clients/' + highest.id, 'DELETE');
  await restart();
  for (const code of [keep.clientCode, second.clientCode, third.clientCode]) {
    const compact = code.toLowerCase().replaceAll('-', '');
    assert.deepEqual((await search(compact)).map(c => c.id), [keep.id]);
    assert.deepEqual(await search(compact, rep), []);
  }
  assert.equal((await create('After deletion', '法国')).clientCode, 'KH-2027-0005-FR');
});

test('concurrent import, manual creation and repeated quotation actions allocate unique annual slots', { timeout: 60000 }, async t => {
  const { request, post, rep } = await fixture(t);
  const quotation = await post('quotations', { clientName: 'From quote', currency: 'CNY' }, rep);
  const fromQuote = () => request('clients/from-quotation', 'POST',
    { ...forged, quoteId: quotation.id, company: 'From quote', country: '智利' }, rep, [200, 201]);
  const batch = (index) => post('clients/import', { records: ['德国', '日本'].map(country =>
    ({ ...forged, company: 'Batch ' + index + ' ' + country, country })) }, rep);
  const [one, two, manual, ...repeated] = await Promise.all([
    batch(1), batch(2), post('clients', { ...forged, company: 'Manual', country: '美国' }, rep),
    fromQuote(), fromQuote(), fromQuote(), fromQuote(),
  ]);
  assert.equal(one.added + two.added, 4);
  assert.equal(repeated.filter(r => r.created).length, 1);
  assert.equal(new Set(repeated.map(r => r.client.id)).size, 1);
  assert.ok(repeated.every(r => r.client.clientCode === repeated[0].client.clientCode));
  assert.match(repeated[0].client.clientCode, /^KH-2027-\d{4}-CL$/);
  assert.match(manual.clientCode, /^KH-2027-\d{4}-US$/);
  const rows = await request('clients', 'GET', undefined, rep);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.map(c => c.clientCode.slice(8, 12)).sort(), ['0001', '0002', '0003', '0004', '0005', '0006']);
  for (const c of rows) {
    assert.match(c.clientCode, /^KH-2027-\d{4}-(?:DE|JP|US|CL)$/);
    assert.deepEqual(c.codeAliases, []);
    assert.equal(c.codeDatePending, false);
    assert.equal(c.owner, rep.id);
  }
});
