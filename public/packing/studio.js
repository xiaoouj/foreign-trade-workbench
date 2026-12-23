import { LoadEngine } from './layout-engine.js?v=20261222load1';
import { BayScene, freightColors, tint } from './bay-scene.js?v=20261222load1';
import { PlanOverview } from './plan-overview.js?v=20261222load1';
import { planStore } from './plan-store.js?v=20261222load1';
import { containerSpec, solve, usable, modes } from './plan-codec.js?v=20261222load1';
(()=>{
'use strict';
const $=id=>document.getElementById(id), all=s=>Array.from(document.querySelectorAll(s));
const icons={
 overview:'M3 4h18v16H3zM13 4v16m0-8h8',
 back:'M20 12H4m7-7-7 7 7 7',
 history:'M4 7a9 9 0 1 1-1 8M3 3v5h5m4-1v5l3 2',
 save:'M4 3h12l5 5v13H3V3zM7 3v6h9V3M7 21v-8h10v8',
 print:'M6 9V3h12v6m0 8h3V9H3v8h3m0-3h12v7H6zm11-2h1',
 tag:'M3 3h9l9 9-9 9-9-9zM7 7h1v1H7z',
 right:'M9 5l7 7-7 7',down:'M5 9l7 7 7-7',arrow:'M3 12h18m-7-7 7 7-7 7',
 local:'M4 4h16a1 1 0 0 1 1 1v11H3V5a1 1 0 0 1 1-1ZM2 20h20M9 10l2 2 4-4',
 reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
 container:'M2 5h20v14H2zM6 8v8m4-8v8m4-8v8m4-8v8',
 edit:'M13 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M16 5l3 3M9 16l1-4L19 3q1-1 2 0t0 2l-9 10Z',
 cube:'M12 2 2.8 7v10l9.2 5 9.2-5V7L12 2ZM3 7l9 5 9-5m-9 5v10',
 expand:'M4 9V4h5m6 0h5v5m0 6v5h-5M4 15v5h5',
 collapse:'M4 9h5V4m6 0v5h5m0 6h-5v5M4 15h5v5',
 drag:'M12 2v20m-3-17 3-3 3 3M9 19l3 3 3-3M2 12h20M5 9l-3 3 3 3m14-6 3 3-3 3',
 minus:'M5 12h14',plus:'M5 12h14M12 5v14',
 frame:'M3 8V4h4m10 0h4v4m0 8v4h-4M3 16v4h4M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
 play:'M7 4v16l13-8Z',pause:'M6 5h4v14H6zM15 5h4v14h-4z',prev:'M5 5v14m14-14L9 12l10 7Z',next:'M19 5v14M5 5l10 7-10 7Z',
 spark:'M11 3l2.2 6.8L20 12l-6.8 2.2L11 21l-2.2-6.8L2 12l6.8-2.2L11 3ZM19 2v5M16.5 4.5h5',
 link:'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
 settings:'M4 6h4m4 0h8M4 18h8m4 0h4M10 3v6m4 6v6M4 12h11m4 0h1m-3-3v6',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6m0-10v.3',
 close:'M5 5l14 14M19 5 5 19',
 trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
 floor:'M3 3h18v18H3zM3 12h18M12 3v18',
 ruler:'M2 6h20v12H2ZM6 6v5m4-5v3m4-3v5m4-5v3',
 spare:'M4 4v16M20 4v16M7 12h10m-7-3-3 3 3 3m4-6 3 3-3 3',
};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" class="icon" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>';
all('[data-i]').forEach(t=>{t.outerHTML=icon(t.dataset.i).replace('class="icon"','class="icon '+t.className+'"')});
function badge(mode){
  const colors=mode==='group'?['#3673ce','#eba44e','#3673ce','#eba44e']:mode==='normal'?['#2863c3','#6095e9','#85b2ed','#5f93df']:['#268c87','#39a89c','#4abbac','#8cd5c4'];
  let svg='<svg viewBox="0 0 53 43" aria-hidden="true"><path fill="#dfebfa" d="M2 26l16-9 33 10-16 10z"/>';
  const block=(x,y,h,k)=>{
    const base=colors[k];
    svg+='<g transform="translate('+x+' '+y+')" stroke="white" stroke-width=".7" stroke-linejoin="round"><path fill="'+base+'" d="M0 0l14 4v'+h+'l-14-4z"/><path fill="'+tint(base,-.19)+'" d="M14 4l8-5v'+h+'l-8 5z"/><path fill="'+tint(base,.29)+'" d="M0 0l8-5 14 4-8 5z"/></g>';
  };
  if(mode==='normal'){block(11,10,16,0);block(3,16,15,1);block(18,27,8,2)}
  if(mode==='group'){block(12,11,15,0);block(27,18,12,1);block(3,20,11,2);block(18,26,9,3)}
  if(mode==='flat'){block(12,16,7,3);block(27,20,7,2);block(3,22,7,1);block(18,26,7,0)}
  return svg+'</svg>';
}
for(const b of all('[data-mode]'))b.querySelector('.symbol').innerHTML=badge(b.dataset.mode);
const e=LoadEngine,scene=new BayScene($('canvas'),$('tip'));
const esc=t=>String(t).replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
const num=(n,d=2)=>n.toLocaleString('zh-CN',{maximumFractionDigits:d});
const m=v=>(v/100).toFixed(2),pct=f=>(f*100).toFixed(1);
const dot=i=>'<span class="swatch" style="--sw:'+freightColors[i%freightColors.length]+'"></span>';
const rotText={free:'六向自由',upright:'保持直立',fixed:'固定朝向'};
const exampleItems=[
  {name:'主机木箱',pack:'wood',l:215,w:130,h:132,qty:2,kg:380,rot:'upright',layers:1},
  {name:'配件托盘',pack:'pallet',l:120,w:100,h:96,qty:4,kg:160,rot:'upright',layers:1},
  {name:'卷材',pack:'cylinder',l:82,w:82,h:142,qty:16,kg:88,rot:'upright',layers:1},
  {name:'卷材',pack:'cylinder',l:60,w:60,h:96,qty:5,kg:46,rot:'upright',layers:1}
];
const basic=(sample='original')=>({
  sample,items:(sample==='original'?e.defaults:exampleItems).map(it=>e.specification({...it,category:''})),
  c:e.cabin('40HQ'),mode:'normal',manual:false,ratio:.8,modified:false
});

let settings=basic(),plan,data,selected='',index=0,interval=0,msgTimer,editTimer=0;
const units=cm=>cm<99.999?[cm>1e-6&&cm<.05?'<0.1':num(cm,1),'cm']:[(cm/100).toFixed(3).replace(/(\.\d\d)0$/,'$1'),'m'];
const lengthText=cm=>units(cm).join(' ');
function toast(msg){
  window.clearTimeout(msgTimer);$('message').textContent=msg;$('message').hidden=false;
  msgTimer=setTimeout(()=>$('message').hidden=true,3600)
}
function pressed(sel,attr,val){for(const el of all(sel))el.setAttribute('aria-pressed',String(el.dataset[attr]===val))}
function repaintRange(el){el.style.setProperty('--p',(Number(el.value)/Number(el.max||1)*100||0)+'%')}
function start(next,keepIndex=false,prepared){
  let result;
  try{result=prepared||solve(next)}
  catch(ex){
    $('cabin').value=settings.c.id;stop();setError(ex.message);
    return false;
  }
  settings=next;plan=result;setError('');
  const {items,c,mode,manual}=next;
  $('cabin').value=c.id;
  $('job').textContent=next.title||(settings.sample==='original'?'3D 装柜':'包装示例');
  $('summary').innerHTML='<span>'+items.length+' 项货物 · 共 '+num(items.reduce((a,it)=>a+it.qty,0))+' 件</span><em></em><span>'+[c.l,c.w,c.h].map(m).join(' × ')+' m</span><em></em><span>共 '+plan.bins.length+' 柜</span>';
  pressed('[data-mode]','mode',mode);
  pressed('[data-group]','group',manual?'manual':'auto');
  for(const key of ['normal','group','flat'])$(key).hidden=key!==mode;
  $('editor').classList.toggle('manual',mode==='group'&&manual);
  if(plan.bins.length===1)$('binPick').innerHTML='<span>第 1 柜</span>';
  else{
    $('binPick').innerHTML='<select id="binChoice" aria-label="查看柜号">'+plan.bins.map((b,i)=>'<option value="'+i+'">第 '+(i+1)+' / '+plan.bins.length+' 柜</option>').join('')+'</select>';
    $('binChoice').onchange=ev=>loadBin(Number(ev.target.value))
  }
  loadBin(keepIndex?Math.min(index,plan.bins.length-1):0);return true;
}
function loadBin(n){
  index=n;data=e.view(plan,n,settings.ratio);
  if($('binChoice'))$('binChoice').value=n;
  scene.setData(data);stop();selected='';$('steps').max=data.pieces.length;
  drawSheet();drawOptions();move(data.pieces.length);
}
function move(n){
  const end=data.pieces.length;
  n=Math.min(end,Math.max(0,n));scene.show(n);
  drawStats(n);
  $('steps').value=n;repaintRange($('steps'));
  $('count').textContent=n+' / '+end+' 件';
  $('prev').disabled=n<=0;$('next').disabled=n>=end;$('full').disabled=n===end;
  $('steps').setAttribute('aria-valuetext',n+' / '+end+' 件'+(n?'，'+data.items[data.pieces[n-1].t].name:''));
}
function stop(){
  window.clearInterval(interval);interval=0;
  $('play').innerHTML=icon('play');$('play').title='逐件回放';$('play').setAttribute('aria-label','逐件回放');
}
$('play').onclick=()=>{
  if(interval){stop();return}
  clearMark();if(scene.clip===data.pieces.length)move(0);
  $('play').innerHTML=icon('pause');$('play').title='暂停回放';$('play').setAttribute('aria-label','暂停回放');
  interval=setInterval(()=>{move(scene.clip+1);if(scene.clip===data.pieces.length)stop()},Math.min(520,Math.max(110,11700/data.pieces.length)));
};
$('steps').oninput=ev=>{stop();clearMark();move(Number(ev.target.value))};
$('prev').onclick=()=>{stop();move(scene.clip-1)};
$('next').onclick=()=>{stop();move(scene.clip+1)};
$('full').onclick=()=>{stop();move(data.pieces.length);clearMark()};
$('less').onclick=()=>scene.magnify(1/1.2);$('more').onclick=()=>scene.magnify(1.2);
$('home').onclick=()=>scene.camera('orbit');
scene.onCamera=mode=>pressed('[data-cam]','cam',mode);
for(const el of all('[data-cam]'))el.onclick=()=>scene.camera(el.dataset.cam);
function expand(){
  const big=$('stage').classList.toggle('wide');
  $('expand').innerHTML=icon(big?'collapse':'expand');
  $('expand').title=big?'退出放大':'放大预览';$('expand').setAttribute('aria-label',$('expand').title);
  if(big)$('expand').focus();
}
$('expand').onclick=expand;
document.addEventListener('keydown',ev=>{
  if(ev.key==='Escape'&&$('overview').hidden&&!document.querySelector('dialog[open]')){
    if($('stage').classList.contains('wide'))expand();else clearMark()
  }
});
function clearMark(){
  selected='';scene.mark(null);
  all('[data-mark]').forEach(b=>b.setAttribute('aria-pressed','false'));
}
function bindMarks(){
  for(const el of all('[data-mark]')){
    const [kind,id]=el.dataset.mark.split('/');
    const filter=p=>(kind==='t'?p.t:p.id)===Number(id);
    el.onclick=()=>{
      const old=selected;stop();clearMark();move(data.pieces.length);
      if(old===el.dataset.mark)return;
      selected=el.dataset.mark;
      if(kind==='g')scene.camera('top');
      scene.mark(filter);
      all('[data-mark]').forEach(b=>b.setAttribute('aria-pressed',String(selected===b.dataset.mark)));
    };
  }
}
function drawStats(n){
  const {c,pieces}=data,b=data.progress[n];
  const metric=(ico,cap,v,unit,sub)=>'<div class="metric"><div class="cap">'+icon(ico)+cap+'</div><div class="value">'+v+'<span>'+unit+'</span></div><small>'+sub+'</small></div>';
  $('distance').textContent=lengthText(b.spare);
  $('ruler').setAttribute('aria-label','距柜门 '+num(b.spare,1)+' 厘米');
  $('metrics').innerHTML=metric('ruler','占用柜长',...units(b.end),'柜内长 '+m(c.l)+' m')+
    metric('spare','柜门余量',...units(b.spare),b.front?'从第 '+b.front.num+' 件的外沿量起':'当前为空柜')+
    metric('floor','柜底覆盖率',pct(b.area),'%','落地 '+b.floor+' 件 · 上层 '+(n-b.floor)+' 件')+
    metric('cube','体积利用率',pct(b.volume*1e6/(c.l*c.w*c.h)),'%',num(b.volume,3)+' / '+num(c.l*c.w*c.h/1e6,2)+' m³');
  if(data.mode==='normal'){
    $('stackReport').innerHTML=report([['已装入',n+' / '+pieces.length+' 件'],['同规格叠放',n-b.floor+' 件'],['距柜门',lengthText(b.spare)]]);
  }else if(data.mode==='flat'){
    $('gapResult').innerHTML=report([['全柜紧排',lengthText(data.depth0)],['当前占用',lengthText(b.end)],['距柜门',lengthText(b.spare)]]);
  }
}
function drawSheet(){
  const {items,c,pieces,kg}=data,ns=items.map((_,t)=>pieces.filter(p=>p.t===t).length);
  $('legend').innerHTML=items.map((it,t)=>ns[t]?'<button data-mark="t/'+t+'" aria-pressed="false" title="高亮该货物">'+dot(t)+esc(it.name)+(it.pack==='cylinder'?' Ø'+it.l:'')+' <b>'+ns[t]+'</b></button>':'').join('');
  $('sheetSummary').textContent='本柜 '+num(pieces.length)+' 件';
  [...$('cargoRows').children].forEach((row,t)=>{
    row.style.setProperty('--sw',freightColors[t%freightColors.length]);
    row.querySelector('.binQty').textContent=ns[t]+' 件 / '+num(items[t].kg*ns[t]);
    const it=items[t],cols=data.cols.filter(a=>a.t===t);
    const highest=cols.reduce((a,b)=>!a||a.h*a.layers<b.h*b.layers?b:a,null);
    const result=row.querySelector('.stackResult');
    const capacity=e.stackLimit(it,usable(c));
    const info=highest?highest.layers+' 层 · '+num(highest.h*highest.layers)+' cm':'本柜未装';
    const note=it.stackable?(it.layers?'手动限制 '+it.layers+' 层':'自动')+'，按高度、朝向与整柜载重，单摞最多 '+capacity+' 层':'未允许叠放';
    result.querySelector('.actual').textContent=info;
    result.classList.toggle('stacked',!!highest&&highest.layers>1);
    const hint=result.querySelector('.stackBound');
    hint.textContent=it.stackable&&capacity!==(highest?.layers||0)?'上限 '+capacity+' 层':'';
    result.title=note+'。本柜最高 '+info;
    row.querySelector('[data-k=layers]').title=note;
  });
  const cylinder=items.some(it=>it.pack==='cylinder'),pallet=items.some(it=>it.pack==='pallet');
  $('packNote').textContent=[
    '尺寸按包装外沿填写，单位 cm。',pallet?'托盘计入总高度。':'',
    cylinder?'圆柱直立排放。':'','允许叠放后，留空或填 0 自动计算，填 1 仅放一层。'
  ].join('');
  $('summaryBottom').textContent='本柜重量 '+num(kg)+(c.unlimited?' kg · 未设载重上限':' / '+num(c.kg)+' kg · '+pct(kg/c.kg)+'%');
}
function report(arr){return arr.map(([k,v])=>'<div class="reportRow"><span>'+k+'</span><b>'+v+'</b></div>').join('')}
function drawOptions(){
  $('matches').replaceChildren();
  if(data.mode==='group'){
    $('zoneCount').textContent=data.groups.length+' 类 · '+data.groups.reduce((n,g)=>n+g.zones,0)+' 区';
    $('matches').innerHTML=data.groups.map(g=>'<button class="match" data-mark="g/'+g.id+'" aria-pressed="false" title="在俯视图中高亮这一类">'+
      [...g.types].map(dot).join('')+'<span>'+esc(plan.groupNames[g.id])+'</span><b>'+g.count+' 件 · '+g.zones+' 区</b></button>').join('');
    $('groupNote').textContent=(settings.manual?'清单中填相同分组名即可归在一起，留空按货名。':'同名货物优先连片，空间不足时允许分区。')+'点击类别查看位置。';
  }
  if(data.mode==='flat')gapUI();
  bindMarks();
}
function gapUI(){
  const b=data,range=$('gap');
  range.max=b.max;range.value=b.gap;range.disabled=!b.max;repaintRange(range);
  $('gapValue').textContent=num(b.gap,1)+' cm';
  $('gapMax').textContent='上限 '+num(b.max,1)+' cm';
  $('gapNote').textContent=b.max?'只调整柜长方向的间距，按本柜余量计算，上限 30 cm。间隙不计入铺底率。':'本柜没有可再拉开的纵向间距。';
  for(const b0 of all('[data-ratio]')){
    b0.disabled=!b.max;
    b0.setAttribute('aria-pressed',String(b.max>0&&Math.round(b.max*Number(b0.dataset.ratio)*10)===Math.round(b.gap*10)));
  }
}
function changeGap(ratio){
  const n=scene.clip;stop();clearMark();settings.ratio=ratio;data=e.view(plan,index,ratio);scene.setData(data);move(n);gapUI();
}
$('gap').oninput=ev=>{if(data.max)changeGap(Number(ev.target.value)/data.max)};
for(const el of all('[data-ratio]'))el.onclick=()=>changeGap(Number(el.dataset.ratio));
function setError(msg){
  const el=$('cargoError');el.hidden=!msg;
  el.replaceChildren();
  $('editState').textContent=msg?'改动未生效':settings.modified?'已自动试算':'修改后自动试算';
  $('editState').classList.toggle('invalid',!!msg);
  if(!msg)return;
  const revert=document.createElement('button');revert.textContent='撤销无效改动';revert.className='bare';
  revert.onclick=()=>{clearTimeout(editTimer);editTimer=0;$('message').hidden=true;renderRows(settings.items);start(settings,true)};
  el.append(msg+' 预览仍显示上次有效结果。',revert);
}
function readRows(){
  return [...$('cargoRows').children].map(row=>{
    const it=Object.fromEntries([...row.querySelectorAll('[data-k]')].map(f=>{
      if(f.dataset.k==='layers'&&f.value===''&&!f.validity.badInput)return ['layers',0];
      return [f.dataset.k,f.type==='number'?f.valueAsNumber:f.value];
    }));
    it.stackable=row.querySelector('.stackSwitch').getAttribute('aria-checked')==='true';
    return e.specification(it);
  });
}
function run(patch={},keep=true){
  clearTimeout(editTimer);editTimer=0;
  return start({...settings,items:readRows(),...patch},keep);
}
function scheduleEdit(){
  stop();clearTimeout(editTimer);$('editState').textContent='正在试算…';
  editTimer=setTimeout(()=>run({modified:true}),175);
}
function updateRows(){
  $('addCargo').disabled=$('cargoRows').childElementCount>=5000;
  for(const [i,row] of [...$('cargoRows').children].entries()){
    row.style.setProperty('--sw',freightColors[i%freightColors.length]);
    const del=row.querySelector('.remove');
    row.querySelector('.stackSwitch').setAttribute('aria-label','第 '+(i+1)+' 项允许叠放');
    del.disabled=$('cargoRows').childElementCount===1;
    del.setAttribute('aria-label','删除第 '+(i+1)+' 项货物');
  }
}
function packFields(row){
  const field=k=>row.querySelector('[data-k="'+k+'"]');
  const pack=field('pack').value,cyl=pack==='cylinder';
  const rot=field('rot');
  if(!rot.disabled&&row.dataset.pack!=='pallet')row.dataset.rot=rot.value;
  row.dataset.pack=pack;
  row.classList.toggle('round',cyl);
  field('w').disabled=cyl;
  field('l').setAttribute('aria-label',cyl?'直径 cm':'长 cm');
  row.querySelector('.size-label').textContent=cyl?'直径 × 高（cm）':'长 × 宽 × 高（cm）';
  rot.querySelector('[value=free]').disabled=cyl||pack==='pallet';
  rot.value=cyl||pack==='pallet'&&row.dataset.rot==='free'?'upright':row.dataset.rot;
  rot.disabled=cyl;
  row.querySelector('.dims').title=cyl?'圆柱的外径和总高度，单位 cm':pack==='pallet'?'包含托盘的整体长、宽、高，单位 cm':'包装外尺寸，单位 cm';

}
function cargoRow(it){
  const r=document.createElement('div');r.className='editGrid cargoRow';
  const input=(k,label,min='0.01',step='any',extra='')=>'<input type="number" aria-label="'+label+'" data-k="'+k+'" value="'+esc(it[k])+'" min="'+min+'" step="'+step+'" required '+extra+'>';
  const field=(name,html,cls='')=>'<label class="field '+cls+'"><span class="flabel">'+name+'</span>'+html+'</label>';
  const textInput=(k,title,max,placeholder)=>'<input type="text" aria-label="'+title+'" data-k="'+k+'" value="'+esc(it[k]||'')+'" placeholder="'+placeholder+'" maxlength="'+max+'" '+(k==='name'?'required':'')+'>';
  const select=(k,label,opts)=>'<select data-k="'+k+'" aria-label="'+label+'">'+Object.entries(opts).map(([v,n])=>'<option value="'+v+'" '+(it[k]===v?'selected':'')+'>'+n+'</option>').join('')+'</select>';
  r.innerHTML=field('货物名称','<span class="colored"><span class="swatch"></span>'+textInput('name','货物名称',38,'货物名称')+'</span>','nameField')+
    field('分组名称',textInput('category','分组名称',20,'按货名'),'category')+
    field('包装类型',select('pack','包装类型',e.packs),'packField')+
    '<div class="field dimField"><span class="flabel size-label">尺寸</span><div class="dims"><span class="diameter">Ø</span>'+input('l','长 cm')+'<i>×</i>'+input('w','宽 cm')+'<i>×</i>'+input('h','高 cm')+'</div></div>'+
    field('总件数',input('qty','总件数',1,1,'max="5000"'),'qtyField')+field('单重（kg）',input('kg','单重 kg',0),'weightField')+
    field('摆放要求',select('rot','摆放要求',rotText),'rotField')+'<div class="layerField"><span class="flabel">允许叠放</span><div class="stackControl">'+
      '<button type="button" role="switch" class="stackSwitch" aria-label="允许叠放" aria-checked="false"><span></span></button>'+
      '<span class="noStack">不叠放</span><input type="number" min="0" step="1" data-k="layers" aria-label="最多层数，留空或填 0 自动计算" placeholder="自动" hidden></div></div>'+
    '<div class="stackResult"><span class="flabel">本柜最高叠放</span><span class="actual">—</span><span class="stackBound"></span></div>'+
    '<div class="binCell"><span class="flabel">本柜件数 / kg</span><span class="binQty">—</span></div>'+
    '<button class="remove bare" title="删除货物">'+icon('trash')+'</button>';
  $('cargoRows').appendChild(r);packFields(r);
  const sw=r.querySelector('.stackSwitch'),limit=r.querySelector('[data-k=layers]');
  function stacking(on,n=0){
    sw.setAttribute('aria-checked',String(on));sw.title=on?'关闭叠放':'允许叠放，默认自动计算';
    r.querySelector('.noStack').hidden=on;
    limit.hidden=!on;limit.disabled=!on;limit.value=on&&n>0?n:'';
  }
  stacking(!!it.stackable,it.layers);
  sw.onclick=()=>{stacking(sw.getAttribute('aria-checked')!=='true');run({modified:true})};
  r.querySelector('.remove').onclick=()=>{
    if($('cargoRows').childElementCount<2)return;
    r.remove();updateRows();run({modified:true});
  };
  return r;
}
function renderRows(items){
  $('cargoRows').replaceChildren();items.forEach(cargoRow);updateRows();
}
$('cargoRows').oninput=ev=>{if(ev.target.matches('input'))scheduleEdit()};
$('cargoRows').onchange=ev=>{
  const f=ev.target,r=f.closest('.cargoRow');
  if(f.dataset.k==='rot')r.dataset.rot=f.value;
  if(f.dataset.k==='pack')packFields(r);
  if(editTimer||f.matches('select'))run({modified:true});
};
$('cargoRows').onkeydown=ev=>{
  if(ev.key==='Enter'&&ev.target.matches('input')){ev.preventDefault();run({modified:true})}
};
$('addCargo').onclick=()=>{
  if($('cargoRows').children.length>=5000)return;
  const r=cargoRow({name:'货物 '+($('cargoRows').childElementCount+1),pack:'box',l:100,w:60,h:60,qty:1,kg:0,rot:'upright',layers:1});
  updateRows();run({modified:true});
  r.scrollIntoView({block:'nearest'});r.querySelector('input').select();
};
for(const el of all('[data-mode]'))el.onclick=()=>{if(el.dataset.mode!==settings.mode)run({mode:el.dataset.mode},false)};
for(const el of all('[data-group]'))el.onclick=()=>{if((el.dataset.group==='manual')!==settings.manual)run({manual:el.dataset.group==='manual'})};
$('cabin').onchange=ev=>{
  if(ev.target.value==='custom'){$('cabin').value=settings.c.id;showCabin();return}
  if(run({c:e.cabin(ev.target.value)},false))scene.camera('orbit')
};
function useSample(next,prepared){
  clearTimeout(editTimer);editTimer=0;
  renderRows(next.items);start(next,false,prepared);scene.camera('orbit');
}
for(const el of all('[data-close]'))el.onclick=()=>el.closest('dialog').close();
function showCabin(){
  const c=settings.c,f=$('cabForm').elements;
  for(const k of ['l','w','h','doorW','doorH','margin'])f[k].value=c[k]||0;
  f.maxWeight.value=c.unlimited?0:c.kg;
  if(c.doorW===c.w&&c.doorH===c.h)f.doorW.value=f.doorH.value='';
  $('cabError').textContent='';$('cabDialog').showModal();
}
$('containerSettings').onclick=showCabin;
$('cabForm').onsubmit=ev=>{
  ev.preventDefault();
  try{
    const raw=Object.fromEntries(Array.from(new FormData(ev.target),([k,v])=>[k,Number(v)]));
    const c=containerSpec(raw,'custom');
    const next={...settings,c,modified:true,items:readRows()};
    start(next,false,solve(next));$('cabDialog').close();scene.camera('orbit');
  }catch(err){$('cabError').textContent=err.message}
};
$('reset').onclick=()=>{stop();$('initialItems').value='original';$('resetModal').showModal()};
$('confirmReset').onclick=()=>{store.clear();useSample(basic($('initialItems').value));$('resetModal').close()};
const store=planStore({toast,open:doc=>{stop();overview.open(doc)},onSaved:saved=>{
  settings.title=saved.name;$('job').textContent=saved.name;overview.rename(saved.name,saved.createdAt);
}});
const overview=PlanOverview({$,esc,num,pct,m,lengthText,icon,toast,
  onSave:doc=>store.save(doc),
  onLoad:(next,target)=>{
    const computed=solve(next);
    store.setLink(target);useSample(next,computed);toast('已载入编辑，保存时将新增记录。');
  }});
function snapshot(){
  stop();
  if((editTimer&&!run({modified:true}))||!$('cargoError').hidden){
    $('cargoError').scrollIntoView({block:'center'});toast('请先修正清单中的无效改动');return;
  }
  // Never persist a partial replay. Each cabinet keeps its own actual gap and pose.
  const bins=plan.bins.map((_,i)=>{
    const b=i===index?data:e.view(plan,i,settings.ratio);
    const {pieces,kg,volume,area,occupied,spare,end,gap}=b;
    return {pieces,kg,volume,area,occupied,spare,end,gap};
  });
  return {name:settings.title||'装柜方案',settings:structuredClone(settings),bins};
}
$('planOverview').onclick=()=>{const current=snapshot();if(current)overview.open(current)};
$('savePlan').onclick=()=>store.save(snapshot());
$('copyPlan').onclick=async()=>{
  const doc=snapshot();if(!doc)return;
  const lines=[doc.name+' · '+modes[settings.mode]+' · 共 '+doc.bins.length+' 柜'];
  for(const [i,b] of doc.bins.entries()){
    lines.push('第 '+(i+1)+' 柜 · '+b.pieces.length+' 件 · '+num(b.kg)+' kg · 体积利用率 '+pct(b.occupied)+'% · 柜门余量 '+lengthText(b.spare));
    const counts=settings.items.map(()=>0);for(const p of b.pieces)counts[p.t]++;
    lines.push(settings.items.flatMap((it,t)=>counts[t]?[it.name+' × '+counts[t]]:[]).join('、'));
  }
  const text=lines.join('\n');
  try{
    if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(text);
    else{
      const el=document.createElement('textarea');el.value=text;el.style.position='fixed';document.body.append(el);
      try{el.select();if(!document.execCommand('copy'))throw Error()}finally{el.remove()}
    }
    toast('已复制结果');
  }catch{toast('复制失败，请检查剪贴板权限。')}
};
useSample(settings);
window.packingDesk={
  activate(next){
    if(next){overview.back();window.scrollTo(0,0)}
    store.activate(next);
    scene.schedule();overview.redraw();
  },
  pause(){stop();overview.stopReplay()},
  theme(scheme,vars){
    const root=document.documentElement;
    root.dataset.scheme=scheme||'light';
    for(const [name,value] of Object.entries(vars))root.style.setProperty('--ftw-'+name,value);
  }
};
if(window.parent===window){
  window.addEventListener('storage',event=>{if(event.key==='ftw_token')location.reload()});
}
})();
