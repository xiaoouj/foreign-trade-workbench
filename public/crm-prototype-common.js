// Shared live-data adapters for the supplied clients/enquiry prototypes.
(function(){
 'use strict';
 const ICONS={"home":"<path d=\"M3 10.5 12 3l9 7.5\"/><path d=\"M5 9.5V21h14V9.5\"/><path d=\"M10 21v-6h4v6\"/>","users":"<circle cx=\"9\" cy=\"8\" r=\"3.5\"/><path d=\"M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5\"/><path d=\"M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.5 5.2\"/>","inbox":"<path d=\"M3 13h5l1.5 3h5L16 13h5\"/><path d=\"M5.5 5h13L21 13v6H3v-6z\"/>","file":"<path d=\"M14 3H6v18h12V7z\"/><path d=\"M14 3v4h4M9 12h6M9 16h6\"/>","box":"<path d=\"M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z\"/><path d=\"M3 7.5 12 12l9-4.5M12 12v9\"/>","cube":"<rect x=\"3\" y=\"6\" width=\"18\" height=\"12\" rx=\"1\"/><path d=\"M8 6v12M13 6v12M3 12h18\"/>","doc":"<path d=\"M7 3h7l5 5v13H7z\"/><path d=\"M14 3v5h5M10 13h6M10 17h4\"/>","cal":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/>","pkg":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"5\" rx=\"1\"/><path d=\"M5 9v11h14V9M10 13h4\"/>","factory":"<path d=\"M3 21V10l6 4v-4l6 4V5h6v16z\"/><path d=\"M7 17h2M12 17h2M17 17h2\"/>","book":"<path d=\"M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z\"/>","ship":"<path d=\"M3 17l2 4h14l2-4H3z\"/><path d=\"M5 17V11h14v6M8 11V7h8v4M12 3v4\"/>","chart":"<path d=\"M4 20V4M4 20h16\"/><path d=\"M8 16v-4M12 16V8M16 16v-6\"/>","target":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><circle cx=\"12\" cy=\"12\" r=\"1.5\"/>","coin":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M9 9.5c0-1.2 1.3-2 3-2s3 .8 3 2-1.3 1.8-3 2.2-3 1-3 2.3 1.3 2 3 2 3-.8 3-2M12 6v1.5M12 16.5V18\"/>","export":"<path d=\"M12 3v12M7 8l5-5 5 5\"/><path d=\"M5 14v6h14v-6\"/>","download":"<path d=\"M12 4v11M7 10l5 5 5-5\"/><path d=\"M5 19h14\"/>","log":"<path d=\"M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01\"/>","gear":"<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1\"/>","calc":"<rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"2\"/><path d=\"M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01\"/>","search":"<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/>","plus":"<path d=\"M12 5v14M5 12h14\"/>","bell":"<path d=\"M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8\"/><path d=\"M10.3 21a1.9 1.9 0 0 0 3.4 0\"/>","menu":"<path d=\"M4 6h16M4 12h16M4 18h16\"/>","chev":"<path d=\"m6 9 6 6 6-6\"/>","x":"<path d=\"M6 6l12 12M18 6 6 18\"/>","alert":"<path d=\"M12 3 2 20h20z\"/><path d=\"M12 10v4M12 17h.01\"/>","filter":"<path d=\"M3 5h18l-7 8v6l-4 2v-8z\"/>","spark":"<path d=\"M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z\"/>","arrow":"<path d=\"M5 12h14M13 6l6 6-6 6\"/>","sort":"<path d=\"M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4\"/>","clock":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>","refresh":"<path d=\"M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6\"/>","info":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v6M12 7.5h.01\"/>","check":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m8 12.5 2.5 2.5L16 9.5\"/>","star":"<path d=\"m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z\"/>","phone":"<path d=\"M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2\"/>","mail":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"m3 7 9 6 9-6\"/>","chat":"<path d=\"M4 5h16v11H9l-5 4z\"/><path d=\"M8 10h8M8 13h5\"/>","pen":"<path d=\"M4 20h4L19 9l-4-4L4 16z\"/><path d=\"m13.5 6.5 4 4\"/>","more":"<circle cx=\"5\" cy=\"12\" r=\"1.3\"/><circle cx=\"12\" cy=\"12\" r=\"1.3\"/><circle cx=\"19\" cy=\"12\" r=\"1.3\"/>","board":"<rect x=\"3\" y=\"4\" width=\"5\" height=\"16\" rx=\"1\"/><rect x=\"10\" y=\"4\" width=\"5\" height=\"10\" rx=\"1\"/><rect x=\"17\" y=\"4\" width=\"4\" height=\"13\" rx=\"1\"/>","rows":"<path d=\"M3 6h18M3 12h18M3 18h18\"/>","grid":"<rect x=\"3\" y=\"3\" width=\"8\" height=\"8\" rx=\"1\"/><rect x=\"13\" y=\"3\" width=\"8\" height=\"8\" rx=\"1\"/><rect x=\"3\" y=\"13\" width=\"8\" height=\"8\" rx=\"1\"/><rect x=\"13\" y=\"13\" width=\"8\" height=\"8\" rx=\"1\"/>","link":"<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1\"/><path d=\"M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>","globe":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18\"/>"};
 const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const ic=(id,style='')=>'<svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"'+(style?' style="'+h(style)+'"':'')+'>'+ (ICONS[id]||'')+'</svg>';
 const sprite=document.createElementNS('http://www.w3.org/2000/svg','svg');sprite.setAttribute('width','0');sprite.setAttribute('height','0');sprite.setAttribute('aria-hidden','true');sprite.style.position='absolute';sprite.innerHTML='<defs>'+Object.entries(ICONS).map(([key,paths])=>'<symbol id="crmi-'+key+'" viewBox="0 0 24 24">'+paths+'</symbol>').join('')+'</defs>';document.body.append(sprite);
 const shanghaiDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
 const today=()=>shanghaiDate.format(new Date());
 function day(value){if(value==null||value==='')return '';if(/^\d{4}-\d{2}-\d{2}$/.test(String(value))){const d=new Date(value+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===value?value:'';}const d=new Date(typeof value==='string'&&/^\d{10,13}$/.test(value)?Number(value):value);return Number.isFinite(+d)?shanghaiDate.format(d):'';}
 const dd=(a,b)=>{const from=day(a),to=day(b);return from&&to?Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/864e5):0};
 const addDays=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
 const key=s=>String(s||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
 function clientSourceLookup(records) {
  const byId = new Map(), byName = new Map();
  for (const client of records) {
   const name = key(client.company), source = String(client.source || '').trim();
   if (client.id) byId.set(String(client.id), source);
   if (name) byName.set(name, byName.has(name) ? '' : source);
  }
  return record => (record.clientId ? byId.get(String(record.clientId)) : byName.get(key(record.clientName))) || '';
 }
 function matches(client,record){if(record.clientId&&client.id)return String(record.clientId)===String(client.id);return !!key(record.clientName)&&key(record.clientName)===key(client.company)&&!allClients().some(other=>other.id!==client.id&&key(other.company)===key(client.company));}
 const allInquiries=()=>window.__ftwNoticeUser?.id===currentUser?.id&&typeof getAllInquiries==='function'?getAllInquiries():[];
 const allComms=()=>window.__crmCommDataOwner===currentUser?.id&&window.__ftwNoticeUser?.id===currentUser?.id?(window.getAllComms?.()||[]):[];
 const allOrders=()=>window.__crmCoreDataOwner===currentUser?.id&&window.__ftwNoticeUser?.id===currentUser?.id&&typeof orders!=='undefined'?orders:[];
 const allClients=()=>window.__crmCoreDataOwner===currentUser?.id&&window.__ftwNoticeUser?.id===currentUser?.id&&typeof clients!=='undefined'?clients:[];
 const allUsersSafe=()=>typeof allUsers!=='undefined'?allUsers:[];
 const ownerLabel=r=>allUsersSafe().find(u=>u.id===r.owner)?.name||r.ownerName||'未分配';
 const logs=value=>Array.isArray(value)?value.filter(x=>x&&typeof x==='object'):[];
 function number(value){return value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;}
 function cny(amount,currency='USD'){const n=number(amount);if(n==null)return null;if(n===0)return 0;if(currency==='CNY')return n;if(typeof toCNY==='function'){const v=toCNY(n,currency);return v!=null&&Number.isFinite(v)?v:null;}return null;}
 const fmtW=n=>n>=1e8?(n/1e8).toFixed(1)+'亿':n>=1e4?(n/1e4).toFixed(1)+'万':Math.round(n||0).toLocaleString('zh-CN');
 const pct=(a,b,d=1)=>b?(a/b*100).toFixed(d)+'%':'0%';
 function lastContact(client){const dates=[day(client.lastFollowAt),...logs(client.followLog).map(x=>day(x.at))];for(const q of allInquiries().filter(q=>matches(client,q)))dates.push(day(q.lastFollowAt),day(q.receivedAt),...logs(q.followLog).map(x=>day(x.at)));for(const c of allComms().filter(c=>matches(client,c)))dates.push(day(c.date||c.createdAt));return dates.filter(Boolean).sort().at(-1)||'';}
 function firstValue(r,names){for(const name of names){const v=r[name];if(v!=null&&String(v).trim())return String(v);}return '';}
 function clientOrderMetrics(orders, asOf) {
  const salesByYear = {};
  const active = orders.filter(order => !FTWOrderWorkflow.isCancelled(order));
  const deals = active.filter(FTWOrderWorkflow.isDeal);
  const recordedDate = order => day(order.orderDate);
  const statsDate = order => recordedDate(order) || day(order.createdAt);
  const dates = deals.map(statsDate).filter(Boolean).sort();
  for (const order of deals) {
   const date = statsDate(order);
   if (!date) continue;
   const year = date.slice(0,4), sales = salesByYear[year] ||= {total:0,missing:0,count:0};
   const amount = orderCny(order);
   sales.count++;
   if (amount == null) sales.missing++;
   else sales.total += amount;
  }
  const orderDates = active.map(recordedDate).filter(date => date && date <= asOf).sort();
  const firstOrder = orderDates[0] || '';
  const hasUndatedOrder = active.some(order => !recordedDate(order));
  const datedDeals = deals.map(order => ({order,date:recordedDate(order)}))
   .filter(row=>row.date && row.date <= asOf).sort((a,b)=>a.date.localeCompare(b.date));
  const firstDeal = datedDeals[0]?.date || '';
  let repeat = {state:'未成交',first:'',end:'',date:''};
  if (deals.some(order => !recordedDate(order))) {
   repeat = {...repeat,state:'日期待核对'};
  } else if (firstDeal) {
   // Add six calendar months while clamping month-end dates (e.g. Aug 31 → Feb 28).
   const start = new Date(firstDeal+'T00:00:00Z');
   const end = new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+6,1));
   const lastDay = new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate();
   end.setUTCDate(Math.min(start.getUTCDate(),lastDay));
   const cutoff = end.toISOString().slice(0,10);
   const seen = new Set();
   let second = '';
   for (const {order,date} of datedDeals) {
    const number = key(order.orderNo).replace(/\s+/g,'');
    if (number && seen.has(number)) continue;
    if (number) seen.add(number);
    if (date > firstDeal && date <= cutoff) { second=date; break; }
   }
   repeat = {state:second?'是':asOf<cutoff?'观察中':'否',first:firstDeal,end:cutoff,date:second};
  }
  return {
   salesByYear, firstOrder, hasUndatedOrder, repeat,
   annualOrderCount:active.filter(order=>statsDate(order).slice(0,4)===asOf.slice(0,4)).length,
   first:dates[0]||'', lastord:dates.at(-1)||'', hasOrder:deals.length>0
  };
 }
 function clientDTO(c){
  const asOf=today();
  const iq=allInquiries().filter(q=>matches(c,q)),active=iq.filter(q=>['新询盘','已报价','等回复','谈判中'].includes(q.status||'新询盘'));
  const company = key(c.company);
  const unambiguous = !!company && !allClients().some(other=>other.id!==c.id && key(other.company)===company);
  const clientOrders=allOrders().filter(order=>(order.clientId || unambiguous) && matches(c,order));
  const metrics=clientOrderMetrics(clientOrders,asOf);
  const annual=metrics.salesByYear[asOf.slice(0,4)];
  const recent=lastContact(c),created=c.codeDatePending?'':day(c.createdAt),phase=typeof phaseOf==='function'?phaseOf(c):(c.phase||'未补充'),grade=c.grade||c.level||(typeof gradeOf==='function'?gradeOf(c.stage):c.stage)||'';
  return {i:c.id,raw:c,n:c.company||'未命名客户',k:c.country||'',ct:c.contactName||'',st:c.stage||'',ph:phase,src:c.source||'',o:ownerLabel(c),oid:c.owner||'__unassigned__',cr:created,lvl:grade==='-'?'':grade,avn:annual?.total||0,annualMissing:annual?.missing||0,...metrics,star:!!c.star,act:active.length,iqs:active.map(inquiryDTO),lf:recent,nf:day(c.nextFollowUp),late:!!day(c.nextFollowUp)&&day(c.nextFollowUp)<=asOf,newc:!!created&&dd(created,asOf)>=0&&dd(created,asOf)<=30,stale:!!(recent||created)&&dd(recent||created,asOf)>30,ph2:c.contactPhone||'',em:c.contactEmail||'',biz:firstValue(c,['mainBusiness','business','businessDescription','主营业务']),typ:firstValue(c,['customerType','type','客户类型']),buy:firstValue(c,['purchaseProducts','productInterest','采购产品']),reg:firstValue(c,['region','area','地区']),freq:firstValue(c,['followFrequency','followInterval','跟进频率'])};
 }
 function inquiryDTO(q){const links=typeof inquiryLinkedRows==='function'?inquiryLinkedRows(q):{quotes:[],orders:[]};return {i:q.id,id:q.id,raw:q,c:typeof displayClientName==='function'?displayClientName(q):(q.clientName||q.contactName||'未命名客户'),k:q.country||'',src:q.source||'',d:day(q.receivedAt||q.createdAt),p:q.product||'',m:q.model||'',s:q.status||'新询盘',a:number(q.expectedAmount),hasAmount:number(q.expectedAmount)!=null,invalidAmount:q.expectedAmount!=null&&String(q.expectedAmount).trim()!==''&&number(q.expectedAmount)==null,cur:q.currency||'USD',o:ownerLabel(q),oid:q.owner||'__unassigned__',nf:day(q.nextFollowAt),lf:day(q.lastFollowAt),why:q.lastStageReason||'',nq:links.quotes.length,no:links.orders.length,links,cid:q.clientId||'',won:day(q.wonAt),sample:q.sampleStatus||q.sample||'',age:dd(q.receivedAt||q.createdAt,today())};}
 function csv(filename,headers,rows){const quote=v=>'"'+String(v??'').replace(/^[\s\u0000-\u001f]*[=+@-]/,m=>"'"+m).replace(/"/g,'""')+'"';const blob=new Blob(['\ufeff'+[headers,...rows].map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function request(url,body,method='POST'){const r=await api(url,{method,body:JSON.stringify(body)}),data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||'保存失败（'+r.status+'）');return data;}
 function place(panel,anchor){if(!panel||!anchor)return;const r=anchor.getBoundingClientRect(),w=panel.offsetWidth,z=panel.offsetHeight;panel.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';panel.style.top=(r.bottom+6+z<=innerHeight?r.bottom+6:Math.max(8,r.top-z-6))+'px';}
 function options(values,current){return values.map(([value,label])=>'<option value="'+h(value)+'"'+(value===current?' selected':'')+'>'+h(label)+'</option>').join('');}
 function modalBusy(form,busy){form.querySelectorAll('input,textarea,select').forEach(el=>el.disabled=busy);document.querySelectorAll('#modalFoot button,#modalClose').forEach(el=>el.disabled=busy);}
 function batch(kind,action,selection,done){
  let pending=[...new Set(selection)];if(!pending.length)return toast('请先选择记录');const actor=currentUser?.id,isClient=kind==='clients';
  const title={owner:'分配负责人',grade:'修改客户级别',stage:'修改询盘阶段',task:'建立跟进任务',delete:'删除所选记录'}[action];
  const users=window.assignableUsers?.()||allUsersSafe();let fields='';
  if(action==='owner')fields='<div class="field"><label>负责人</label><select name="owner" data-no-combo required>'+options(users.map(u=>[u.id,u.name||u.username]),'')+'</select></div>';
  if(action==='grade')fields='<div class="field"><label>客户级别</label><select name="grade" data-no-combo>'+options(['VIP','S','A','B+','B','C+','C','D'].map(x=>[x,x]),'')+'</select></div>';
  if(action==='stage')fields='<div class="field"><label>新阶段</label><select name="stage" data-no-combo>'+options(INQ_STATUSES.map(x=>[x,x]),'')+'</select></div><div class="field full"><label>变更原因 *</label><textarea name="reason" required maxlength="8000"></textarea></div>';
  if(action==='task')fields='<div class="field"><label>跟进日期</label><input name="date" type="date" value="'+today()+'" required></div><div class="field full"><label>任务备注</label><textarea name="notes" maxlength="8000"></textarea></div>';
  openModal(title,'<p>已选择 <b>'+pending.length+'</b> '+(isClient?'个客户':'条询盘')+'。'+(action==='delete'?'删除后无法恢复，请确认所选记录。':'')+'</p>'+fields+'<div id="crmBatchResult" class="field full" role="status"></div>');
  if(action==='delete')document.querySelector('#modalFoot [type=submit]').textContent='确认删除 '+pending.length+' 条';
  const form=document.getElementById('modalForm');let saving=false;
  form.onsubmit=async e=>{
   e.preventDefault();if(saving||currentUser?.id!==actor)return;const fd=Object.fromEntries(new FormData(form));if(action==='stage'&&!String(fd.reason||'').trim())return toast('请填写阶段变更原因');if(action==='owner'&&!fd.owner)return toast('请选择负责人');
   saving=true;modalBusy(form,true);const successes=[],failures=[];
   try{for(const id of pending){if(currentUser?.id!==actor)break;try{
    const record=(isClient?allClients():allInquiries()).find(r=>r.id===id);if(!record)throw Error('记录已不存在');
    let payload={};if(action==='owner'){const u=users.find(u=>u.id===fd.owner);if(!u)throw Error('负责人不存在');payload={owner:u.id,ownerName:u.name||u.username};}if(action==='grade')payload={stage:fd.grade};if(action==='stage')payload={status:fd.stage,lastStageReason:String(fd.reason).trim()};
    if(action==='task')await request('/api/tasks',{title:'跟进客户：'+record.company,type:'跟进',status:'待办',dueDate:fd.date,notes:fd.notes,owner:record.owner,ownerName:ownerLabel(record),relatedKind:'client',relatedId:id,relatedName:record.company,clientId:id,clientName:record.company});
    else await request('/api/'+kind+'/'+encodeURIComponent(id),payload,action==='delete'?'DELETE':'PUT');successes.push(id);
   }catch(error){failures.push({id,message:error.message});}}
   if(currentUser?.id!==actor)return;
   pending=failures.map(x=>x.id);if(action==='task'&&successes.length){try{await window.loadTasks?.()}catch{}}await done(successes,pending);
   if(!failures.length){closeModal();toast('已完成 '+successes.length+' 条操作');}
   else{document.getElementById('crmBatchResult').innerHTML='<p>成功 '+successes.length+' 条，失败 '+failures.length+' 条。失败记录已保留，可重试。</p><ul>'+failures.map(x=>'<li>'+h((isClient?allClients():allInquiries()).find(r=>r.id===x.id)?.company||(isClient?'客户':'询盘')+' '+x.id)+'：'+h(x.message)+'</li>').join('')+'</ul>';document.querySelector('#modalFoot [type=submit]').textContent='重试失败的 '+failures.length+' 条';}
   }finally{saving=false;if(form.isConnected)modalBusy(form,false);}
  };
 }
 function monitor(root,closed){const parent=root.closest('.view');new MutationObserver(()=>{if(!parent.classList.contains('active'))closed();}).observe(parent,{attributes:true,attributeFilter:['class']});}
 function wireShell(root,close){
  const modal=document.getElementById('modal');if(modal)new MutationObserver(()=>{const drawer=root.querySelector('.drawer[aria-hidden=false]');if(drawer)drawer.inert=modal.classList.contains('open');}).observe(modal,{attributes:true,attributeFilter:['class']});
  monitor(root,close);document.addEventListener('click',e=>{if(!root.contains(e.target)){root.querySelectorAll('.menu.open,.fpanel.open,.fmore.open').forEach(x=>x.classList.remove('open'));root.querySelectorAll('[aria-expanded=true]').forEach(x=>x.setAttribute('aria-expanded','false'));}});
  document.addEventListener('scroll',()=>{const panel=root.querySelector('.fpanel.open'),anchor=root.querySelector('.fmore>button');if(panel)place(panel,anchor);},{capture:true,passive:true});
  window.addEventListener('resize',()=>{const panel=root.querySelector('.fpanel.open');if(panel)place(panel,root.querySelector('.fmore>button'));});
 }
 // Clear authenticated UI caches before a different account can see the new page.
 let cacheActor;
 document.addEventListener('ftw:session-change',()=>{
   const actor=window.__ftwNoticeUser?.id||null;if(cacheActor===actor)return;cacheActor=actor;
   if(window.__crmCoreDataOwner!==actor){try{clients=[];orders=[]}catch{}}
   if(window.__crmInquiryDataOwner!==actor){try{if(window.getAllInquiries){inquiries=[];exceptions=[]}}catch{}}
   if(window.__crmQuoteDataOwner!==actor){try{if(window.getAllQuotations)quotations=[]}catch{}}
   if(window.__crmCommDataOwner!==actor){try{if(window.getAllComms)comms=[]}catch{}}
 });
 function pageNav(page,pages,attr,cur,numbersOnly){
  const show=new Set([1,pages,page-2,page-1,page,page+1,page+2]);if(page<=3)[2,3,4,5].forEach(n=>show.add(n));if(page>=pages-2)[pages-1,pages-2,pages-3,pages-4].forEach(n=>show.add(n));
  const list=[...show].filter(n=>n>=1&&n<=pages).sort((a,b)=>a-b);let last=0,out='';
  if(!numbersOnly)out+='<button '+attr+'="'+(page-1)+'" '+(page<=1?'disabled':'')+' aria-label="上一页">‹</button>';
  for(const n of list){if(last&&n-last>1)out+='<span class="pg-gap" aria-hidden="true">…</span>';last=n;out+='<button '+attr+'="'+n+'" aria-label="第 '+n+' 页"'+(n===page?' aria-current="'+cur+'"':'')+'>'+n+'</button>';}
  if(!numbersOnly)out+='<button '+attr+'="'+(page+1)+'" '+(page>=pages?'disabled':'')+' aria-label="下一页">›</button>';
  return out;
 }
 // Data can arrive through several events in one frame. Only paint the active
 // workspace. Mark inactive pages dirty and consume the latest data on entry.
 // Local edits, filter actions and account cleanup still render synchronously.
 function viewRefresh(view, paint){
  const section=document.getElementById('view-'+view);
  let dirty=false,frame=null;
  function flush(){
   frame=null;
   if(!dirty||!section?.classList.contains('active'))return;
   dirty=false;
   paint();
  }
  function schedule(){
   if(frame===null&&section?.classList.contains('active'))frame=requestAnimationFrame(flush);
  }
  document.addEventListener('ftw:view-activated',e=>{if(e.detail===view&&dirty)schedule()});
  document.addEventListener('ftw:session-change',()=>{
   if(frame!==null)cancelAnimationFrame(frame);
   frame=null;dirty=false;
  });
  return ()=>{dirty=true;schedule()};
 }
 window.CRMPrototype={viewRefresh,pageNav,h,ic,today,day,dd,addDays,key,matches,clientSourceLookup,allInquiries,allOrders,allClients,allComms,users:allUsersSafe,ownerLabel,logs,number,cny,fmtW,pct,lastContact,firstValue,clientDTO,inquiryDTO,csv,request,place,options,batch,monitor,wireShell,modalBusy};
})();
