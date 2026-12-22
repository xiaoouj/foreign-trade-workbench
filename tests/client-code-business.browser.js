// Run with FTW_PLAYWRIGHT_MODULE=playwright and (optionally) FTW_CHROME set to a browser executable.
// All requests are intercepted. Only static app files and synthetic fixtures are used.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../public/', import.meta.url));
const user = {id:'u1', username:'demo', name:'测试员', role:'admin'};
const today = new Date().toISOString().slice(0,10);
const clients = [
  {id:'a', company:'Example Ltd', clientCode:'KH-2026-0001-CN', owner:user.id},
  {id:'b', company:'Example Ltd', clientCode:'KH-2026-0002-US', codeAliases:['KH-2025-0291-US'], owner:user.id},
];
const target = clients[1];
const alias = 'kh20250291us';
const common = (c, i) => ({id:String(i), clientId:c.id, clientName:c.company, owner:user.id, currency:'USD', createdAt:Date.now()});
const api = {
  me:user, users:[user], clients, version:{buildId:'mock'}, 'ui-prefs':{}, settings:{},
  announcement:{userId:user.id, read:true, announcement:null},
  rates:{base:'USD',rates:{CNY:7,USD:1},updated:Date.now()},
  inquiries:clients.map((c,i)=>({...common(c,i),product:'包装机'+i,status:'新询盘',receivedAt:today})),
  orders:clients.map((c,i)=>({...common(c,i),orderNo:'ORD'+i,status:'待确认',orderDate:today,amount:10})),
  quotations:clients.map((c,i)=>({...common(c,i),quoteNo:'QUO'+i,status:'草稿',items:[{name:'包装机',qty:1,unitPrice:10}]})),
  finance:clients.map((c,i)=>({...common(c,i),type:'应收',amount:10,orderNo:'ORD'+i})),
  shipments:clients.map((c,i)=>({...common(c,i),shipmentNo:'SHP'+i,orderNo:'ORD'+i})),
  tasks:clients.map((c,i)=>({id:'t'+i,owner:user.id,title:'跟进'+i,relatedKind:'client',relatedId:c.id,relatedName:c.company,status:'待办'}))
};

