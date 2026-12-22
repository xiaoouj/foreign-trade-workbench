// Offline browser smoke test. All API responses and records are synthetic.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.FTW_PLAYWRIGHT_MODULE || 'playwright');

const assets = path.resolve(__dirname, '../public');
const user = { id:'u1', role:'admin', name:'测试管理员' };
const primary = 'KH-2022-0001-CN', alias = 'KH-2022-0009-CN', duplicate = 'KH-2023-0002-US';
const clients = [
  { id:'a', company:'Twin', country:'中国', clientCode:primary, codeAliases:[alias], createdAt:Date.parse('2022-01-01T00:00:00+08:00') },
  { id:'b', company:'Twin', country:'美国', clientCode:duplicate, createdAt:Date.UTC(2023,2,1) },
  { id:'c', company:'MissingDate', country:'英国', codeDatePending:true, createdAt:Date.UTC(2026,1,15) },
  { id:'d', company:'MissingCountry', country:'', createdAt:Date.UTC(2025,2,1) },
  { id:'e', company:'MissingBoth', country:'', codeDatePending:true, createdAt:Date.UTC(2026,1,15) }
].map(c=>({owner:user.id, codeAliases:[], codeDatePending:false, ...c}));
const orders = [
  {id:'oa', clientId:'a', clientName:'Twin', orderNo:'ORD-A', orderDate:'2022-01-01'},
  {id:'ob', clientId:'b', clientName:'Twin', orderNo:'ORD-B', orderDate:'2023-03-01'}
].map(o=>({owner:user.id,status:'已完成',currency:'CNY',amount:100,...o}));
const writes=[], errors=[];
const data={
  '/api/me':user, '/api/users':[user], '/api/clients':clients, '/api/orders':orders,
  '/api/order-capabilities':{items:true}, '/api/rates':{base:'USD', rates:{CNY:7,USD:1}},
  '/api/settings':{}, '/api/version':{buildId:'test'}, '/api/announcement':{userId:user.id,read:true}
};

