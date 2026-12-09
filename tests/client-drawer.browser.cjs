const {chromium}=require(process.env.FTW_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),http=require('node:http'),{spawn}=require('node:child_process'),{once}=require('node:events'),assert=require('node:assert/strict'),crypto=require('node:crypto');
// 客户详情抽屉增强：当地时间行、快捷操作（发邮件 / 建任务）、联系人列表（多人多号码 + 脱敏）。
// 使用隔离服务器与测试数据，时钟固定（周三工作时间），不影响真实数据。
(async()=>{
 const root=path.resolve(__dirname,'..'),out=path.resolve(root,'../screenshots');await fs.mkdir(out,{recursive:true});
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'crm-client-drawer-')),password=crypto.randomUUID(),probe=http.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));const base='http://127.0.0.1:'+port;
 const server=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,FTW_DATA_DIR:data,FTW_STORAGE:'json',FTW_ADMIN_PASSWORD:password,PORT:String(port)},stdio:['ignore','pipe','pipe']});let log='',browser,page;server.stdout.on('data',v=>log+=v);server.stderr.on('data',v=>log+=v);
 const errors=[];
 try{
  for(let i=0;i<250;i++){try{if((await fetch(base+'/api/version')).ok)break}catch{}if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
  browser=await chromium.launch({headless:true,executablePath:process.env.FTW_CHROME});
  const ctx=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:'reduce'});
  // 2026-12-02 是周三，佛山 10:00 = 迪拜 06:00（非办公）… 用 16:00，迪拜 12:00 办公中
  await ctx.addInitScript(()=>{const R=Date,delta=R.parse('2026-12-02T16:00:00+08:00')-R.now();window.Date=class extends R{constructor(...a){a.length?super(...a):super(R.now()+delta)}static now(){return R.now()+delta}}});
  page=await ctx.newPage();page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.stack)});
  await page.route('**/*',r=>{const u=new URL(r.request().url());if(!['127.0.0.1',''].includes(u.hostname))return r.abort();if(u.pathname==='/api/rates')return r.fulfill({json:{base:'USD',rates:{USD:1,CNY:7},updated:Date.now()}});return r.continue()});
  await page.goto(base+'/#/clients');await page.locator('#loginUser').fill('admin');await page.locator('#loginPwd').fill(password);await page.locator('#loginForm [type=submit]').click();await page.waitForTimeout(1500);
  if(await page.locator('#updateNotice').isVisible())await page.getByRole('button',{name:'知道了',exact:true}).click();
  assert.deepEqual(errors,[],'boot errors');
  // 测试数据：阿联酋客户（迪拜时区，办公中）+ 无国家客户 + 联系人两名
  const seed=await page.evaluate(async()=>{
   const post=async(u,b)=>{const r=await api(u,{method:'POST',body:JSON.stringify(b)});if(!r.ok)throw Error(u+': '+await r.text());return r.json()};
   const c1=await post('/api/clients',{company:'Gulf Packing LLC',country:'United Arab Emirates',contactName:'Omar Hassan',contactEmail:'omar@gulf.example',contactPhone:'+12025550123',source:'测试',nextFollowUp:'2026-12-09'});
   const c2=await post('/api/clients',{company:'NoCountry Co',contactName:'NoBody'});
   const fromQuote=await post('/api/clients/from-quotation',{company:'Quote Company',country:'Republic of Korea'});
   await post('/api/clients/import',{records:[{company:'Bulk Customer',country:'Viet Nam'}]});
   const k1=await post('/api/contacts',{clientId:c1.id,name:'Omar Hassan',role:'老板',phone:'+12025550123',email:'omar@gulf.example',isPrimary:true});
   const k2=await post('/api/contacts',{clientId:c1.id,name:'Fatima Noor',role:'采购',title:'Purchasing Manager',phone:'+971559990001',email:'fatima@gulf.example'});
   if(window.fetchContacts)await fetchContacts();
   await loadAll();
   return {c1:c1.id,c2:c2.id,k1:k1.id,k2:k2.id,country:c1.country,quoteCountry:fromQuote.client.country};
  });
  assert.equal(seed.country,'阿联酋');
  assert.equal(seed.quoteCountry,'韩国');
  const file=path.join(data,'clients.json');
  const stored=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(stored.find(c=>c.id===seed.c1).country,'阿联酋');
  assert.equal(stored.find(c=>c.company==='Bulk Customer').country,'越南');
  const legacy={...stored.find(c=>c.id===seed.c2),id:'legacy-client',company:'Legacy Customer',country:'ALGERIA'};
  await fs.writeFile(file,JSON.stringify([...stored,legacy]));
  await page.evaluate(()=>loadAll());
  await page.waitForFunction(()=>dashSources.get('core')==='ready');
  await page.evaluate(()=>switchView('clients'));
  await page.waitForSelector('[data-open]');
  const openDrawer=async id=>{await page.evaluate(id=>window.crmClientOpen(id),id);await page.waitForSelector('#clp-drawer.open .dr-b',{timeout:5000})};

  await openDrawer(legacy.id);
  const legacyClock=page.locator('#clp-drawer [data-client-tz]');
  assert.match(await page.locator('#clp-drawer .dr-h .sub').innerText(),/阿尔及利亚/);
  assert.equal(await legacyClock.getAttribute('data-tz'),'Africa/Algiers');
  await page.locator('#clp-drX').click();

  // Bilingual country lookup, selection by leaving the field, and persisted edit.
  await page.evaluate(id=>openClientModal(id),legacy.id);
  const countryInput=page.locator('#modalForm input[aria-label="国家"]');
  await countryInput.waitFor();
  assert.equal(await countryInput.inputValue(),'阿尔及利亚');
  await countryInput.fill('Bangladesh');
  assert.equal(await page.locator('.ftw-combo-list .ftw-combo-item').first().innerText(),'孟加拉国');
  await page.locator('#modalForm [name=company]').focus();
  assert.equal(await countryInput.inputValue(),'孟加拉国');
  const saved=page.waitForResponse(r=>r.url().endsWith('/api/clients/'+legacy.id)&&r.request().method()==='PUT');
  await page.locator('#modalFoot [type=submit]').click();
  assert.equal((await (await saved).json()).country,'孟加拉国');
  await page.locator('#modal.open').waitFor({state:'hidden'});
  await page.waitForFunction(()=>window.CRMPrototype.allClients().find(c=>c.id==='legacy-client')?.country==='孟加拉国');
  await openDrawer(legacy.id);
  assert.equal(await legacyClock.getAttribute('data-tz'),'Asia/Dhaka');
  await page.locator('#clp-drX').click();

  // —— 客户当地时间 ——
  await openDrawer(seed.c1);
  const tzRow=page.locator('#clp-drawer [data-client-tz]');
  assert.equal(await tzRow.count(),1,'时区行出现在抽屉头部');
  assert.match(await tzRow.innerText(),/客户当地 12:0\d · 周三 · 办公中/);
  assert.match(await tzRow.innerText(),/UTC\+04:00/);
  assert.equal(await tzRow.getAttribute('data-working'),'yes');
  await page.screenshot({path:out+'/client-drawer-desktop.png',animations:'disabled'});
  await page.locator('#clp-drX').click();
  // 无国家客户不显示时区行
  await openDrawer(seed.c2);
  assert.equal(await page.locator('#clp-drawer [data-client-tz]').count(),0,'无国家不显示时区行');
  await page.locator('#clp-drX').click();

  // —— 快捷操作：发邮件 / 建任务 ——
  await openDrawer(seed.c1);
  const mailBtn=page.locator('#clp-drawer [data-crm-action="发邮件"]');
  assert.equal(await mailBtn.count(),1);assert.equal(await mailBtn.isDisabled(),false);
  const taskBtn=page.locator('#clp-drawer [data-crm-action="建任务"]');
  assert.equal(await taskBtn.count(),1);
  await taskBtn.click();
  await page.waitForSelector('#modal.open');
  assert.match(await page.locator('#modal').innerText(),/新建任务/);
  assert.equal(await page.locator('#modalForm [name=title]').inputValue(),'跟进客户：Gulf Packing LLC');
  assert.equal(await page.locator('#modalForm [name=type]').inputValue(),'跟进');
  assert.equal(await page.locator('#modalForm [name=related]').inputValue(),'client:'+seed.c1);
  await page.evaluate(()=>closeModal());
  // 无邮箱客户：发邮件按钮禁用
  await openDrawer(seed.c2);
  assert.equal(await page.locator('#clp-drawer [data-crm-action="发邮件"]').isDisabled(),true,'无邮箱时禁用发邮件');
  await page.locator('#clp-drX').click();

  // —— 联系人列表（多人多号码 + 脱敏） ——
  await openDrawer(seed.c1);
  const rows=page.locator('#clp-drContacts .contact-row');
  assert.equal(await rows.count(),2,'两位联系人都显示');
  const first=rows.first();
  assert.match(await first.innerText(),/Omar Hassan/);
  assert.match(await first.innerText(),/主联系人/,'主联系人标记');
  assert.match(await rows.nth(1).innerText(),/Fatima Noor/);
  assert.match(await rows.nth(1).innerText(),/采购 · Purchasing Manager/);
  // 脱敏：默认显示 +97****4567，不泄露全号
  const meta=await rows.first().innerText();
  assert.ok(!meta.includes('+12025550123'),'默认不显示完整号码');
  assert.match(meta,/\+97\*+4567/);
  // 点「显示」后出现完整号码，再点「隐藏」恢复
  await rows.first().locator('[data-cph]').click();
  assert.ok((await rows.first().innerText()).includes('+12025550123'),'显示完整号码');
  await rows.first().locator('[data-cph]').click();
  assert.ok(!(await rows.first().innerText()).includes('+12025550123'),'再次隐藏');
  // 邮箱是可点的 mailto
  const mailLink=rows.first().locator('a.clp-cem');
  assert.equal(await mailLink.getAttribute('href'),'mailto:omar@gulf.example');
  await page.screenshot({path:out+'/client-drawer-contacts.png',animations:'disabled'});

  // —— 抽屉内添加联系人（走联系人模块弹窗） ——
  await page.locator('#clp-drawer [data-cadd]').click();
  await page.waitForSelector('#modal.open');
  assert.match(await page.locator('#modal').innerText(),/新增联系人/);
  await page.locator('#modalForm [name=name]').fill('Khalid');
  await page.locator('#modalForm [name=phone]').fill('+971527770002');
  await page.locator('#modalFoot [type=submit]').click();
  await page.waitForTimeout(900);
  await page.evaluate(()=>{if(document.querySelector('#modal.open'))closeModal()});
  // 数据已保存（服务端两条变三条）
  const count=await page.evaluate(async cid=>{const rows=await(await api('/api/contacts?clientId='+encodeURIComponent(cid))).json();return rows.length},seed.c1);
  assert.equal(count,3,'联系人在服务端落库');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#clp-drContacts .contact-row').count(),3,'抽屉内联系人列表自动刷新');
  await page.locator('#clp-drX').click();
  await openDrawer(seed.c1);
  assert.equal(await page.locator('#clp-drContacts .contact-row').count(),3,'重开抽屉后看到新联系人');

  // 编辑入口打开编辑弹窗
  await page.locator('#clp-drContacts [data-cedit]').first().click();
  await page.waitForSelector('#modal.open');
  assert.match(await page.locator('#modal').innerText(),/编辑联系人/);
  assert.equal(await page.locator('#modalForm [name=name]').inputValue(),'Omar Hassan');
  await page.evaluate(()=>closeModal());

  // 窄屏无横向溢出
  for(const width of [390,320]){await page.setViewportSize({width,height:900});await page.waitForTimeout(120);
   const wide=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1?[]:'overflow');
   assert.deepEqual(wide,[],'no page-level horizontal scroll at '+width);}
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:out+'/client-drawer-mobile.png',animations:'disabled'});

  assert.deepEqual(errors,[],'page errors');
  console.log(JSON.stringify({passed:true,errors}));
 }finally{if(browser)await browser.close();server.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
