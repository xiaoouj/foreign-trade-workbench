import {LoadEngine} from './layout-engine.js?v=20261222load1';
import {BayScene, freightColors, tint} from './bay-scene.js?v=20261222load1';
import {modes as names} from './plan-codec.js?v=20261222load1';
/* Read-only plan sheets use the same coordinates and face renderer as the editor. */
export function PlanOverview(api){
'use strict';
const {$,esc,num,pct,m,lengthText,icon,toast,useSample}=api;
const list=(s,root=document)=>[...root.querySelectorAll(s)];
const digits=n=>String(n).padStart(2,'0'),cap=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const views=[['angle','45° 立体视图','从柜门斜看'],['side','侧视图','柜高'],['top','俯视图','柜宽']];
const pack=LoadEngine.packs;
const size=it=>it.pack==='cylinder'?'Ø '+it.l+' × '+it.h:[it.l,it.w,it.h].join(' × ');
const typeColor=t=>freightColors[t%freightColors.length];
const ink=t=>tint(typeColor(t),-.29);
const chip=t=>'<span class="partNo" style="--pigment:'+ink(t)+'">'+digits(t+1)+'</span>';
const getKey=(i,t)=>i+'/'+t;
let doc=null,selected='',shown=true,printing=false,observer,frame=0,sourceY=0,sourceFocus;
const active=new Map();
const dateLabel=d=>new Date(d).toLocaleString('zh-CN',{hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
function stats(d){
  return {count:d.bins.reduce((sum,b)=>sum+b.pieces.length,0),weight:d.bins.reduce((sum,b)=>sum+b.kg,0)};
}
function rowsFor(d,b){
  const counts=d.settings.items.map(()=>0);
  for(const p of b.pieces)counts[p.t]++;
  return d.settings.items.flatMap((it,t)=>counts[t]?[{it,t,count:counts[t]}]:[]);
}
function makeSheet(d,b,i){
  const {c,mode}=d.settings,rows=rowsFor(d,b);
  const item=(k,value,cls='')=>'<div class="'+cls+'"><dt>'+k+'</dt><dd>'+value+'</dd></div>';
  const dimension=[c.l,c.w,c.h].map(m).join(' × ')+' m';
  const figures=views.map(([view,title,sub])=>
    '<section class="figure '+(view==='top'?'planeTop':view)+'" data-view="'+view+'"><div class="figTitle"><h3>'+title+'</h3><span>'+
      (view==='angle'?'<button type="button" class="bare replayOpen" data-replay="'+i+'">'+icon('play')+'3D 回放</button>':sub+' '+m(view==='top'?c.w:c.h)+' m')+'</span></div>'+
      '<div class="diagram"><canvas role="img" aria-label="第 '+(i+1)+' 柜，'+title+'"></canvas>'+
      '<svg class="leaders" aria-hidden="true"></svg><div class="partLabels"></div></div>'+
      (view==='angle'?'<div class="figFooter"><span>柜内端</span><span class="loadArrow"></span><span>柜门</span></div>':'')+'</section>').join('');
  const lines=rows.map(({it,t,count})=>{
    const group=mode==='group'&&d.settings.manual&&it.category?.trim();
    const label=it.name+(group?' · '+group:'');
    const high=b.pieces.filter(p=>p.t===t).reduce((a,p)=>!a||p.y+p.h>a.y+a.h?p:a,null);
    return '<tr data-row-key="'+getKey(i,t)+'"><td><button type="button" data-which="'+getKey(i,t)+'" class="partPick" aria-pressed="false" title="'+esc(label)+'">'+chip(t)+'<span>'+esc(label)+'</span></button></td>'+
      '<td>'+pack[it.pack]+'</td><td>'+esc(size(it))+'</td><td>'+count+'</td><td>'+(d.legacy?'顶部 ':(high.k+1)+' 层 · ')+num(high.h+high.y)+' cm</td><td>'+num(it.kg)+'</td><td>'+num(it.kg*count)+'</td></tr>';
  }).join('');
  return '<article class="planSheet card" style="--lines:'+Math.min(rows.length,12)+'" data-bin="'+i+'">'+
    '<div class="printHeading"><b>'+esc(d.name)+'</b><span>'+(d.missing?.length?'含未装货物 · ':'')+names[mode]+' · 第 '+(i+1)+' / '+d.bins.length+' 柜</span></div>'+
    '<div class="sheetMeta"><div class="binHeading"><div><span class="binBadge">'+icon('container')+'第 '+(i+1)+' 柜</span><b>'+esc(c.id==='custom'?'自定义':c.id)+'</b></div><span>内尺寸 '+dimension+'</span></div>'+
    '<dl>'+item('本柜件数',num(b.pieces.length)+' <small>件</small>')+item('本柜重量',num(b.kg)+' <small>kg</small>')+
    item('体积利用率',pct(b.occupied)+'<small>%</small>')+item('占用柜长',lengthText(b.end))+item('柜门余量',lengthText(b.spare),'spareMetric')+'</dl></div>'+
    '<div class="viewGrid">'+figures+'</div>'+
    '<div class="keyHeader"><h3>本柜货物</h3><span>'+rows.length+' 项'+(rows.length>12?' · 默认标注前 12 项，点击货名查看其他标签':'')+(mode==='flat'?' · 纵向间距 '+num(b.gap,1)+' cm':'')+'</span>'+
    '<span class="grow"></span><span class="hiddenExplanation" hidden>虚线指向被遮挡的货物</span><span class="cue">点击标签或货名联动查看</span></div>'+
    '<div class="keyScroll"><table class="partTable"><thead><tr><th>货物名称</th><th>包装</th><th>外尺寸（cm）</th><th>件数</th><th>最高叠放</th><th>单重（kg）</th><th>总重（kg）</th></tr></thead><tbody>'+lines+'</tbody></table></div>'+
    '<div class="sheetFoot"><span>按清单行合并标注。装柜前请复核门洞、抗压、承重和固定条件。</span><span>柜底覆盖率 '+pct(b.area)+'% · 载重占比 '+(c.unlimited?'未设上限':pct(b.kg/c.kg)+'%')+'</span></div></article>';
}
// Render IDs in actual painter order to find the visible areas, even for overlapping projections.
// A label snaps to the interior of an exposed face. Fully hidden parts use dashed leaders.
function anchors(scene,rows){
  const {el,faces,project:P,data}=scene;
  const mask=document.createElement('canvas'),scale=Math.min(1,1080/el.clientWidth,790/el.clientHeight);
  const w=mask.width=Math.ceil(el.clientWidth*scale),h=mask.height=Math.ceil(el.clientHeight*scale);
  const ctx=mask.getContext('2d',{willReadFrequently:true});
  ctx.scale(scale,scale);
  for(const {p,path} of faces){
    const id=p.num;
    ctx.fillStyle='rgb('+(id%100*2+12)+','+(Math.floor(id/100)*3+12)+','+((id*73)%191+30)+')';
    ctx.fill(path);
  }
  const rgba=ctx.getImageData(0,0,w,h).data,lookup=new Uint16Array(w*h);
  const byType=data.items.map(()=>({sumX:0,sumY:0,n:0,cost:Infinity}));
  for(let k=0;k<lookup.length;k++){
    const j=k*4;
    if(rgba[j+3]!==255)continue;
    const id=(rgba[j]-12)/2+100*((rgba[j+1]-12)/3);
    if(!Number.isInteger(id)||id<=0||id>data.pieces.length||rgba[j+2]!==id*73%191+30)continue;
    lookup[k]=id;
    const a=byType[data.pieces[id-1].t];
    a.sumX+=k%w;a.sumY+=Math.floor(k/w);a.n++;
  }
  for(let k=0;k<lookup.length;k++){
    const id=lookup[k];if(!id)continue;
    const p=data.pieces[id-1],a=byType[p.t],x=k%w,y=Math.floor(k/w);
    const radius=Math.max(2,Math.min(6,Math.floor(Math.min(p.l,p.w)*scene.scale*scale/5)));
    const edge=lookup[k+radius]!==id||lookup[k-radius]!==id||lookup[k-radius*w]!==id||lookup[k+radius*w]!==id;
    const cost=(x-a.sumX/a.n)**2+(y-a.sumY/a.n)**2+(edge?6400:0);
    if(cost<a.cost){a.cost=cost;a.x=(x+.5)/scale;a.y=(y+.5)/scale}
  }
  return rows.map(row=>{
    const a=byType[row.t];
    if(a.n)return {...row,x:a.x,y:a.y,occluded:false};
    const p=data.pieces.find(p=>p.t===row.t);
    const [x,y]=P(p.x+p.l/2,p.z+p.w/2,p.y+p.h/2);
    return {...row,x,y,occluded:true};
  });
}
// Labels occupy two ordered rails around each view. A forward and backward pass remove collisions.
function placeTags(points,w,h,vertical,printing){
  const axis=vertical?'y':'x',length=vertical?h:w;
  const sorted=points.slice().sort((a,b)=>vertical?
    a.x-b.x-.32*(a.y-b.y):a.y-b.y||a.x-b.x);
  const n=Math.ceil(sorted.length/2);
  const sets=[sorted.slice(0,n),sorted.slice(n)];
  if(points.length===1&&vertical&&points[0].x>w*.5)sets.reverse();
  const margin=printing?5:9,space=printing?4:7,H=printing?18:w<460?23:28;
  for(const [rail,items] of sets.entries()){
    if(!items.length)continue;
    items.sort((a,b)=>a[axis]-b[axis]);
    const maxW=vertical?Math.min(printing?113:170,w*.199):(w-margin*2+space)/items.length-space;
    const full=maxW>=(printing?61:86);
    let prev=margin-space;
    for(const [idx,a] of items.entries()){
      const name=a.it.name+(a.it.pack==='cylinder'?' Ø'+a.it.l:'');
      const glyphs=[...name].reduce((n,c)=>n+(/[^\x00-\xff]/.test(c)?1:.56),0);
      const width=full?Math.min(maxW,(printing?48:70)+Math.min(13,glyphs)*(printing?9:12.8)):Math.min(maxW,printing?22:30);
      a.compact=width<(printing?glyphs*9+46:glyphs*12+62);
      const extent=vertical?H:width;
      const center=vertical?a.y*.35+length*.65*(idx+1)/(items.length+1):a.x;
      Object.assign(a,{width,H,extent,full,rail,name,pos:Math.max(prev+space,center-extent/2)});
      prev=a.pos+extent;
    }
    let end=length-margin;
    for(let j=items.length-1;j>=0;j--){
      const a=items[j];a.pos=Math.min(a.pos,end-a.extent);end=a.pos-space;
      a.left=vertical?(rail?w-margin-a.width:margin):a.pos;
      a.top=vertical?a.pos:(rail?h-margin-H:margin);
      const dir=rail?-1:1;
      const x=a.left+(vertical?(rail?0:a.width):a.width/2),y=a.top+(vertical?H/2:(rail?0:H));
      const lead=printing?5:9;
      a.points=vertical?[[x,y],[x+dir*Math.max(lead,Math.abs(a.x-x)*.36),y],[a.x,a.y]]:[[x,y],[x,y+lead*dir],[a.x,a.y-dir*lead],[a.x,a.y]];
    }
  }
}
function figureSetup(fig,i,b,items,c){
  const canvas=fig.querySelector('canvas'),kind=fig.dataset.view;
  const layout={padX:0,padY:0,dpr:2};
  const renderer=new BayScene(canvas,null,layout);
  renderer.data={...b,c,items,front:b.pieces[0]};renderer.clip=b.pieces.length;
  renderer.yaw=kind==='angle'?Math.PI/4:0;
  renderer.pitch=kind==='angle'?.402:kind==='top'?Math.PI/2:0;
  const field=fig.querySelector('.partLabels'),svg=fig.querySelector('svg.leaders');
  let last='';
  function draw(force=false){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w<8||h<8)return false;
    const on=shown||printing,vertical=kind==='angle'&&w>=(printing?410:525);
    const key=[w,h,printing,on,selected].join('/');
    const focus=selected.startsWith(i+'/')&&!printing?Number(selected.split('/')[1]):-1;
    renderer.focus=focus>=0?p=>p.t===focus:null;
    if(!force&&key===last)return field.dataset.hiddenParts==='1';
    layout.dpr=printing?Math.min(2.5,Math.sqrt(150/doc.bins.length)):Math.min(2,Math.max(1.5,window.devicePixelRatio||1));
    layout.padX=on&&vertical?Math.min(printing?109:154,w*.177)+(printing?10:17):w>520?25:10;
    layout.padY=on&&!vertical?(printing?27:w<460?39:45):printing?7:15;
    renderer.paint();
    if(last!==key){
      last=key;
      const allRows=rowsFor(doc,b);
      const result=on?anchors(renderer,allRows).filter((a,j)=>allRows.length<=12||(focus<0?j<12:a.t===focus)):[];
      placeTags(result,w,h,vertical,printing);
      field.dataset.hiddenParts=result.some(p=>p.occluded)?'1':'0';
      svg.setAttribute('viewBox','0 0 '+w+' '+h);
      const lines=[],labels=[];
      for(const p of result){
        const {x,y,t,name,occluded}=p,color=ink(t),key=getKey(i,t);
        const title=digits(t+1)+' '+name+' × '+p.count+(occluded?'（此视角有遮挡）':'');
        const path='M'+p.points.map(q=>q.map(v=>v.toFixed(2)).join(' ')).join(' L');
        const r=printing?2.65:3.8;
        lines.push('<g data-line="'+key+'" stroke-linecap="round" stroke-linejoin="round" fill="none">'+
          '<path d="'+path+'" stroke="white" stroke-width="'+(printing?2.2:3.5)+'" opacity=".88"/>'+
          '<path d="'+path+'" stroke="'+color+'" stroke-width="'+(printing?1:1.45)+'"'+(occluded?' stroke-dasharray="4 3"':'')+'/>'+
          '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+(occluded?'white':color)+'" stroke="'+(occluded?color:'white')+'" stroke-width="1.5"/></g>');
        labels.push('<button class="leaderTag'+(p.full?'':' mini')+(occluded?' covered':'')+'" title="'+esc(title)+'" aria-label="'+esc(title)+'" data-which="'+key+
          '" aria-pressed="false" style="--pigment:'+color+';left:'+p.left+'px;top:'+p.top+'px;width:'+p.width+'px;height:'+p.H+'px">'+chip(t)+
          (p.full?'<span class="partName">'+esc(name)+'</span>'+(p.compact?'':'<small>×'+p.count+'</small>'):'')+'</button>');
      }
      svg.innerHTML=lines.join('');field.innerHTML=labels.join('');
    }
    if(focus>=0){
      const ctx=renderer.ctx;
      ctx.save();ctx.lineWidth=1.45;ctx.setLineDash([4,3]);ctx.strokeStyle=ink(focus);
      for(const f of renderer.faces)if(f.p.t===focus)ctx.stroke(f.path);
      ctx.restore();
    }
    return field.dataset.hiddenParts==='1';
  }
  return {draw,clear(){canvas.width=canvas.height=1;last='';field.replaceChildren();svg.replaceChildren();renderer.faces=[]}};
}
function drawSheet(article,force){
  const i=Number(article.dataset.bin);
  if(!active.has(article)){
    active.set(article,list('[data-view]',article).map(f=>figureSetup(f,i,doc.bins[i],doc.settings.items,doc.settings.c)));
  }
  let covered=false;
  for(const view of active.get(article))if(view.draw(force))covered=true;
  article.querySelector('.hiddenExplanation').hidden=!covered;
  const current=selected.startsWith(i+'/')&&!printing?selected:'';
  article.classList.toggle('highlighted',!!current);
  for(const el of list('[data-which]',article))el.setAttribute('aria-pressed',String(el.dataset.which===current));
  for(const el of list('[data-line],[data-row-key]',article))el.classList.toggle('marked',(el.dataset.line||el.dataset.rowKey)===current);
}
function drawActive(force=false){if(doc)for(const article of active.keys())drawSheet(article,force)}
function redraw(){
  if(!doc||frame)return;
  frame=requestAnimationFrame(()=>{frame=0;drawActive()});
}
function mountSheets(){
  const root=$('sheets'),sheets=list('article',root);
  if(!doc.bins.length)return;
  const renderAll=doc.bins.length<=4||!('IntersectionObserver' in window);
  if(renderAll){for(const a of sheets)drawSheet(a);return}
  // Keep far-away cabinets as lightweight layouts until needed.
  const currentDoc=doc;
  observer=new IntersectionObserver(entries=>{
    if(doc!==currentDoc||printing)return;
    for(const entry of entries){
      const a=entry.target;
      if(entry.isIntersecting)drawSheet(a);
      else if(active.has(a)){for(const f of active.get(a))f.clear();active.delete(a)}
    }
  },{rootMargin:'550px 0px'});
  for(const a of sheets)observer.observe(a);
  drawSheet(sheets[0]);
}
function clearSheets(){
  observer?.disconnect();observer=null;cancelAnimationFrame(frame);frame=0;
  for(const group of active.values())for(const f of group)f.clear();
  active.clear();$('sheets').replaceChildren();
}
function open(snapshot){
  clearSheets();
  sourceY=window.scrollY;sourceFocus=document.activeElement;
  doc=snapshot;selected='';shown=true;
  const {settings:{c,mode},bins,savedAt}=doc,{count,weight}=stats(doc);
  $('tags').setAttribute('aria-pressed','true');
  $('ovTitle').textContent=doc.name;
  $('ovInfo').textContent=[names[mode],c.id==='custom'?'自定义':c.id,bins.length+' 柜',num(count)+' 件',num(weight)+' kg'].join('  ·  ');
  $('saveHere').hidden=!!doc.sourceId;$('editSaved').hidden=!doc.sourceId;
  $('statusHere').textContent=doc.sourceId?'保存于 '+dateLabel(savedAt):'当前方案';
  $('missing').hidden=!doc.missing?.length;
  $('missing').textContent=doc.missing?.length?'原方案未装入 '+doc.missing.join('、'):'';
  $('printPlan').disabled=!bins.length;
  $('jumpLabel').hidden=bins.length<2;
  $('jumpBin').innerHTML=bins.length>1?bins.map((b,i)=>'<option value="'+i+'">第 '+(i+1)+' 柜 · '+b.pieces.length+' 件</option>').join(''):'';
  $('sheets').innerHTML=bins.map((b,i)=>makeSheet(doc,b,i)).join('');
  $('workHeader').hidden=$('workMain').hidden=true;$('overview').hidden=false;
  document.title=doc.name+' · 计划全览';
  window.scrollTo(0,0);$('ovTitle').focus({preventScroll:true});
  if(bins.length)mountSheets();
}
function back(){
  if(!doc)return;
  clearSheets();doc=null;selected='';$('overview').hidden=true;
  $('workHeader').hidden=$('workMain').hidden=false;document.title='3D 装柜 · 外贸工作台';
  window.scrollTo(0,sourceY);sourceFocus?.focus({preventScroll:true});
}
$('returnWork').onclick=back;
$('jumpBin').onchange=ev=>{
  const article=$('sheets').children[Number(ev.target.value)];
  if(!article)return;
  drawSheet(article);article.scrollIntoView({block:'start'});
};
$('sheets').onclick=ev=>{
  const replay=ev.target.closest('[data-replay]');
  if(replay){showReplay(Number(replay.dataset.replay));return}
  const pick=ev.target.closest('[data-which]');
  if(!pick)return;
  selected=pick.dataset.which===selected?'':pick.dataset.which;
  drawActive(true);
};
$('tags').onclick=()=>{
  shown=!shown;selected='';$('tags').setAttribute('aria-pressed',String(shown));drawActive(true);
};
document.addEventListener('keydown',ev=>{
  if(!doc||ev.key!=='Escape'||document.querySelector('dialog[open]'))return;
  ev.preventDefault();
  if(selected){selected='';drawActive(true)}else back();
});
window.addEventListener('resize',redraw);
function beforePrint(){
  if(!doc||printing||!doc.bins.length)return;
  printing=true;$('overview').classList.add('forPrint');
  for(const a of $('sheets').children)drawSheet(a,true);
}
function afterPrint(){
  if(!printing)return;
  printing=false;$('overview').classList.remove('forPrint');
  if(!doc)return;
  clearSheets();$('sheets').innerHTML=doc.bins.map((b,i)=>makeSheet(doc,b,i)).join('');if(doc.bins.length)mountSheets();
}
window.addEventListener('beforeprint',beforePrint);
window.addEventListener('afterprint',afterPrint);
$('printPlan').onclick=()=>window.print();
// Replay persisted coordinates in their saved sequence, without calling the solver.
let viewer,playId;
const slider=$('replayRange');
function stopReplay(){
  clearInterval(playId);playId=0;$('replayGo').innerHTML=icon('play');
}
function seek(n){
  const end=viewer.data.pieces.length;
  n=Math.min(end,Math.max(0,n));
  slider.value=n;slider.style.setProperty('--p',100*n/(end||1)+'%');
  $('replayCount').textContent=n+' / '+end+' 件';
  $('replayDistance').textContent=lengthText(viewer.data.progress[n].spare);
  $('replayPrev').disabled=!n;$('replayNext').disabled=n===end;
  viewer.show(n);
  if(n===end)stopReplay();
}
function showReplay(i){
  const b=doc.bins[i],{c,items}=doc.settings;
  if(!viewer)viewer=new BayScene($('replayCanvas'),$('replayTip'));
  const progress=[{end:0,front:null,spare:c.l}];
  for(const p of b.pieces){
    const prev=progress.at(-1),end=Math.max(prev.end,p.x+p.l);
    progress.push({end,front:end>prev.end?p:prev.front,spare:Math.max(0,c.l-end)});
  }
  $('replayTitle').textContent='第 '+(i+1)+' 柜 · '+(doc.sourceId?'按保存位置回放':'装载回放');
  $('snapshotView').showModal();slider.max=b.pieces.length;
  viewer.setData({c,items,pieces:b.pieces,progress,legacy:doc.legacy});
  viewer.camera('orbit');seek(b.pieces.length);
}
$('replayHome').onclick=()=>viewer.camera('orbit');
slider.oninput=()=>{stopReplay();seek(Number(slider.value))};
$('replayPrev').onclick=()=>{stopReplay();seek(viewer.clip-1)};
$('replayNext').onclick=()=>{stopReplay();seek(viewer.clip+1)};
$('replayGo').onclick=()=>{
  if(playId){stopReplay();return}
  if(+slider.value===+slider.max)seek(0);
  $('replayGo').innerHTML=icon('pause');
  playId=setInterval(()=>seek(viewer.clip+1),Math.max(105,Math.min(500,11700/(+slider.max||1))));
};
$('snapshotView').onclose=()=>{stopReplay();viewer.stopTip();viewer.data=null;viewer.faces=[]};
$('saveHere').onclick=()=>api.onSave(doc);
$('editSaved').onclick=()=>{
  $('replaceFail').textContent='';
  $('replaceNote').textContent='将替换当前未保存的清单和关联单据，另存时会新增记录。'+
    (doc.legacy?'历史方案按普通装柜重新计算，默认关闭叠放。请逐项核实承重与叠放要求。':'将按保存的货物和参数重新计算。');
  $('replaceDialog').showModal();
};
$('loadSaved').onclick=()=>{
  try{
    const next=structuredClone(doc.settings);
    if(doc.legacy)next.mode='normal';
    api.onLoad(next,doc.link);
    $('replaceDialog').close();back();window.scrollTo(0,0);
  }catch(err){$('replaceFail').textContent=err.message}
};
return {open,back,redraw,stopReplay,rename(name,time){
  if(!doc)return;
  doc.name=name;
  $('ovTitle').textContent=name;document.title=name+' · 计划全览';
  $('statusHere').textContent='已保存 · '+dateLabel(time);
  for(const head of list('.printHeading b'))head.textContent=name;
}};
}