async function intercept(route) {
  const req=route.request(), u=new URL(req.url()), p=u.pathname;
  if (u.hostname!=='crm.test') return route.abort();
  if (p.startsWith('/api/')) {
    if (req.method()==='GET') return route.fulfill({json:data[p]??[]});
    const body=req.postDataJSON();
    writes.push({path:p, body});
    if (p==='/api/clients/c' && body.confirmedCreationDate==='2021-07-04') {
      const c=clients.find(c=>c.id==='c');
      Object.assign(c,{clientCode:'KH-2021-0001-GB', codeDatePending:false, createdAt:Date.parse('2021-07-04T00:00:00+08:00')});
      return route.fulfill({json:c});
    }
    if (p==='/api/orders') return route.fulfill({json:{id:'new',...body}});
    return route.fulfill({json:{ok:true}});
  }
  const file=path.resolve(assets,p==='/'?'index.html':decodeURIComponent(p.slice(1)));
  if (!file.startsWith(assets+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({status:404});
  return route.fulfill({path:file});
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.FTW_CHROME});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:950}, timezoneId:'Asia/Shanghai'});
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*', intercept);
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async code=>{window.copied=code;}}});
    });
    const $=s=>page.locator(s);
    const onlyRows=ids=>page.waitForFunction(ids=>Array.from(document.querySelectorAll('#clp-body tr[data-open]'),r=>r.dataset.open).sort().join(',')===ids,ids);
    const filter=async (value,expected)=>{
      await $('#clp-fmoreBtn').click();
      await $('#clp-fCode').selectOption(value);
      await $('#clp-fpanel [type=submit]').click();
      await onlyRows(expected);
    };
    const close=async()=>{await $('#modalClose').click();await $('#modal.open').waitFor({state:'hidden'});};
    await page.goto('http://crm.test/#/clients');
    await onlyRows('a,b,c,d,e');
    assert.match(await $('tr[data-open=a] [data-col=created]').innerText(),/2022-01-01/);
    assert.match(await $('tr[data-open=c] [data-col=created]').innerText(),/待确认日期/);
    assert.match(await $('tr[data-open=e]').innerText(),/待补国家/);
    await $('[data-code-filter]').click();
    await onlyRows('c,d,e');
    await filter('country','d,e');
    await filter('date','c,e');
    await filter('issued','a,b');
    await filter('','a,b,c,d,e');
    await $('#clientSearch').fill('kh20220009cn');
    await onlyRows('a');
    assert.match(await $('tr[data-open=a]').innerText(),/KH-2022-0009-CN/);
    await $('tr[data-open=a] [data-copy-client-code]').click();
    assert.equal(await page.evaluate(()=>window.copied),primary);
    assert.equal(await $('#clp-drawer').getAttribute('aria-hidden'),'true');
    const exported=await page.evaluate(()=>{
      let result;
      const csv=CRMPrototype.csv;
      CRMPrototype.csv=(_file,head,rows)=>{result={head,rows}};
      try { crmClientExport(); return result; } finally {CRMPrototype.csv=csv;}
    });
    assert.equal(exported.rows.length,1);
    assert.equal(exported.rows[0][exported.head.indexOf('档案编号')],primary);
    assert.equal(exported.rows[0][exported.head.indexOf('合并前编号')],alias);
    await $('#clp-viewSeg [data-v=card]').click();
    assert.equal(await $('.ccard [data-copy-client-code]').getAttribute('data-copy-client-code'),primary);
    await $('.ccard .who b').click();
    await $('#clp-drawer [data-copy-client-code="'+alias+'"]').click();
    assert.equal(await page.evaluate(()=>window.copied),alias);
    await $('#clp-drawer [data-crm-action=编辑客户]').click();
    assert.equal(await $('#modalForm [name=clientCode],#modalForm [name=confirmedCreationDate]').count(),0);
    assert.match(await $('#modalForm .ftw-code-info').innerText(),/KH-2022-0001-CN/);
    await close();
    await $('#clp-drawer [data-crm-action=完整档案]').click();
    await $('#cdProfile [data-copy-client-code]').first().waitFor();
    assert.match(await $('#cdBody').innerText(),/ORD-A/);
    assert.doesNotMatch(await $('#cdBody').innerText(),/ORD-B/);
    await $('#flowSearchOpen').click();
    await $('#globalSearch').fill('kh20220009cn');
    assert.match(await $('.flow-search-results').innerText(),/ORD-A/);
    assert.doesNotMatch(await $('.flow-search-results').innerText(),/ORD-B/);
    await $('#globalSearch').press('Escape');
    await page.evaluate(()=>viewClientDetail('c'));
    await $('#cdVerifyCode').click();
    assert.equal(await $('#confirmClientDate').inputValue(),'');
    await $('#confirmClientDate').fill('2021-07-04');
    await $('#modalFoot [type=submit]').click();
    await $('#cdProfile [data-copy-client-code="KH-2021-0001-GB"]').waitFor();
    const confirmed=writes.find(x=>x.path==='/api/clients/c').body;
    assert.deepEqual(confirmed,{confirmedCreationDate:'2021-07-04'});
    assert.match(await $('#cdProfile').innerText(),/2021-07-04/);
    await $('#modal.open').waitFor({state:'hidden'});
    await page.evaluate(()=>openOrderModal(null,{clientId:'a',clientName:'Twin'}));
    const input=$('#modalForm input[aria-label="选择客户或搜索档案编号"]');
    await input.fill('kh20230002us');
    await $('.ftw-combo-item').filter({hasText:duplicate}).click();
    assert.equal(await $('#modalForm select[name=clientName]').evaluate(s=>s.selectedOptions[0].dataset.clientId),'b');
    await $('#modalForm [name=orderNo]').fill('OFFLINE-1');
    await $('#modalFoot [type=submit]').click();
    await $('#modal.open').waitFor({state:'hidden'});
    const order=writes.find(x=>x.path==='/api/orders').body;
    assert.equal(order.clientId,'b');
    assert.equal(order.clientName,'Twin');
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>switchView('clients'));
    await $('.ccard .ftw-client-code').first().waitFor();
    await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
    await page.evaluate(()=>openClientModal('e'));
    assert.equal(await $('#confirmClientDate').inputValue(),'');
    assert.match(await $('#modalForm .ftw-code-info').innerText(),/待确认日期.*待补国家/);
    await close();
    await page.evaluate(()=>openClientModal());
    assert.match(await $('#modalForm .ftw-code-info').innerText(),/建档年份/);
    assert.equal(await $('#modalForm [name=confirmedCreationDate]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS client code UI, alias lookup, date confirmation, filters, exports and same-name orders');
  } catch(error) {
    if(errors.length) console.error('Page errors:',errors);
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
