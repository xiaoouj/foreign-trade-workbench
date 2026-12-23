import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {spawn} from 'node:child_process';import {once} from 'node:events';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import crypto from 'node:crypto';
import {LoadEngine} from '../public/packing/layout-engine.js';
import {solve, encode, containerSpec} from '../public/packing/plan-codec.js';
test('packing snapshots persist and follow order, quote or independent access',{timeout:45000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'packing-plan-')),password=crypto.randomUUID();const probe=http.createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));const root=new URL('..',import.meta.url),base=`http://127.0.0.1:${port}`;let child,log='';
 const stop=async()=>{if(child?.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}};
 const start=async()=>{child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,FTW_DATA_DIR:dir,FTW_STORAGE:'json',FTW_ADMIN_PASSWORD:password,PORT:String(port)},stdio:['ignore','pipe','pipe']});child.stdout.on('data',x=>log+=x);child.stderr.on('data',x=>log+=x);for(let i=0;i<250;i++){if(child.exitCode!==null)throw Error(log);try{if((await fetch(base+'/api/version')).ok)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error(log);};
 t.after(async()=>{await stop();await fs.rm(dir,{recursive:true,force:true});});await start();
 const req=(p,method='GET',body,token)=>fetch(base+p,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});
 const call=async(p,method='GET',body,token,status=200)=>{const r=await req(p,method,body,token);assert.equal(r.status,status,method+" "+p);return r.json();};
 const admin=await call('/api/login','POST',{username:'admin',password});
 for(const username of ['alice','bob'])await call('/api/users','POST',{username,password,role:'sales'},admin.token,201);
 const alice=await call('/api/login','POST',{username:'alice',password}),bob=await call('/api/login','POST',{username:'bob',password});
 const order=await call('/api/orders','POST',{orderNo:'TEST-1',clientName:'测试客户'},alice.token,201);
 const settings={
   mode:'normal',manual:false,ratio:0,
   c:containerSpec({l:300,w:200,h:200,maxWeight:1000},'custom'),
   items:[{name:'示例箱',pack:'box',l:100,w:90,h:80,qty:2,kg:5,rot:'fixed',stackable:false,layers:1}]
 };
 const layout=solve(settings);
 const {input,result}=encode({settings,bins:layout.bins.map((_,i)=>LoadEngine.view(layout,i))});
 const body={name:'方案 A',orderId:order.id,input,result};
 assert.equal((await req('/api/packing-plans','POST',body)).status,401);
 assert.equal((await req('/api/packing-plans','POST',body,bob.token)).status,403);
 assert.equal((await req('/api/packing-plans','POST',{...body,result:{}},alice.token)).status,400);
 const rs=await Promise.all([req('/api/packing-plans','POST',body,alice.token),req('/api/packing-plans','POST',{...body,name:'方案 B'},alice.token)]);assert(rs.every(r=>r.status===201));const saved=await Promise.all(rs.map(r=>r.json()));assert.notEqual(saved[0].id,saved[1].id);
 const list=await call('/api/packing-plans?orderId='+order.id,'GET',null,alice.token);assert.equal(list.length,2);assert.equal(list[0].input,undefined);assert.equal(list[0].result,undefined);
 assert.equal((await req('/api/packing-plans?orderId='+order.id,'GET',null,bob.token)).status,403);
 assert.equal((await req('/api/packing-plans/'+saved[0].id,'GET',null,bob.token)).status,403);
 const opened=await call('/api/packing-plans/'+saved[0].id,'GET',null,alice.token);assert.deepEqual(opened.input,input);assert.deepEqual(opened.result,result);
 const pathPlans='/api/packing-plans',sourcePath=pathPlans+'/sources';
 const quote=await call('/api/quotations','POST',{clientName:'测试客户',quoteNo:'QT-PLANS-1',projectName:'示例项目'},alice.token,201);
 const fromQuote={input,result,quoteId:quote.id,name:''};
 const personal={input,result,name:'  名称独立保存  ',owner:bob.id,createdBy:bob.id};
 assert.equal((await req(sourcePath)).status,401);
 const sources=await call(sourcePath,'GET',null,alice.token);
 assert.deepEqual(sources.orders.map(o=>o.id),[order.id]);
 assert.deepEqual(sources.quotes.map(q=>q.id),[quote.id]);
 assert(!('revisionHistory' in sources.quotes[0]));
 assert.deepEqual(await call(sourcePath,'GET',null,bob.token),{orders:[],quotes:[]});
 for(const invalid of [{...personal,name:'   '},{...personal,name:'x'.repeat(121)},{...personal,quoteId:{}},{...body,quoteId:quote.id},{...personal,result:{...result,containers:[null]}}]){
   assert.equal((await req(pathPlans,'POST',invalid,alice.token)).status,400);
 }
 assert.equal((await req(pathPlans,'POST',fromQuote,bob.token)).status,403);
 assert.equal((await req(pathPlans+'?quoteId='+quote.id,'GET',null,bob.token)).status,403);
 const qplan=await call(pathPlans,'POST',fromQuote,alice.token,201),own=await call(pathPlans,'POST',personal,alice.token,201);
 assert.equal(qplan.name,'QT-PLANS-1 装柜方案');
 assert.equal(own.name,'名称独立保存');assert.equal(own.orderId,'');assert.equal(own.quoteId,'');
 const getPlan=(plan,account)=>call(pathPlans+'/'+plan.id,'GET',null,account.token);
 const privatePlan=await getPlan(own,alice);
 assert.equal(privatePlan.createdBy,alice.id);assert.equal(privatePlan.owner,alice.id);
 assert.deepEqual((await getPlan(own,admin)).result,result);
 const ids=async (query,account)=>(await call(pathPlans+query,'GET',null,account.token)).map(p=>p.id);
 assert.deepEqual(await ids('?scope=standalone',alice),[own.id]);
 assert.deepEqual(await ids('?scope=standalone',admin),[own.id]);
 assert.deepEqual(await ids('',bob),[]);
 assert.equal((await ids('',alice)).length,4);
 const quotesOnly=await call(pathPlans+'?quoteId='+quote.id,'GET',null,alice.token);
 assert.equal(quotesOnly.length,1);assert.equal(quotesOnly[0].id,qplan.id);
 assert.equal(quotesOnly[0].input,undefined);assert.equal(quotesOnly[0].result,undefined);
 for(const p of [qplan,own])assert.equal((await req(pathPlans+'/'+p.id,'GET',null,bob.token)).status,403);
 await stop();await start();assert.deepEqual((await call('/api/packing-plans/'+saved[0].id,'GET',null,alice.token)).result,result);
 assert.deepEqual((await getPlan(own,alice)).input,input);
 assert.deepEqual((await getPlan(qplan,alice)).result,result);
 await call('/api/quotations/'+quote.id,'PUT',{owner:bob.id},admin.token);
 assert.deepEqual(await ids('?quoteId='+quote.id,bob),[qplan.id]);
 assert.deepEqual((await getPlan(qplan,bob)).input,input);
 assert.equal((await req(pathPlans+'/'+qplan.id,'GET',null,alice.token)).status,403);
 await call('/api/quotations/'+quote.id,'DELETE',null,admin.token);
 assert.equal((await req(pathPlans+'/'+qplan.id,'GET',null,admin.token)).status,403);
 assert.deepEqual(await ids('?scope=standalone',alice),[own.id]);
 assert.deepEqual(await ids('',bob),[]);
 await call('/api/orders/'+order.id,'PUT',{owner:bob.id},admin.token);
 assert.equal((await req('/api/packing-plans/'+saved[0].id,'GET',null,alice.token)).status,403);assert.equal((await call('/api/packing-plans?orderId='+order.id,'GET',null,bob.token)).length,2);
});
