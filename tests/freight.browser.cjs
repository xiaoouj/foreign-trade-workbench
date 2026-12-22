const {chromium}=require(process.env.FTW_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),http=require('node:http'),{spawn}=require('node:child_process'),{once}=require('node:events'),assert=require('node:assert/strict'),crypto=require('node:crypto');
(async()=>{
 const root=path.resolve(__dirname,'..'),out=path.resolve(root,'../screenshots');await fs.mkdir(out,{recursive:true});
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'workflow-browser-')),password=crypto.randomUUID();
 const probe=http.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
 const base=`http://127.0.0.1:${port}`;
 const server=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,FTW_DATA_DIR:data,FTW_STORAGE:'json',FTW_ADMIN_PASSWORD:password,PORT:String(port)},stdio:['ignore','pipe','pipe']});
 let log='',browser;server.stdout.on('data',x=>log+=x);server.stderr.on('data',x=>log+=x);
 try{
  let ready=false;for(let i=0;i<250;i++){try{if((await fetch(base+'/api/version')).ok){ready=true;break;}}catch{}if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100));}assert(ready,log);
  browser=await chromium.launch({headless:true,executablePath:process.env.FTW_CHROME});
  const context=await browser.newContext({viewport:{width:1440,height:1050},locale:'zh-CN'}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/rates**',r=>r.fulfill({json:{rates:{CNY:7,USD:1,EUR:.9},base:'USD',updated:Date.now(),source:'测试汇率'}}));
  await page.goto(base+'/#/orders');await page.locator('#loginUser').fill('admin');await page.locator('#loginPwd').fill(password);await page.locator('#loginForm button[type=submit]').click();await page.locator('#view-orders.active').waitFor();
  await page.waitForTimeout(600);if(await page.locator('#updateNotice').isVisible())await page.getByRole('button',{name:'知道了',exact:true}).click();
  page.setDefaultTimeout(4500);
  const post=async(route,body)=>{
    const r=await context.request.post(base+'/api/'+route,{data:body});
    if(!r.ok())throw Error(await r.text());
  };
  const orderNo='DEMO-101';
  await post('orders',{orderNo,clientName:'模拟客户',amount:100,currency:'CNY',paidPercent:100,status:'已发货',orderDate:new Date().toISOString().slice(0,10)});
  await post('shipments',{orderNo,status:'已发货',shipmentNo:'SHIP-101',origin:'宁波',destination:'孟买'});
  await page.reload();
  const click=s=>page.locator(s).click(),fill=(name,v)=>page.locator('#modalForm [name="'+name+'"]').fill(v);
  try{
    const totals=async()=>Promise.all(['deal','paid','balance'].map(async k=>Number((await page.locator('#osw-kpis [data-kpi="'+k+'"] .v').innerText()).replace(/[^0-9.]/g,''))));
    await page.locator('#osw-body [data-freight-order]').waitFor();
    assert.deepEqual(await totals(),[100,100,0]);
    await click('#osw-body [data-freight-order]');
    await fill('agent','示例物流');await fill('mode','海运');await fill('terms','FOB');
    await page.locator('#frLines input[type=number]').fill('200.50');
    await page.locator('#modalForm [name=final]').check();
    await click('#modalFoot .btn-save');
    await page.locator('#osw-body [data-freight-order]').filter({hasText:'待付运费'}).waitFor();
    await click('.nav-item[data-view=finance]');await click('#freightPay');
    await page.locator('#modalForm tbody input').check();await click('#modalFoot .btn-save');
    await fill('ref','模拟付款');await click('#modalFoot .btn-save');
    await page.locator('#modal.open').waitFor({state:'hidden'});
    await click('.nav-item[data-view=orders]');
    await page.locator('#osw-body').filter({hasText:'已完成'}).waitFor();
    assert.deepEqual(await totals(),[100,100,0]);
    await click('.nav-item[data-view=shipments]');await click('#freightHistory');
    await page.locator('#modalForm tbody').filter({hasText:'200.50'}).waitFor();
    if(errors.length) throw Error(errors.join(';'));
    console.log('Freight browser OK');
  }catch(e){console.log(errors,(await page.locator('body').innerText()).slice(-520));throw e}
 }finally{await browser?.close();server.kill();await fs.rm(data,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
