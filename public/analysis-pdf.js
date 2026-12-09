(() => {
  'use strict';

  const number = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 6});
  const currency = new Intl.NumberFormat('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const escape = value => String(value ?? '—').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const money = value => value == null || String(value).trim() === '' || !Number.isFinite(Number(value)) ? '待核对' : currency.format(value);
  const pct = (value, total) => total ? (value / total * 100).toFixed(1) + '%' : '—';

  function table(columns, rows) {
    if (!rows.length) return '<p class="empty">此范围暂无数据</p>';
    return `<table><thead><tr>${columns.map(c => `<th scope="col">${escape(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(row => '<tr>' + row.map(v => `<td>${escape(v)}</td>`).join('') + '</tr>').join('')}</tbody></table>`;
  }

  function chart({label, rows}) {
    if (!rows.length) return '';
    const max = rows.reduce((n, [, value]) => Math.max(n, value || 0), 1);
    const width = value => Math.max(0, value / max * 100);
    return `<div class="chart"><p>${escape(label)}</p>${rows.map(([name, value, formatted]) =>
      `<div class="bar"><span>${escape(name)}</span><div><i style="width:${width(value)}%"></i></div><b>${escape(formatted ?? number.format(value))}</b></div>`).join('')}</div>`;
  }

  function reportDocument({title, filters = [], sections, notes = [], landscape = false}) {
    const generated = new Intl.DateTimeFormat('zh-CN', {dateStyle: 'medium', timeStyle: 'short'}).format(new Date());
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escape(title)}</title><style>
      @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 12mm 13mm 15mm;
        @bottom-left { content: '外贸工作台 · 外贸工作台'; color: #53637b; font-size: 8pt; }
        @bottom-right { content: counter(page) ' / ' counter(pages); color: #53637b; font-size: 8pt; } }
      * { box-sizing: border-box; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      html { color: #192942; font: 10pt/1.5 system-ui, 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif; }
      body { margin: 0; }
      header { border-bottom: 2px solid #203968; padding-bottom: 9px; margin-bottom: 12px; }
      header small, .note, .empty { color: #475a74; }
      h1 { font-size: 23pt; line-height: 1.2; margin: 4px 0 8px; }
      p { margin: 4px 0 6px; overflow-wrap: anywhere; }
      .filters { display: flex; flex-wrap: wrap; gap: 5px 15px; }
      .notes { margin: 0; padding-left: 19px; color: #475a74; }
      h2 { font-size: 13pt; margin: 14px 0 5px; break-after: avoid; }
      section { break-inside: auto; }
      .note { font-size: 9pt; break-after: avoid; }
      table { width: 100%; border-collapse: collapse; font-size: 9pt; }
      thead { display: table-header-group; }
      th { background: #e8eff9; color: #203968; font-weight: 650; }
      th, td { border-bottom: 1px solid #dfe6ef; padding: 4px 6px; text-align: left; vertical-align: top;
        overflow-wrap: anywhere; word-break: break-word; }
      tr { break-inside: avoid; }
      tbody tr:last-child { border-bottom: 1px solid #a5b6ce; }
      .chart { break-inside: avoid; margin: 5px 0 9px; font-size: 9pt; }
      .chart p { color: #475a74; }
      .bar { display: grid; grid-template-columns: minmax(0, 1fr) 2fr minmax(80px, auto); align-items: center; gap: 9px; margin: 2px 0; }
      .bar span { overflow-wrap: anywhere; }
      .bar div { background: #e5edf9; height: 6px; border-radius: 4px; }
      .bar i { display: block; height: 100%; background: #305abe; border-radius: inherit; }
      .bar b { text-align: right; }
    </style></head><body>
    <header><small>外贸工作台 · 外贸工作台　｜　生成于 ${escape(generated)}</small><h1>${escape(title)}</h1>
      <div class="filters">${filters.map(x => `<span>${escape(x)}</span>`).join('')}</div></header>
    ${notes.length ? `<ul class="notes">${notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` : ''}
    ${sections.map(({title, note, columns, rows, bars}) => `<section><h2>${escape(title)}</h2>
      ${note ? `<p class="note">${escape(note)}</p>` : ''}${bars ? chart(bars) : ''}${table(columns, rows)}</section>`).join('')}
    </body></html>`;
  }

  function bind(id, build) {
    const button = document.getElementById(id);
    if (!button) return;
    button.addEventListener('click', () => {
      let frame, cleanupTimer;
      const cleanup = () => { clearTimeout(cleanupTimer); frame?.remove(); button.disabled = false; };
      try {
        const report = build();
        if (!report) return;
        frame = document.createElement('iframe');
        frame.title = '分析报表打印文档';
        frame.setAttribute('aria-hidden', 'true');
        frame.tabIndex = -1;
        Object.assign(frame.style, {position: 'fixed', width: '1px', height: '1px', border: '0', left: '-10000px', top: '0'});
        frame.addEventListener('load', () => {
          if (frame.contentDocument?.title !== report.title) return;
          try {
            const view = frame.contentWindow;
            view.addEventListener('afterprint', cleanup, {once: true});
            view.print();
          } catch (error) {
            cleanup();
            toast('无法打开打印窗口，请重试');
            console.error('分析报表打印失败', error);
          }
        }, {once: true});
        frame.srcdoc = reportDocument(report);
        button.disabled = true;
        cleanupTimer = setTimeout(cleanup, 120000);
        document.body.appendChild(frame);
      } catch (error) {
        cleanup();
        toast('生成报表失败，请重新加载后重试');
        console.error('分析报表生成失败', error);
      }
    });
  }

  window.FTWAnalysisPDF = Object.freeze({bind, money, pct});
})();
