import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

test('quotation conversion persists real orders and safely handles retries and legacy marks', {timeout:45000}, async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'quote-order-')), password=crypto.randomUUID();
  const probe=http.createServer().listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  const root=path.resolve(new URL('..',import.meta.url).pathname), base=`http://127.0.0.1:${port}`;
  let child, log='';
  const stop=async()=>{if(child?.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}};
  const start=async()=>{
    child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,FTW_DATA_DIR:dir,FTW_STORAGE:'json',FTW_ADMIN_PASSWORD:password,PORT:String(port)},stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',x=>log+=x);child.stderr.on('data',x=>log+=x);
    for(let i=0;i<250;i++){if(child.exitCode!==null)throw Error(log);try{if((await fetch(base+'/api/version')).ok)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error(log);
  };
  t.after(async()=>{await stop();await fs.rm(dir,{recursive:true,force:true});});await start();
  const request=(p,method='GET',body,token)=>fetch(base+p,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(5000)});
  const admin=await(await request('/api/login','POST',{username:'admin',password})).json(),tok=admin.token;
  const call=async(p,m,b,status=200,token=tok)=>{const r=await request(p,m,b,token);assert.equal(r.status,status,await r.clone().text());return r.json();};
  const client=await call('/api/clients','POST',{company:'Conversion Test',country:'德国'},201);
  const make=(quoteNo,status='客户确认',extra={})=>call('/api/quotations','POST',{quoteNo,clientId:client.id,clientName:client.company,status,currency:'CNY',paymentTerms:'30% deposit',depositPercent:30,deliveryDays:20,items:[{name:'Machine',description:'Model A',qty:2,unitPrice:6500,unit:'SET',type:'equipment'}],...extra},201);
  const convert=(q,status=201,body={baseVersion:q.version})=>call(`/api/quotations/${q.id}/convert-to-order`,'POST',body,status);

  await t.test('copies the quote into one linked pending order without adding revision rounds',async()=>{
    const draft=await make('ST98260127','客户确认',{orderCategory:'窑炉'});
    assert.equal(draft.orderCategory,'窑炉');
    await call('/api/quotations/'+draft.id,'PUT',{orderCategory:'其他'},400);
    const q=await call('/api/quotations/'+draft.id,'PUT',{orderCategory:'整线工程类',baseVersion:draft.version});
    assert.equal(q.version,draft.version+1);
    assert.equal(q.revisionHistory.at(-1).snapshot.orderCategory,'整线工程类');
    const result=await convert(q);
    assert.equal(result.created,true);assert.equal(result.quotation.status,'已转订单');
    assert.equal(result.quotation.orderId,result.order.id);assert.equal(result.quotation.version,q.version);
    assert.equal(result.order.quoteId,q.id);assert.equal(result.order.orderNo,q.quoteNo);
    assert.equal(result.order.orderCategory,'整线工程类');
    assert.equal(result.order.amount,13000);assert.equal(result.order.currency,'CNY');
    assert.equal(result.order.clientId,client.id);assert.equal(result.order.country,'德国');
    assert.equal(result.order.paymentTerms,q.paymentTerms);assert.equal(result.order.depositPercent,30);
    assert.equal(result.order.status,'待确认');assert.equal(result.order.inquiryId,q.inquiryId);
    assert.deepEqual(result.order.items.map(({productId,...item})=>item),q.items);
    assert((await call('/api/products')).some(p=>p.id===result.order.items[0].productId && p.status==='待完善'));
    assert.match(result.order.deliveryDate,/^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await call('/api/inquiries')).find(i=>i.id===q.inquiryId).status,'谈判中');
    await call('/api/orders/'+result.order.id,'PUT',{orderCategory:'陶瓷辅机类'});
    await stop();await start();
    const retry=await convert(q,200);assert.equal(retry.created,false);assert.equal(retry.order.id,result.order.id);
    assert.equal(retry.order.orderCategory,'陶瓷辅机类');
  });

  await t.test('legacy project category keeps its meaning and uses the corrected name on save',async()=>{
    const quote=await make('LEGACY-CATEGORY','客户确认',{orderCategory:'整件工程类'});
    assert.equal(quote.orderCategory,'整线工程类');
    const file=path.join(dir,'quotations.json');
    const rows=JSON.parse(await fs.readFile(file));
    rows.find(row=>row.id===quote.id).orderCategory='整件工程类';
    await fs.writeFile(file,JSON.stringify(rows));
    const batch=await call('/api/quotations/batch','PATCH',{ids:[quote.id],patch:{orderCategory:'整线工程类'}});
    assert.deepEqual(batch.succeeded,[quote.id]);
    assert.equal((await call('/api/quotations')).find(row=>row.id===quote.id).version,quote.version);
    const result=await convert(quote);
    assert.equal(result.order.orderCategory,'整线工程类');
    const saved=await call('/api/quotations/'+quote.id,'PUT',{orderCategory:'整线工程类'});
    assert.equal(saved.version,quote.version);
    assert.equal(saved.orderCategory,'整线工程类');
  });

  await t.test('concurrent conversion requests create exactly one order',async()=>{
    const q=await make('CONCURRENT','已发送');
    const responses=await Promise.all(Array.from({length:6},()=>request(`/api/quotations/${q.id}/convert-to-order`,'POST',{baseVersion:q.version},tok)));
    assert.equal(responses.filter(r=>r.status===201).length,1);assert.equal(responses.filter(r=>r.status===200).length,5);
    const results=await Promise.all(responses.map(r=>r.json()));assert.equal(new Set(results.map(r=>r.order.id)).size,1);
    assert.equal((await call('/api/orders')).filter(o=>o.quoteId===q.id).length,1);
  });

  await t.test('legacy status without an order can be repaired explicitly',async()=>{
    const q=await make('LEGACY','已发送'),file=path.join(dir,'quotations.json');
    const list=JSON.parse(await fs.readFile(file));list.find(x=>x.id===q.id).status='已转订单';await fs.writeFile(file,JSON.stringify(list));
    const result=await convert(q);assert.equal(result.created,true);assert(result.quotation.orderId);
    assert.equal((await convert(q,200)).order.id,result.order.id);
  });

  await t.test('an order left by the old two-request flow is reused',async()=>{
    const q=await make('OLD-FLOW'),order=await call('/api/orders','POST',{quoteId:q.id,clientId:client.id,clientName:client.company,orderNo:q.quoteNo,amount:13000,status:'待确认'},201);
    const result=await convert(q,200);assert.equal(result.created,false);assert.equal(result.order.id,order.id);
    assert.equal(result.quotation.orderId,order.id);
  });

  await t.test('ordinary create, update and same-number import cannot mark converted',async()=>{
    const q=await make('GUARD');
    await call('/api/quotations/'+q.id,'PUT',{status:'已转订单'},409);
    await call('/api/quotations','POST',{quoteNo:'GUARD',clientId:client.id,clientName:client.company,status:'已转订单'},409);
    await call('/api/quotations','POST',{quoteNo:'FORGED',status:'已转订单'},409);
    assert.equal((await call('/api/quotations')).find(x=>x.id===q.id).status,'客户确认');
  });

  await t.test('stale content, invalid lines and duplicate numbers leave quotes and orders unchanged',async()=>{
    const q=await make('STALE');await call('/api/quotations/'+q.id,'PUT',{notes:'new content'});
    await convert(q,409);assert.equal((await call('/api/orders')).filter(o=>o.quoteId===q.id).length,0);
    const invalid=await make('INVALID','已发送',{items:[{name:'Machine',qty:0,unitPrice:20}]});await convert(invalid,400);
    const conflict=await make('NUMBER-CONFLICT');await call('/api/orders','POST',{orderNo:' number-conflict ',clientName:client.company},201);
    assert.equal((await convert(conflict,409)).code,'ORDER_NUMBER_CONFLICT');
    for(const id of [q.id,invalid.id,conflict.id])assert.notEqual((await call('/api/quotations')).find(x=>x.id===id).status,'已转订单');
  });

  await t.test('manual creation and conversion cannot concurrently claim one number',async()=>{
    const q=await make('SHARED-NUMBER');
    const [manual, transfer]=await Promise.all([
      request('/api/orders','POST',{orderNo:' shared-number ',clientName:client.company},tok),
      request('/api/quotations/'+q.id+'/convert-to-order','POST',{baseVersion:q.version},tok)
    ]);
    assert.deepEqual([manual.status,transfer.status].sort(),[201,409]);
    const rejected=manual.status===409?manual:transfer;
    assert.equal((await rejected.json()).code,'ORDER_NUMBER_CONFLICT');
    const orders=(await call('/api/orders')).filter(o=>String(o.orderNo).trim().toUpperCase()==='SHARED-NUMBER');
    assert.equal(orders.length,1);
  });

  await t.test('a historical duplicate can still be edited but cannot acquire a conversion link',async()=>{
    const q=await make('LEGACY-DUPLICATE');
    const order=await call('/api/orders','POST',{orderNo:q.quoteNo,quoteId:q.id,clientName:client.company},201);
    const file=path.join(dir,'orders.json'),rows=JSON.parse(await fs.readFile(file));
    rows.push({...order,id:'older-duplicate',quoteId:null});
    await fs.writeFile(file,JSON.stringify(rows));
    const updated=await call('/api/orders/'+order.id,'PUT',{orderNo:q.quoteNo,notes:'核对历史记录'});
    assert.equal(updated.notes,'核对历史记录');
    assert.equal((await convert(q,409)).code,'ORDER_NUMBER_CONFLICT');
    assert.equal((await call('/api/quotations')).find(record=>record.id===q.id).orderId,undefined);
  });

  await t.test('batch classification preserves quote revisions and accepts safe retries',async()=>{
    const first=await make('CATEGORY-FIRST','已发送');
    const second=await make('CATEGORY-SECOND','草稿');
    const actor=await call('/api/users','POST',{username:'quote-batch-sales',name:'Batch Sales',password,role:'sales'},201);
    const login=await call('/api/login','POST',{username:actor.username,password});
    const own=await call('/api/quotations','POST',{quoteNo:'CATEGORY-OWN',clientName:'Batch Sales Client'},201,login.token);
    const api='/api/quotations/batch';
    const denied=await call(api,'PATCH',{ids:[own.id,first.id],patch:{orderCategory:'窑炉'}},200,login.token);
    assert.deepEqual(denied.succeeded,[own.id]);
    assert.deepEqual(denied.failed,[{id:first.id,reason:'无修改权限'}]);
    await call(api,'PATCH',{ids:[first.id],patch:{orderCategory:'其他'}},400);
    await call('/api/quotations/'+second.id,'PUT',{notes:'updated concurrently'});
    const body={ids:[first.id,second.id,'missing',first.id],patch:{orderCategory:'陶瓷辅机类'},baseVersions:{[first.id]:first.version,[second.id]:second.version}};
    const batch=await call(api,'PATCH',body);
    assert.deepEqual(batch.succeeded,[first.id]);
    assert.deepEqual(batch.failed.map(f=>f.id),[second.id,'missing']);
    assert.match(batch.failed[0].reason,/刷新/);
    const saved=(await call('/api/quotations')).find(q=>q.id===first.id);
    assert.equal(saved.status,'已发送');
    assert.equal(saved.version,first.version+1);
    assert.equal(saved.revisionHistory.at(-1).snapshot.orderCategory,'陶瓷辅机类');
    assert.deepEqual(saved.items,first.items);
    const retry=await call(api,'PATCH',body);
    assert.deepEqual(retry.succeeded,[first.id]);
    assert.equal((await call('/api/quotations')).find(q=>q.id===first.id).version,saved.version);
    await call(api,'PATCH',{ids:[first.id],patch:{orderCategory:null}});
    assert.equal((await call('/api/quotations')).find(q=>q.id===first.id).orderCategory,null);
  });

  await t.test('order product drafts and explicit links preserve transaction details',async()=>{
    const original=await call('/api/products','POST',{name:'Roller Fixture',model:'RX-10',unit:'PCS',categoryGroup:'辊筒输送机'},201);
    const items=[
      {name:'Roller Fixture',description:'RX-10',unit:'pc',qty:2,unitPrice:12,lineAmount:23},
      {name:'Roller Fixture',description:'RX-20',unit:'PCS',qty:1,unitPrice:80},
      {name:'Modular Belt Conveyor L900',description:'L900',unit:'SET',qty:1,unitPrice:800},
      {name:'Model A',description:'400 x 500',qty:1,unitPrice:20},
      {name:'运费',type:'shipping',qty:1,unitPrice:10}
    ];
    const o=await call('/api/orders','POST',{orderNo:'CATALOG-ORDER',clientName:client.company,amount:999,currency:'USD',items},201);
    assert.equal(o.amount,999);
    assert.equal(o.items[0].productId,original.id);
    assert.equal(o.items[0].lineAmount,23);
    assert.equal(o.items[1].productId,undefined);
    assert.equal(o.items[3].productId,undefined);
    assert.equal(o.items[4].productId,undefined);
    const products=await call('/api/products');
    const draft=products.find(p=>p.id===o.items[2].productId);
    assert.equal(draft.status,'待完善');
    assert.equal(draft.source,'订单明细');
    assert.equal(draft.price,undefined);
    const updated=await call('/api/orders/'+o.id,'PUT',{items:o.items});
    assert.equal(updated.items[2].productId,draft.id);
    assert.equal((await call('/api/products')).filter(p=>p.name===draft.name).length,1);

    await import('../product-catalog.js');
    const {itemKey}=globalThis.FTWOrderProducts;
    const endpoint='/api/orders/'+o.id+'/product-link';
    await call(endpoint,'PATCH',{index:1,expected:itemKey(items[0]),productId:original.id},409);
    await call(endpoint,'PATCH',{index:4,expected:itemKey(items[4]),productId:original.id},400);
    await call(endpoint,'PATCH',{index:1,expected:itemKey(items[1]),product:{name:'Roller Fixture',model:'RX-10',unit:'PCS'}},409);
    const linked=await call(endpoint,'PATCH',{index:1,expected:itemKey(items[1]),productId:original.id});
    assert.equal(linked.product.id,original.id);
    const made=await call(endpoint,'PATCH',{index:3,expected:itemKey(items[3]),product:{name:'订单确认专用罩',categoryGroup:'配件',status:'待完善'}});
    const orders=await call('/api/orders'), current=orders.find(row=>row.id===o.id);
    assert.equal(current.items[3].productId,made.product.id);
    assert.equal(current.items[3].unitPrice,20);
    assert.equal(current.items[3].name,'Model A');
    assert.equal(current.items[4].productId,undefined);
    const indexed=(await call('/api/products/category-index')).find(p=>p.id===made.product.id);
    assert.equal(indexed.categoryGroup,'配件');
  });

  await t.test('AI import confirms edits on the existing order and preserves omitted values', async () => {
    const endpoint='/api/orders/ai-import';
    const product=await call('/api/products','POST',{name:'AI Fixture',model:'F1',unit:'SET',categoryGroup:'配件'},201);
    const original=await call('/api/orders','POST',{
      orderNo:'AI-UPDATE-101',clientId:client.id,clientName:client.company,amount:1200,currency:'CNY',
      status:'已完成',orderCategory:'通用配件',paidPercent:70,productionProgress:100,notes:'原备注',
      items:[{name:'AI Fixture',description:'F1',unit:'SET',qty:1,unitPrice:1200,productId:product.id,type:'spare'}]
    },201);
    const proposed={
      orderNo:'ａｉ-ｕｐｄａｔｅ-101',clientName:'',amount:'600',currency:'USD',status:'待确认',notes:'',
      updateFields:['clientName','notes','items'],
      items:[{name:'AI Fixture',description:'F1',unit:'SET',qty:2,unitPrice:600,lineAmount:null}]
    };
    const start=await call(endpoint,'POST',proposed,409);
    assert.equal(start.code,'AI_ORDER_CONFIRM_UPDATE');
    assert.deepEqual(start.review.changes.map(({key})=>key),['items']);
    assert.equal(start.review.changes[0].next[0].currency,'CNY');
    assert.equal((await call('/api/orders')).find(x=>x.id===original.id).items[0].qty,1);
    await call('/api/orders/'+original.id,'PUT',{notes:'另一个会话补充备注'});
    const confirmation={id:start.review.id,stamp:start.review.stamp};
    const stale=await call(endpoint,'POST',{...proposed,confirmation},409);
    assert.equal(stale.review.stale,true);
    assert.notEqual(stale.review.stamp,confirmation.stamp);
    assert.equal((await call('/api/orders')).find(x=>x.id===original.id).items[0].qty,1);
    const next=await call(endpoint,'POST',{...proposed,confirmation:{id:stale.review.id,stamp:stale.review.stamp}});
    assert.equal(next.id,original.id);
    for(const key of ['orderNo','createdAt','owner','clientId','orderCategory','currency','amount','status','paidPercent','productionProgress']) {
      assert.equal(next[key],original[key]);
    }
    assert.equal(next.notes,'另一个会话补充备注');
    assert.equal(next.items[0].qty,2);
    assert.equal(next.items[0].productId,product.id);
    assert.equal(next.items[0].type,'spare');
    assert.equal((await call('/api/orders')).filter(x=>x.orderNo===original.orderNo).length,1);
    const noCurrency=await call(endpoint,'POST',{...proposed,updateFields:['currency'],items:[]},400);
    assert.match(noCurrency.error,/币种/);
    await call(endpoint,'POST',{...proposed,orderNo:'MISSING-ID',confirmation},409);
    const created=await call(endpoint,'POST',{orderNo:'NEW-AI',status:'待确认',currency:'CNY',updateFields:[]},201);
    assert.equal(created.orderNo,'NEW-AI');
    assert.equal(created.updateFields,undefined);

    await call('/api/users','POST',{username:'ai-order-outsider',password,role:'sales'},201);
    const sales=await call('/api/login','POST',{username:'ai-order-outsider',password});
    const rejected=await call(endpoint,'POST',proposed,409,sales.token);
    assert.equal(rejected.review,undefined);
  });

  await t.test('conversion preserves record visibility and requires authentication',async()=>{
    const q=await make('PRIVATE');
    assert.equal((await request(`/api/quotations/${q.id}/convert-to-order`,'POST',{})).status,401);
    await call('/api/users','POST',{username:'outsider',password,role:'sales'},201);
    const sales=await call('/api/login','POST',{username:'outsider',password});
    await call(`/api/quotations/${q.id}/convert-to-order`,'POST',{},403,sales.token);
    await call('/api/quotations/missing/convert-to-order','POST',{},404);
  });
});