test('client code search, merged aliases and same-name selections stay internal', {skip:!process.env.FTW_PLAYWRIGHT_MODULE}, async t => {
  const {chromium} = require(process.env.FTW_PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({headless:true,executablePath:process.env.FTW_CHROME});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1440,height:960}, locale:'zh-CN'});
  page.setDefaultTimeout(5000);
  const errors=[],writes=[];
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', route=>{
    const req=route.request(), u=new URL(req.url()), p=u.pathname;
    if(u.hostname!=='crm.test')return route.abort();
    if(p.startsWith('/api/')){
      if(req.method()!=='GET'){
        const body=req.postDataJSON();
        writes.push({p,body});
        return route.fulfill({json:{...body,id:body.id||'added'}});
      }
      return route.fulfill({json:api[p.slice(5)] || []});
    }
    const file=path.resolve(root,p==='/'?'index.html':decodeURIComponent(p.slice(1)));
    if(!file.startsWith(root)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
    return route.fulfill({path:file});
  });
  await page.goto('http://crm.test/');
  await page.waitForFunction(()=>window.CRMPrototype?.allClients().length===2);
  assert.equal(await page.evaluate(()=>inqWaRecord({clientId:'b',clientName:'Example Ltd'}).client.id), target.id);
  assert.equal(await page.evaluate(()=>inqWaRecord({clientName:'Example Ltd'}).client), null);
  const visit = view=>page.evaluate(view=>switchView(view),view);
  for (const [view,input,selector] of [
    ['enquiry','#inqSearch','#eqp-view [data-open]'],
    ['quotations','#qsw-q','#qsw-body tr[data-open]'],
    ['orders','#osw-q','#osw-body tr[data-open]'],
    ['shipments','#shipClientSearch','#shipBody tr'],
    ['finance','#finClientSearch','#finBody tr'],
    ['tasks','#tk-q','#tk-board .tk-card']
  ]) {
    await visit(view);
    const rows = page.locator(selector);
    await page.waitForFunction(s=>document.querySelectorAll(s).length===2,selector).catch(async err=>{
      console.log(view, errors, await rows.count(), await page.locator('.view.active').innerText().then(x=>x.slice(0,450)));
      throw err;
    });
    await page.locator(input).fill(alias);
    await page.waitForFunction(s=>document.querySelectorAll(s).length===1,selector);
    assert.match(await rows.first().innerText(),/KH-2026-0002-US/,view);
    await page.locator(input).fill('kh20260001cn');
    await page.waitForFunction(s=>document.querySelector(s)?.textContent.includes('KH-2026-0001-CN'),selector);
    assert.equal(await rows.count(),1,view);
    if (view==='enquiry') {
      await page.evaluate(()=>crmSetInquiryView('list'));
      assert.match(await page.locator('#eqp-view tr[data-open]').innerText(),/KH-2026-0001-CN/);
      await page.evaluate(()=>crmSetInquiryView('board'));
    }
    if (['enquiry','quotations','orders'].includes(view)) {
      await rows.first().click();
      assert.ok(await page.locator('.view.active [data-copy-client-code="KH-2026-0001-CN"]').count(),view+' drawer');
      await page.keyboard.press('Escape');
    }
  }
  const pickByAlias=async selector=>{
    const input=page.locator(selector);
    await input.scrollIntoViewIfNeeded();
    await input.focus();
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    await input.fill(alias);
    const match=page.locator('.ftw-combo-item');
    assert.equal(await match.count(),1,selector+" "+JSON.stringify(errors));
    assert.match(await match.innerText(),/KH-2026-0002-US/);
    await input.press('Enter');
    assert.match(await input.inputValue(),/KH-2026-0002-US/);
  };
  await page.evaluate(()=>{openOrderModal(null,{orderNo:'ORD3'});ftwComboScan()});
  await pickByAlias('#modalForm .ftw-combo:has(+ select[name=clientName]) input');
  assert.equal(await page.locator('#modalForm [name=clientName]').evaluate(s=>s.selectedOptions[0].dataset.clientId),target.id);
  assert.equal(await page.locator('#modalForm [name=inquiryId] option:not([value=""])').count(),1);
  assert.match(await page.locator('#modalForm [name=inquiryId] option:not([value=""])').innerText(),/包装机1/);
  await page.evaluate(()=>closeModal());
  await page.locator('#modal.open').waitFor({state:'hidden'});
  await page.evaluate(()=>{openQuoteModal(null,{quoteNo:'QUO3',items:[{name:'配件',qty:1,unitPrice:10}]});ftwComboScan()});
  await pickByAlias('#modalForm .ftw-combo:has(+ select[name=clientName]) input');
  assert.equal(await page.locator('#modalForm [name=clientName]').inputValue(),target.company);
  await page.evaluate(()=>document.getElementById('modalForm').requestSubmit());
  await page.locator('#modal.open').waitFor({state:'hidden'});
  const quote=writes.find(r=>r.p==='/api/quotations')?.body;
  assert.equal(quote?.clientId,target.id);
  assert.equal(quote.clientName,target.company);
  await page.evaluate(()=>openInqModal({clientName:'',product:'配件'}));
  await page.evaluate(code=>{
    const form=document.getElementById('modalForm');
    form.elements.clientName.value=code;
    form.elements.clientName.dispatchEvent(new Event('change'));
    form.requestSubmit();
  },alias);
  await page.locator('#modal.open').waitFor({state:'hidden'});
  const inquiry=writes.find(r=>r.p==='/api/inquiries')?.body;
  assert.equal(inquiry?.clientId,target.id);
  assert.equal(inquiry.clientName,target.company);
  assert.equal(writes.some(x=>x.p==='/api/clients'||x.p==='/api/clients/a'),false);
  for (const kind of ['shipments','finance']) {
    await page.evaluate(k=>{
      if(k==='shipments')openShipmentModal(null,{shipmentNo:'SHIP3'});
      else openFinanceModal();
      ftwComboScan();
    },kind);
    await pickByAlias('#modalForm .ftw-combo:has(+ select[name=clientName]) input');
    await page.evaluate(()=>document.getElementById('modalForm').requestSubmit());
    await page.locator('#modal.open').waitFor({state:'hidden'});
    const record=writes.find(r=>r.p==='/api/'+kind)?.body;
    assert.equal(record?.clientId,target.id,kind);
    assert.equal(record.clientName,target.company,kind);
  }
  await visit('docs');
  await page.evaluate(()=>{refreshDocClients();ftwComboScan()});
  await pickByAlias('.ftw-combo:has(+ #d_client) input');
  assert.equal(await page.locator('#b_name').inputValue(),target.company);
  assert.equal(await page.locator('#d_client').inputValue(),target.id);
  await page.goto('http://crm.test/salesflow.html');
  await page.waitForFunction(()=>document.getElementById('badgeClients').textContent==='2');
  await page.locator('#globalSearch').fill(alias);
  for (const kind of ['clients','leads','pipeline']) {
    await page.evaluate(k=>renderView(k),kind);
    const text=await page.locator('#content').innerText();
    assert.match(text,/KH-2026-0002-US/,kind);
    assert.doesNotMatch(text,/KH-2026-0001-CN/,kind);
  }
  assert.deepEqual(errors,[]);
});
