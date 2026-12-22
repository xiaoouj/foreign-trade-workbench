import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const context = vm.createContext({ window: {} });
const escStart = source.indexOf('function esc(');
const escEnd = source.indexOf('\n', escStart) + 1;
const mdStart = source.indexOf('function renderAiMarkdown(');
const mdEnd = source.indexOf('window.renderAiMarkdown = renderAiMarkdown;');
vm.runInContext(source.slice(escStart, escEnd) + '\n' + source.slice(mdStart, mdEnd), context);
const { renderAiMarkdown } = context;

test('renderAiMarkdown renders bold, headings, lists, inline code, tables and code blocks cleanly', () => {
  const sample = [
    '### 2026 年成交概况',
    '',
    '最新订单号是 **ST92260158**，建议下一个流水号为 `0159`。',
    '',
    '- 成交客户：**12 家**',
    '- 复购客户：4 家',
    '',
    '| 国家 | 订单数 | 成交额 |',
    '|---|---:|---:|',
    '| 美国 | 5 | ¥120,000 |',
    '| 德国 | 3 | ¥80,000 |',
  ].join('\n');
  const html = renderAiMarkdown(sample);
  assert(html.includes('<div class="ai-md-h ai-md-h3">2026 年成交概况</div>'));
  assert(html.includes('<strong>ST92260158</strong>'));
  assert(html.includes('<code class="ai-md-code">0159</code>'));
  assert(!html.includes('**'));
  assert(html.includes('<ul class="ai-md-list"><li>成交客户：<strong>12 家</strong></li>'));
  assert(html.includes('<table class="ai-md-tbl"><thead><tr><th>国家</th><th>订单数</th><th>成交额</th></tr></thead>'));
  assert(html.includes('<td>美国</td><td>5</td><td>¥120,000</td>'));
});

test('renderAiMarkdown escapes HTML and blocks javascript: URLs against XSS', () => {
  const dirty = '测试 <script>alert(1)</script> 和 <img src=x onerror=alert(1)> 以及 [点我](javascript:alert(1)) 和 [官网](https://example.com)';
  const html = renderAiMarkdown(dirty);
  assert(!html.includes('<script>'));
  assert(!html.includes('<img '));
  assert(!html.includes('href="javascript:'));
  assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert(html.includes('href="https://example.com"'));
});
