(function(){
'use strict';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const compact=v=>Math.abs(v)>=1e8?+(v/1e8).toFixed(1)+'亿':Math.abs(v)>=10000?+(v/10000).toFixed(1)+'万':Number(v.toFixed(1)).toLocaleString('zh-CN');
const cash=v=>'¥'+Number(v).toLocaleString('zh-CN',{maximumFractionDigits:2});
const num=v=>Number.isFinite(+v)?+v:0,percent=(a,b)=>b?+(a*100/b).toFixed(1)+'%':'—';
const palette=['var(--vz-primary)','var(--vz-teal)','var(--vz-violet)','var(--vz-gold)','var(--vz-blue)','var(--vz-clay)','var(--vz-lime)','#939db0','#ad6179','#8c7559','#547983','#a0a7b0'];
function tone(i){return palette[i%palette.length]}
const stages={'新询盘':0,'已报价':3,'等回复':2,'谈判中':1,'跟进中':1,'生产中':0,'待发货':4,'已发货':2,'待收尾款':3,'已收款':1,'暂缓':7,'无效':11,'无效/输单':11,'输单':11};
function stage(label){
 return ['成交','已完成'].includes(label)?'var(--vz-success)':tone(stages[label]??7);
}
const nice=n=>{
 const magnitude=10**Math.floor(Math.log10(n||1));
 return ([1,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*magnitude>=n)||10)*magnitude;
};
const dot=color=>`<i class="vz-key" style="--shade:${color}"></i>`;
const stat=(label,value,color)=>`<span class="vz-stat">${color?dot(color):''}<span>${esc(label)}</span><b>${esc(value)}</b></span>`;
function timeline(rows,opts={}){
 if(!rows.length)return '<div class="vz-empty">所选时段暂无记录</div>';
 const {type='bars',title='按月统计',money=false,interactive=false,selected='',unit='条',series='询盘',comparison='',targetReady=true,showAvg=false}=opts;
 const hasTarget=comparison==='目标',line=type==='line',stacked=type==='stack',inquiry=type==='inquiry';
 const high=Math.max(0,...rows.flatMap(r=>[num(r.value),num(r.target)])),max=money?nice(high||1):5*Math.max(1,Math.ceil(nice((high||1)/5)));
 const count=rows.length,peak=rows.reduce((a,b)=>b.value>a.value?b:a);
 const mean=rows.reduce((s,r)=>s+num(r.value),0)/count;
 const fallback=rows.find(r=>r.k===selected)||(peak.value?peak:rows[count-1]);
 const valueLabel=n=>money?cash(n):String(n);
 const tickLabel=n=>money?compact(n):Math.round(n);
 const axis=Array.from({length:6},(_,i)=>`<span style="bottom:${i*20}%"><em>${tickLabel(max*i/5)}</em></span>`).join('');
 const pct=n=>Math.max(0,Math.min(100,num(n)/max*100));
 const position=(r,i,key)=>`${100*(i+.5)/count},${100-pct(r[key])}`;
 // Only paths use normalized coordinates. Text, markers and hit targets stay in CSS pixels.
 const path=(key,cls,fill)=>{
   const list=rows.map((r,i)=>r[key]==null?null:position(r,i,key));
   const parts=list.map(a=>a||'').join(' ').trim().split(/ {2,}/).filter(Boolean);
   return parts.map(points=>{
     const p=points.split(' '),from=p[0].split(',')[0],to=p.at(-1).split(',')[0];
     return `${fill?`<polygon class="vz-area" points="${from},100 ${points} ${to},100"/>`:''}<polyline vector-effect="non-scaling-stroke" class="${cls}" points="${points}"/>`;
   }).join('');
 };
 const overlay=line||hasTarget||showAvg?`<svg class="vz-paths" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${line?path('value','vz-curve',true):''}${hasTarget&&targetReady&&rows.some(r=>r.target>0)?path('target','vz-guide',false):''}${showAvg&&count>1?`<line vector-effect="non-scaling-stroke" class="vz-average" x1="0" x2="100" y1="${100-pct(mean)}" y2="${100-pct(mean)}"/>`:''}</svg>`:'';
 const start=rows[0].k,end=rows.at(-1).k;
 const period=k=>k.slice(0,4)+'年'+Number(k.slice(5))+'月';
 const interval=start===end?period(start):period(start)+' – '+(start.slice(0,4)===end.slice(0,4)?Number(end.slice(5))+'月':period(end));
 const read=r=>{
   const amount=r.value==null?'—':valueLabel(r.value);
   const title=r.k===selected&&interactive?'已选':r===peak&&peak.value&&!hasTarget?'峰值':'';
   const label=count>12?period(r.k):Number(r.k.slice(5))+'月';
   return `<span class="vz-when">${label}${title?' '+title:''}</span>${stat(series,amount,stacked?null:'var(--vz-primary)')}${inquiry?stat('成交',r.w,'var(--vz-success)')+stat('成交率',percent(r.w,r.value)):''}${hasTarget?stat('目标',!targetReady?'读取中':r.target>0?cash(r.target):'未设置','var(--vz-target)')+stat('完成率',r.value==null||!targetReady?'—':percent(r.value,r.target))+(r.value!=null&&targetReady&&r.target>0?stat(r.value>=r.target?'超出':'差额',cash(Math.abs(r.value-r.target))):''):''}${showAvg&&count>1?stat('月均',money?cash(Math.round(mean)):+mean.toFixed(1),'var(--vz-low)'):''}`;
 };
 const bars=rows.map(r=>{
  const n=num(r.value),m=Number(r.k.slice(5)),chosen=r.k===selected;
  const aria=period(r.k)+'，'+series+(r.value==null?'暂无':valueLabel(n)+(money?'':unit))+(inquiry?'，成交'+r.w+'条，成交率'+percent(r.w,n):'')+(hasTarget?'，目标'+(targetReady&&r.target?cash(r.target):'—'):'');
  const segs=stacked?r.segs.map(s=>`<i class="vz-segment" style="height:${s.value/n*100}%;background:${s.color}" title="${esc(s.name)} ${cash(s.value)}"></i>`).join(''):'';
  const met=hasTarget&&targetReady&&r.target>0&&n>=r.target;
  const caption=hasTarget?perfAxisMoney(n):tickLabel(n);
  const tag=interactive?'button':'div';
  const data=interactive?(inquiry?'data-isb-month':'data-perf-month'):'data-value-month';
  return `<${tag} ${interactive?'type="button" aria-pressed="'+chosen+'"':'tabindex="0" role="img"'} class="vz-cell${met?' vz-met':''}${r===fallback?' vz-current':''}" ${data}="${esc(r.k)}" data-period-key="${esc(r.k)}" aria-label="${esc(aria)}${met?'，已达标':''}" style="--height:${pct(n)}%">
    ${r.value==null?'':`<span class="vz-bar">${met&&!line?'<span class="vz-check" aria-hidden="true">✓</span>':''}${segs}${inquiry&&r.w?`<i class="vz-hit" style="height:${r.w/n*100}%"></i>`:''}</span>${(n||line||hasTarget)?`<span aria-hidden="true" class="vz-caption${hasTarget?" perf-bar-value":""}" ${!n&&!line?"hidden":""}>${caption}</span>`:''}${line?'<i class="vz-point"></i>':''}`}
    <span class="vz-x">${m}<span>月</span>${count>12&&(m===1||r===rows[0])?'<small>'+esc(r.k.slice(0,4))+'</small>':''}</span><template>${read(r)}</template>
  </${tag}>`;
 }).join('');
 return `<div class="vz-time vz-${type}${count>12?' vz-long':''}${money?' vz-money':''}" role="group" aria-label="${esc(title)}" data-default="${esc(fallback.k)}">
   <div class="vz-head"><div class="vz-read">${read(fallback)}</div><span class="vz-range">${esc(interval)}${hasTarget?(line?' · 虚线为累计目标':' · 虚线为目标，✓ 表示达标'):interactive?' · 点击月份筛选':''}</span></div>
   <div class="vz-window"><div class="vz-plot" style="--slots:${count};--cols:${Math.max(count,1)}"><div class="vz-guides" aria-hidden="true">${axis}</div>${overlay}${bars}</div></div>
 </div>`;
}
function highlight(host,cell){
 if(!host)return;
 const current=cell||host.querySelector('[data-period-key="'+host.dataset.default+'"]');
 if(!current)return;
 host.querySelector('.vz-current')?.classList.remove('vz-current');
 current.classList.add('vz-current');
 host.querySelector('.vz-read').replaceChildren(current.querySelector('template').content.cloneNode(true));
}
for(const name of ['pointerover','focusin'])document.addEventListener(name,e=>{
 const cell=e.target.closest?.('.vz-cell');
 if(cell&&!cell.classList.contains('vz-current'))highlight(cell.closest('.vz-time'),cell);
});
for(const name of ['pointerout','focusout'])document.addEventListener(name,e=>{
 const host=e.target.closest?.('.vz-time');
 if(!host||host.contains(e.relatedTarget))return;
 const focus=name==='pointerout'&&host.contains(document.activeElement)?document.activeElement.closest('.vz-cell'):null;
 highlight(host,focus);
});
document.addEventListener('keydown',e=>{
 const el=e.target.closest?.('.vz-cell');if(!el)return;
 const all=[...el.parentElement.querySelectorAll('.vz-cell')],i=all.indexOf(el);
 const to=({ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:all.length-1})[e.key];
 if(typeof to==='number'){e.preventDefault();all[Math.max(0,Math.min(all.length-1,to))].focus();}
});
function rank(rows,options={}){
 const {total=rows.reduce((n,r)=>n+r.n,0),attr='',selected='',fixed=false,hideShare=false}=options;
 const max=fixed?total:Math.max(0,...rows.map(r=>r.n));
 return `<div class="vz-ranks">${rows.map((r,i)=>{
   const tag=attr?'button':'div',active=r.key===selected&&!!selected;
   return `<${tag} class="vz-rank" ${attr?`type="button" ${attr}="${esc(r.key)}" aria-pressed="${active}"`:''}>
    <span class="vz-name" title="${esc(r.name)}">${esc(r.name)}</span>
    <span class="vz-rail"><i style="width:${max>0?Math.max(0,Math.min(100,r.n/max*100)):0}%;background:${r.color||'var(--vz-primary)'}"></i></span>
    <strong>${esc(r.text??r.n)}</strong>${hideShare?'':`<span class="vz-pct">${esc(r.extra??percent(r.n,total))}</span>`}</${tag}>`;
 }).join('')}</div>`;
}
function distribution(rows,label,extraClass=''){
 const total=rows.reduce((s,r)=>s+r.count,0);
 return `<div class="vz-dist ${esc(extraClass)}"><div class="vz-total"><b>${total}</b> ${esc(label)}</div>${rank(rows.map(r=>({name:r.status,n:r.count,color:stage(r.status),text:r.count+" "+label[0],extra:total?(r.count*100/total).toFixed(1)+"%":"—"})))}</div>`;
}
function finance(byClient){
 const list=Object.entries(byClient).sort((a,b)=>b[1]-a[1]);
 if(!list.length)return '<div class="vz-empty">暂无应收未收</div>';
 const total=list.reduce((s,[,n])=>s+n,0);
 return `<div class="vz-fin"><div class="vz-fin-h">${stat('客户',list.length)}${stat('未收合计',cash(total))}${total>0?stat('前三家占比',percent(list.slice(0,3).reduce((n,[,v])=>n+v,0),total)):''}</div>
  ${rank(list.map(([name,n])=>({name,n,text:cash(n)})))}</div>`;
}
function share(data,fmt,center,attr){
 const rows=data.filter(r=>r.now>0).sort((a,b)=>b.now-a.now);
 if(!rows.length)return '';
 const total=rows.reduce((s,r)=>s+r.value,0);
 let acc=0;
 const parts=rows.map((r,i)=>{
   const gap=rows.length>1?Math.min(.5,r.now/6):0;
   const arc=`<circle cx="64" cy="64" r="53" pathLength="100" data-slice="${i}" stroke="${r.color}" stroke-dasharray="${Math.max(0,r.now-gap)} 100" stroke-dashoffset="${-acc}" ${attr?`${attr}="${esc(r.name)}"`:''}><title>${esc(r.name)} ${esc(fmt(r.value))} · ${r.now.toFixed(1)}%</title></circle>`;
   acc+=r.now;return arc;
 }).join('');
 return `<div class="vz-share"><div class="vz-ring"><svg viewBox="0 0 128 128" role="img" aria-label="${esc(center)}占比环形图"><g transform="rotate(-90 64 64)">${parts}</g></svg><div class="vz-centre"><b>${esc(fmt(total))}</b><span>${esc(center)}</span></div></div>
  <div class="vz-parts"><div class="vz-colhead"><span>类别</span><span>${fmt(total).includes('¥')?'成交额':'订单数'}</span><span>占比</span><abbr title="较对照期的占比变化，单位为百分点">变化</abbr></div>${rows.map((r,i)=>{
    const d=r.before==null?null:r.now-r.before;
    return `<button type="button" data-slice="${i}" ${attr}="${esc(r.name)}"><span>${dot(r.color)}${esc(r.name)}</span><b>${esc(fmt(r.value))}</b><span>${r.now.toFixed(1)}%</span><small title="占比较对照期的百分点变化" class="${d>.05?'vz-up':d<-.05?'vz-down':''}">${d==null?'—':Math.abs(d)<.05?'持平':(d>=.05?'+':'')+d.toFixed(1)}</small></button>`;
  }).join('')}</div></div>`;
}
for(const name of ['pointerover','focusin','pointerout','focusout'])document.addEventListener(name,e=>{
 const part=e.target.closest?.('[data-slice]'),host=part?.closest('.vz-share');if(!host)return;
 const on=name==='focusin'||name==='pointerover';
 host.querySelectorAll('[data-slice]').forEach(q=>q.classList.toggle('vz-lit',on&&q.dataset.slice===part.dataset.slice));
});
window.CrmViz={timeline,rank,stage,tone,stat,distribution,finance,share,cash,compact,percent};
})();
