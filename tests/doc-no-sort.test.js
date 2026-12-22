import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const context = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('function docNoParts('), source.indexOf('// ====== 外贸人工作台 前端逻辑 ======')), context);
const { docNoParts, docNoKey, compareDocNo, byDocNo } = context;

test('docNoParts parses standard, suffixed, long 2023-2025 ST, CN-suffixed, and legacy CA/PI numbers', () => {
  const parts = (v) => { const p = docNoParts(v); return p ? { year: p.year, seq: p.seq, sub: p.sub } : null; };
  assert.deepEqual(parts('ST92260167'), { year: 2026, seq: 167, sub: 0 });
  assert.deepEqual(parts('ST96260166'), { year: 2026, seq: 166, sub: 0 });
  assert.deepEqual(parts('ST92260152-1'), { year: 2026, seq: 152, sub: 1 });
  assert.deepEqual(parts('ST922500126'), { year: 2025, seq: 126, sub: 0 });
  assert.deepEqual(parts('ST922400122CN'), { year: 2024, seq: 122, sub: 0 });
  assert.deepEqual(parts('ST96240183'), { year: 2024, seq: 183, sub: 0 });
  assert.deepEqual(parts('ST9223860920'), { year: 2023, seq: 860920, sub: 0 });
  assert.deepEqual(parts('ST92238360906'), { year: 2023, seq: 8360906, sub: 0 });
  assert.deepEqual(parts('CA9823072801'), { year: 2023, seq: 72801, sub: 0 });
  assert.deepEqual(parts('CA92-220126001'), { year: 2022, seq: 126001, sub: 0 });
  assert.deepEqual(parts('CA94-2021101401'), { year: 2021, seq: 101401, sub: 0 });
  assert.deepEqual(parts('CA92-20210909-001'), { year: 2021, seq: 909, sub: 1 });
  assert.equal(parts(''), null);
  assert.equal(parts('未填写'), null);
  assert(docNoKey('ST92260158') > docNoKey('ST922500126'));
  assert(docNoKey('ST92260158') > docNoKey('ST9223860920'));
  assert(docNoKey('ST922500126') > docNoKey('ST922400122CN'));
});

test('compareDocNo orders all historical formats cleanly by year -> seq -> sub and pins blanks last', () => {
  const input = [
    'ST9223860920',
    'ST92238360906',
    'ST922500126',
    'ST922400122CN',
    'CA92-220126001',
    'ST96240183',
    'ST92260152-1',
    'ST96260096',
    '',
    'ST92260158',
    'ST96260157',
    'ST92260152',
    '未填写',
    'CA92-20210909-001',
    'CA94-2021101401',
  ];
  const desc = input.slice().sort((a, b) => compareDocNo(a, b, -1));
  assert.deepEqual(desc.slice(0, 13), [
    'ST92260158',
    'ST96260157',
    'ST92260152-1',
    'ST92260152',
    'ST96260096',
    'ST922500126',
    'ST96240183',
    'ST922400122CN',
    'ST92238360906',
    'ST9223860920',
    'CA92-220126001',
    'CA94-2021101401',
    'CA92-20210909-001',
  ]);
  assert.deepEqual(new Set(desc.slice(13)), new Set(['', '未填写']));

  const asc = input.slice().sort((a, b) => compareDocNo(a, b, 1));
  assert.deepEqual(asc.slice(0, 13), desc.slice(0, 13).reverse());
  assert.deepEqual(new Set(asc.slice(13)), new Set(['', '未填写']));

  const byField = input.map((orderNo) => ({ orderNo })).sort(byDocNo('orderNo')).map((r) => r.orderNo);
  assert.deepEqual(byField.slice(0, 13), desc.slice(0, 13));
});