test('conversion MySQL transaction rolls back if saving the quotation fails',async()=>{
  const {commitQuoteOrder}=await import('../db/dal.js');const events=[];
  const conn={beginTransaction:async()=>events.push('begin'),query:async sql=>{events.push(sql.startsWith('INSERT INTO `orders`')?'order':'quote');if(sql.startsWith('INSERT INTO `quotations`'))throw Error('storage failure');},commit:async()=>events.push('commit'),rollback:async()=>events.push('rollback'),release:()=>events.push('release')};
  await assert.rejects(commitQuoteOrder({orders:[{id:'o1'}],quotations:[{id:'q1'}],inquiries:[]},conn),/storage failure/);
  assert.deepEqual(events,['begin','order','quote','rollback','release']);
});

test('conversion JSON transaction rolls back orders as well as quote state on failure',async()=>{
  const {createCatalogStore}=await import('../catalog-store.js');let failed=false;
  const rows={'orders.json':[],'quotations.json':[{id:'q1',status:'客户确认'}],'inquiries.json':[]},journals={};
  const store=createCatalogStore({dataDir:'/test',mode:()=> 'json',dal:{},journalName:'quote-order-write-journal.json',mysqlCommit:'commitQuoteOrder',read:async f=>structuredClone(rows[path.basename(f)]||[]),write:async(f,r)=>{if(path.basename(f)==='quotations.json'&&!failed){failed=true;throw Error('storage failure');}rows[path.basename(f)]=r;},jsonRead:async f=>journals[f]||{},jsonWrite:async(f,r)=>journals[f]=r});
  await assert.rejects(store.commit({orders:[{id:'o1'}],quotations:[{id:'q1',status:'已转订单',orderId:'o1'}],inquiries:[]}),/storage failure/);
  assert.deepEqual(rows,{'orders.json':[],'quotations.json':[{id:'q1',status:'客户确认'}],'inquiries.json':[]});
  assert.equal(Object.values(journals)[0].active,false);
});
