// Inquiry-analysis components follow prototype/inqstats.html. All records are
// derived afresh from the authenticated CRM store; source records stay intact.
// Country aliases come from the supplied inquiry-analysis prototype.
const isbCountryAliases=new Map(Object.entries({'Poland':'波兰','Australia':'澳大利亚','India':'印度','Belarus':'白俄罗斯','Malaysia':'马来西亚','Thailand':'泰国','Algeria':'阿尔及利亚','Bangladesh':'孟加拉国','Paraguay':'巴拉圭','Spain':'西班牙','Nigeria':'尼日利亚','Maldives':'马尔代夫','Mexico':'墨西哥','Jamaica':'牙买加','Russia':'俄罗斯','Israel':'以色列','Indonesia':'印度尼西亚','Republic of Korea':'韩国','Korea':'韩国','South Korea':'韩国','Vietnam':'越南','Morocco':'摩洛哥','Philippines':'菲律宾','Unknown':'未填','':'未填'}).map(([alias,name])=>[alias.toLowerCase(),name]));
function isbCountryLabel(country) {
 const value=String(country||'').normalize('NFKC').trim();
 return isbCountryAliases.get(value.toLowerCase())||value||'未填';
}

(() => {
 const host=document.getElementById('view-inqstats');
 const $=selector=>host.querySelector(selector),$$=selector=>[...host.querySelectorAll(selector)];
 const fmtCNY=n=>n==null?'待核对':fmtMoney(n),fmtW=n=>Math.abs(n)>=10000?(n/10000).toFixed(1)+'万':Math.round(n).toLocaleString('zh-CN');
 const pct=(a,b,d=0)=>b?(a/b*100).toFixed(d)+'%':'—';
 const ic=name=>'<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">'+(name==='sort'?'<path d="m8 8 4-4 4 4M12 4v16m-4-4 4 4 4-4"/>':'<circle cx="12" cy="12" r="9"/><path d="M12 10v7M12 7v1"/>')+'</svg>';
 const ftwToast=message=>toast(message);
 let ALL=[],TODAY=todayStr();
  /* ---- Normalisation (display-level; data unchanged) ---- */
  var CN={'Poland':'波兰','Australia':'澳大利亚','India':'印度','Belarus':'白俄罗斯','Malaysia':'马来西亚','Thailand':'泰国','Algeria':'阿尔及利亚','Bangladesh':'孟加拉国','Paraguay':'巴拉圭','Spain':'西班牙','Nigeria':'尼日利亚','Maldives':'马尔代夫','Mexico':'墨西哥','Jamaica':'牙买加','Russia':'俄罗斯','Israel':'以色列','Indonesia':'印度尼西亚','Republic of Korea':'韩国','Korea':'韩国','Vietnam':'越南','Morocco':'摩洛哥','Philippines':'菲律宾','Unknown':'未填','':'未填'};
  var STG={'新询盘':{k:'new',c:'#2F5BD3'},'已报价':{k:'quote',c:'#C68A12'},'等回复':{k:'wait',c:'#6A4BB8'},'谈判中':{k:'neg',c:'#0B8A97'},'成交':{k:'won',c:'#1B7A4B'},'暂缓':{k:'lost',c:'#9AA0B2'},'无效':{k:'lost',c:'#C3C7D1'},'输单':{k:'lost',c:'#B5BAC7'}};
  var ORDER=['新询盘','已报价','等回复','谈判中','成交','暂缓','无效','输单'];
  var ACTIVE=['新询盘','已报价','等回复','谈判中'],CLOSED=['暂缓','无效','输单'];
  var aliasCount={},merged=[];
  function refreshRecords(){
    TODAY=todayStr();aliasCount={};
    ALL=(window.getAllInquiries?.()||[]).map(raw=>{
      const amount=Number(raw.expectedAmount),q={id:raw.id,c:raw.clientName||raw.contactName||'未填客户',p:raw.product||'',k:raw.country||'',kc:isbCountryLabel(raw.country),srcN:raw.source||'未填',d:raw.receivedAt||'',o:orderOwnerKey(raw),ownerLabel:clientOwnerLabel(raw),s:raw.status||'新询盘',nf:raw.nextFollowAt||'',a:Number.isFinite(amount)&&amount>0?amount:null,cur:raw.currency||'CNY'};
      if(!STG[q.s]){STG[q.s]={k:'lost',c:'#9aa0b2'};ORDER.push(q.s);}
      q.cny=q.a==null?null:q.cur==='CNY'?q.a:toCNY(q.a,q.cur);
      q.iss=[];
      if(!analyticsValidDate(q.d))q.iss.push('收到日期缺失或无效');
      if(!raw.owner)q.iss.push('未分配负责人');
      if(q.s==='成交'&&q.a==null)q.iss.push('成交金额缺失');
      if(q.a!=null&&q.cny==null)q.iss.push('汇率待核对');
      if(q.nf&&q.nf<TODAY&&ACTIVE.includes(q.s)){q.iss.push('跟进逾期');q.late=Math.round((Date.parse(TODAY+'T00:00:00Z')-Date.parse(q.nf+'T00:00:00Z'))/86400000);}
      if(q.kc!==q.k&&q.k)(aliasCount[q.kc]=aliasCount[q.kc]||{})[q.k]=1;
      return q;
    });
    merged=Object.keys(aliasCount).filter(c=>c!=='未填'&&(ALL.some(q=>q.k===c)||Object.keys(aliasCount[c]).length>1));
  }
  function ownerLabel(key){return ALL.find(q=>q.o===key)?.ownerLabel||'未分配';}

  /* ---- Filters ---- */
  var F={o:'',y:'',m:'',src:'',k:'',s:''};
  function uniq(f){var m={};ALL.forEach(function(q){var v=f(q);m[v]=(m[v]||0)+1});return Object.keys(m).sort(function(a,b){return m[b]-m[a]}).map(function(k){return [k,m[k]]})}
  function fillSel(id,label,opts){$(id).innerHTML='<option value="">'+label+'</option>'+opts.map(function(o){return '<option value="'+esc(o[0])+'">'+esc(o[1]||o[0])+'</option>'}).join('')}
  function fillOptions(){
  fillSel('#isbOwnerFilter','全部负责人',uniq(function(q){return q.o}).map(function(x){return [x[0],ownerLabel(x[0])+'（'+x[1]+'）']}));
  fillSel('#isbYearFilter','全部年份',[...new Set([String(new Date().getFullYear()-1),String(new Date().getFullYear()),...(F.y?[F.y]:[]),...ALL.map(q=>q.d.slice(0,4)).filter(y=>/^\d{4}$/.test(y))])].sort().reverse().map(y=>[y,y+' 年']));
  fillSel('#isbMonthFilter','全部月份',Array.from({length:12},function(_,i){return [String(i+1).padStart(2,'0'),(i+1)+' 月']}));
  fillSel('#isbSourceFilter','全部来源',uniq(function(q){return q.srcN}).map(function(x){return [x[0],x[0]+'（'+x[1]+'）']}));
  fillSel('#isbCountryFilter','全部国家',uniq(function(q){return q.kc}).map(function(x){return [x[0],x[0]+'（'+x[1]+'）']}));
  fillSel('#isbStatusFilter','全部状态',ORDER.filter(function(s){return ALL.some(function(q){return q.s===s})}).map(function(s){return [s,s]}));
  }
  var SEL={o:'#isbOwnerFilter',y:'#isbYearFilter',m:'#isbMonthFilter',src:'#isbSourceFilter',k:'#isbCountryFilter',s:'#isbStatusFilter'};
  Object.keys(SEL).forEach(function(k){$(SEL[k]).addEventListener('change',function(e){F[k]=e.target.value;page=1;render()})});
  $('#isbReset').addEventListener('click',function(){Object.keys(F).forEach(function(k){F[k]=''});page=1;render();$('#isbOwnerFilter').focus()});
  function setF(k,v){F[k]=F[k]===v?'':v;page=1;render()}
  function match(q,skip){
    return (skip==='o'||!F.o||q.o===F.o)&&(skip==='y'||!F.y||q.d.slice(0,4)===F.y)&&(skip==='m'||!F.m||q.d.slice(5,7)===F.m)&&
      (skip==='src'||!F.src||q.srcN===F.src)&&(skip==='k'||!F.k||q.kc===F.k)&&(skip==='s'||!F.s||F.s.split('|').indexOf(q.s)>-1);
  }

  var state='ok',page=1,PER=12,sortK='flag',sortDir=-1,srcSort='n',ctryAll=false,dq='';
  function cnt(a,f){return a.filter(f).length}
  function sumCNY(a){return a.reduce(function(s,q){return s+(q.cny||0)},0)}

  function render(){
    Object.keys(SEL).forEach(function(k){$(SEL[k]).value=F[k];$(SEL[k]).classList.toggle('on',!!F[k])});
    $('#isbReset').hidden=!Object.keys(F).some(function(k){return F[k]});
    var R=ALL.filter(function(q){return match(q)});
    $('#isbCount').textContent=R.length;$('#isbVisibleTotal').textContent=ALL.length;
    kpis(R);flow(R);notes(R);months();stages(R);sources();owners();countries();detail(R);
  }

  function kpis(R){
    var act=cnt(R,function(q){return ACTIVE.indexOf(q.s)>-1}),won=cnt(R,function(q){return q.s==='成交'}),late=cnt(R,function(q){return q.iss.indexOf('跟进逾期')>-1}),iss=cnt(R,function(q){return q.iss.length}),closed=cnt(R,function(q){return CLOSED.indexOf(q.s)>-1});
    var K=[
      {id:'isbMonth',k:'筛选询盘',v:R.length,u:'条',d:'可见总数 '+ALL.length},
      {id:'isbPending',k:'推进中',v:act,u:'条',d:'预计 '+fmtW(sumCNY(R.filter(function(q){return ACTIVE.indexOf(q.s)>-1})))+'元'},
      {id:'isbWon',k:'成交',v:won,u:'条',d:'成交率 '+pct(won,R.length,0)},
      {id:'isbFollow',k:'跟进逾期',v:late,u:'条',d:late?'最久逾期 '+Math.max.apply(null,R.filter(function(q){return q.late}).map(function(q){return q.late}))+' 天':'没有逾期',alert:late>0,act:'flag'},
      {id:'isbTotal',k:'数据待完善',v:cnt(R,function(q){return q.iss.some(i=>i!=='跟进逾期')}),u:'条',d:'未分配负责人等 · 已关闭 '+closed+' 条'}
    ];
    $('#isbKpis').innerHTML=K.map(function(k){return '<'+(k.act?'button':'div')+' class="kpi'+(k.alert?' alert':'')+'"'+(k.act?' data-act="'+k.act+'"':'')+'><span class="k">'+k.k+(k.alert?' <span class="flag">需处理</span>':'')+'</span><span class="v num"><span id="'+k.id+'">'+k.v+'</span><small>'+k.u+'</small></span><span class="d">'+k.d+'</span></'+(k.act?'button':'div')+'>'}).join('');
    var b=$('#isbKpis [data-act=flag]');if(b)b.addEventListener('click',function(){sortK='flag';sortDir=-1;page=1;detail(ALL.filter(function(q){return match(q)}));document.getElementById('inqstats-dh').scrollIntoView({behavior:'smooth',block:'start'})});
  }

  function flow(R){
    var act=R.filter(function(q){return ACTIVE.indexOf(q.s)>-1}),won=R.filter(function(q){return q.s==='成交'}),cl=R.filter(function(q){return CLOSED.indexOf(q.s)>-1});
    $('#isbGroups').innerHTML='<div><span>推进中</span><b class="num">'+act.length+'<small>'+fmtW(sumCNY(act))+'元</small></b></div><div><span>已成交</span><b class="num">'+won.length+'<small>'+fmtW(sumCNY(won))+'元</small></b></div><div><span>已关闭（暂缓 / 无效）</span><b class="num">'+cl.length+'<small>条</small></b></div>';
    var stg=ORDER.map(function(s){return {s:s,n:cnt(R,function(q){return q.s===s}),a:sumCNY(R.filter(function(q){return q.s===s}))}}).filter(function(x){return x.n});
    var river=$('#flowStageRiver');river.classList.toggle('dim',!!F.s);
    river.innerHTML=stg.length?stg.map(function(x){return '<button style="flex:'+x.n+';background:'+STG[x.s].c+'" class="'+(F.s===x.s?'on':'')+'" aria-pressed="'+(F.s===x.s)+'" aria-label="'+x.s+' '+x.n+' 条" data-s="'+x.s+'" data-flow-stage="'+x.s+'" title="'+x.s+' '+x.n+' 条"><b>'+x.n+'</b><span>'+x.s+'</span></button>'}).join(''):'<div class="empty" style="padding:10px;flex:1">没有符合条件的询盘</div>';
    $('#isbStageLegend').innerHTML=stg.map(function(x){return '<span><i style="background:'+STG[x.s].c+'"></i>'+x.s+' '+x.n+(x.a?'<span class="amt">'+fmtW(x.a)+'</span>':'')+'</span>'}).join('');
    river.onclick=function(e){var b=e.target.closest('button');if(b)setF('s',b.dataset.s)};
  }

  function notes(R){
    var N=[],n=R.length;
    if(!n){$('#flowInquiryInsights').innerHTML='<li><span class="n">!</span><span>当前筛选下没有询盘，试试 <button data-reset>清除筛选</button>。</span></li>';bindNotes();return}
    var src=uniqR(R,function(q){return q.srcN});
    if(src.length){var s=src[0],sw=cnt(R,function(q){return q.srcN===s[0]&&q.s==='成交'});N.push('<b>'+esc(s[0])+'</b> 带来 <b class="num">'+Math.round(s[1]/n*100)+'%</b> 的询盘（'+s[1]+' 条），成交率 '+pct(sw,s[1],0)+(src.length>1?'；其余来源合计 '+(n-s[1])+' 条，样本太少暂不比较。':'。'))}
    var mm=uniqR(R,function(q){return q.d.slice(0,7)});
    if(mm.length>1){var top=mm[0],rest=(n-top[1])/(mm.length-1);N.push('<b>'+top[0].replace('-',' 年 ')+' 月</b> 收到 '+top[1]+' 条，约为其他月份平均的 <b class="num">'+(top[1]/rest).toFixed(1)+' 倍</b>，<button data-m="'+top[0]+'">只看这个月</button>。')}
    var ac=ACTIVE.slice(1).map(function(s){return [s,cnt(R,function(q){return q.s===s}),sumCNY(R.filter(function(q){return q.s===s}))]}).sort(function(a,b){return b[1]-a[1]});
    if(ac[0]&&ac[0][1])N.push('最大的卡点是 <b>'+ac[0][0]+'</b>：'+ac[0][1]+' 条、预计 '+fmtW(ac[0][2])+'元在等客户，<button data-s="'+ac[0][0]+'">查看这些询盘</button>。');
    var late=R.filter(function(q){return q.late});
    if(late.length)N.push('<b class="num">'+late.length+'</b> 条询盘的下次跟进日已过期，最早的停在 '+late.map(function(q){return q.nf}).sort()[0]+'，<button data-flag>优先处理</button>。');
    if(merged.length&&!F.k)N.push('国家名称中英文混写，已在本页合并显示（如 '+merged.slice(0,3).join('、')+'），原数据未改动。');
    $('#flowInquiryInsights').innerHTML=N.slice(0,4).map(function(t,i){return '<li><span class="n">'+(i+1)+'</span><span>'+t+'</span></li>'}).join('');
    bindNotes();
  }
  function bindNotes(){
    $('#flowInquiryInsights').onclick=function(e){var b=e.target.closest('button');if(!b)return;
      if(b.dataset.m){F.y=b.dataset.m.slice(0,4);F.m=b.dataset.m.slice(5,7);page=1;render()}
      else if(b.dataset.s){setF('s',b.dataset.s)}
      else if(b.hasAttribute('data-flag')){sortK='flag';sortDir=-1;page=1;render();document.getElementById('inqstats-dh').scrollIntoView({behavior:'smooth'})}
      else if(b.hasAttribute('data-reset')){$('#isbReset').click()}};
  }
  function uniqR(R,f){var m={};R.forEach(function(q){var v=f(q);if(v)m[v]=(m[v]||0)+1});return Object.keys(m).map(function(k){return [k,m[k]]}).sort(function(a,b){return b[1]-a[1]})}

  function months(){
    var R=ALL.filter(function(q){return match(q,'m')});
    var keys=[];var begin=new Date(new Date().getFullYear(),new Date().getMonth()-11,1),y0=F.y?+F.y:begin.getFullYear(),m0=F.y?1:begin.getMonth()+1,cnt=12;
    for(var i=0;i<cnt;i++){var y=y0+Math.floor((m0-1+i)/12),m=(m0-1+i)%12+1;keys.push(y+'-'+String(m).padStart(2,'0'))}
    var data=keys.map(function(k){var a=R.filter(function(q){return q.d.slice(0,7)===k});return {k:k,n:a.length,w:a.filter(function(q){return q.s==='成交'}).length}});
    var max=Math.max(5,Math.ceil(Math.max.apply(null,data.map(function(d){return d.n}))/10)*10);
    var W=720,H=230,pl=28,pb=34,pt=18,bw=(W-pl)/data.length,g='';
    for(var v=0;v<=max;v+=max/5){var y=pt+(H-pt-pb)*(1-v/max);g+='<line class="gl" x1="'+pl+'" x2="'+W+'" y1="'+y+'" y2="'+y+'"/><text class="ax" x="'+(pl-6)+'" y="'+(y+4)+'" text-anchor="end">'+v+'</text>'}
    var cols=data.map(function(d,i){var x=pl+i*bw,h1=(H-pt-pb)*d.n/max,h2=(H-pt-pb)*d.w/max,w=bw*.5,x0=x+bw*.25,sel=F.m&&d.k.slice(5,7)===F.m&&(!F.y||d.k.slice(0,4)===F.y);
      return '<g class="col'+(sel?' sel':'')+'" tabindex="0" role="button" aria-pressed="'+sel+'" aria-label="'+d.k+'：询盘 '+d.n+' 条，成交 '+d.w+' 条" data-k="'+d.k+'" data-isb-month="'+d.k+'"><rect x="'+x+'" y="'+pt+'" width="'+bw+'" height="'+(H-pt-pb)+'" fill="transparent"/>'+
      '<rect class="b1" x="'+x0+'" y="'+(H-pb-h1)+'" width="'+w+'" height="'+Math.max(h1,d.n?2:0)+'" rx="2"/>'+(d.w?'<rect class="b2" x="'+x0+'" y="'+(H-pb-h2)+'" width="'+w+'" height="'+h2+'" rx="2"/>':'')+
      (d.n?'<text class="lab" x="'+(x0+w/2)+'" y="'+(H-pb-h1-6)+'" text-anchor="middle">'+d.n+'</text>':'')+
      '<text class="ax" x="'+(x0+w/2)+'" y="'+(H-pb+15)+'" text-anchor="middle">'+(+d.k.slice(5,7))+'月</text>'+((i===0||d.k.slice(5,7)==='01')?'<text class="ax" x="'+(x0+w/2)+'" y="'+(H-pb+29)+'" text-anchor="middle">'+d.k.slice(0,4)+'</text>':'')+'</g>'}).join('');
    $('#isbTrend').innerHTML='<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" aria-label="月度询盘柱状图">'+g+cols+'</svg>';
    var mc=$('#isbTrend');mc.scrollLeft=mc.scrollWidth;
    var svg=$('#isbTrend svg');
    function pick(el){var k=el.dataset.k;if(F.m===k.slice(5,7)&&F.y===k.slice(0,4)){F.m='';F.y=''}else{F.y=k.slice(0,4);F.m=k.slice(5,7)}page=1;render()}
    svg.addEventListener('click',function(e){var c=e.target.closest('.col');if(c)pick(c)});
    svg.addEventListener('keydown',function(e){var c=e.target.closest('.col');if(c&&(e.key==='Enter'||e.key===' ')){e.preventDefault();var k=c.dataset.k;pick(c);var n=$('#isbTrend .col[data-k="'+k+'"]');n&&n.focus()}});
  }

  function stages(R){
    var n=R.length,el=$('#isbFunnel');
    if(!n){el.innerHTML='<div class="empty">没有符合条件的询盘</div>';el.onclick=null;return}
    var P=[['新询盘',['新询盘'],'#5B8CFF'],['已报价',['已报价'],'#F4B740'],['跟进中',['等回复','谈判中'],'#36C2A0'],['成交',['成交'],'#2BB673'],['暂缓',['暂缓'],'#F28C4B'],['无效/输单',['无效','输单'],'#EF5A5A']];
    Object.keys(STG).forEach(function(s){if(!P.some(function(p){return p[1].indexOf(s)>-1}))P[4][1].push(s)});
    var rows=P.map(function(p){var a=R.filter(function(q){return p[1].indexOf(q.s)>-1});return {t:p[0],k:p[1].join('|'),c:p[2],n:a.length,a:sumCNY(a)}});
    var max=Math.max.apply(null,rows.map(function(x){return x.n}).concat([1])),C=150,R0=30,R1=128,rr=14,f=function(v){return v.toFixed(1)};
    var pt=function(a,r){return [C+r*Math.sin(a),C-r*Math.cos(a)]};
    var defs='',petals=rows.map(function(x,i){
      var a0=i*Math.PI/3-Math.PI/6+.075,a1=a0+Math.PI/3-.15,am=(a0+a1)/2,ri=R0+rr*.6,ro=R1-rr,p1=pt(am,ri),p2=pt(a0+.06,ro),p3=pt(a1-.06,ro);
      var d='M'+f(p1[0])+' '+f(p1[1])+'L'+f(p2[0])+' '+f(p2[1])+'A'+ro+' '+ro+' 0 0 1 '+f(p3[0])+' '+f(p3[1])+'Z',on=F.s===x.k,glow=pt(am,R0+22),lab=pt(am,(R0+R1)/2+8),op=x.n?.3+.5*x.n/max:0;
      defs+='<mask id="cvm'+i+'" maskUnits="userSpaceOnUse" x="0" y="0" width="300" height="300"><path d="'+d+'" fill="#fff" stroke="#fff" stroke-width="28" stroke-linejoin="round"/></mask>';
      return '<g class="pt'+(on?' on':'')+(F.s&&!on?' dim':'')+'" role="button" tabindex="0" aria-pressed="'+on+'" data-s="'+esc(x.k)+'" aria-label="'+esc(x.t)+' '+x.n+' 条" style="--c:'+x.c+'"><title>'+esc(x.t)+' '+x.n+' 条 · '+Math.round(x.n/n*100)+'%'+(x.a?' · 预计 '+fmtCNY(x.a):'')+'</title><path class="base" d="'+d+'"/><g mask="url(#cvm'+i+')"><circle class="heat" cx="'+f(glow[0])+'" cy="'+f(glow[1])+'" r="'+f(26+30*x.n/max)+'" fill="'+x.c+'" fill-opacity="'+op.toFixed(2)+'" filter="url(#cvblur)"/></g><text x="'+f(lab[0])+'" y="'+f(lab[1]-2)+'" class="pn">'+x.n+'</text><text x="'+f(lab[0])+'" y="'+f(lab[1]+15)+'" class="pl">'+esc(x.t)+'</text></g>';
    }).join('');
    var won=rows[3].n,valid=n-cnt(R,function(q){return q.s==='无效'}),quoted=rows[1].n+rows[2].n+won+cnt(R,function(q){return q.s==='输单'}),fresh=rows[0].n;
    el.innerHTML='<div class="cv-wrap"><svg class="cv-flower" viewBox="0 0 300 300" role="group" aria-label="询盘阶段转化图"><defs><filter id="cvblur" filterUnits="userSpaceOnUse" x="0" y="0" width="300" height="300"><feGaussianBlur stdDeviation="16"/></filter>'+defs+'</defs>'+petals+'</svg><div class="cv-side"><div class="cv-big"><b class="num">'+n+'</b><span>条询盘</span></div><div class="cv-line"><div class="cv-h"><b class="num">'+pct(won,quoted,0)+'</b> 报价转化</div><p>进入报价的 '+quoted+' 条中成交 '+won+' 条 · 有效转化 '+pct(won,valid,0)+'</p></div>'+(fresh?'<button class="cv-cta" data-s="新询盘">跟进 '+fresh+' 条新询盘 <span aria-hidden="true">→</span></button>':'<span class="cv-done">新询盘已全部跟进</span>')+'</div></div>';
    el.onclick=function(e){var b=e.target.closest('[data-s]');if(b){if(b.classList.contains('cv-cta'))F.s='';setF('s',b.dataset.s)}};
    el.onkeydown=function(e){var b=e.target.closest('g[data-s]');if(b&&(e.key==='Enter'||e.key===' ')){e.preventDefault();setF('s',b.dataset.s)}};
  }

  function sources(){
    var R=ALL.filter(function(q){return match(q,'src')});
    var rows=uniqR(R,function(q){return q.srcN}).map(function(x){var w=cnt(R,function(q){return q.srcN===x[0]&&q.s==='成交'});return {k:x[0],n:x[1],w:w,r:w/x[1]}});
    rows.sort(srcSort==='n'?function(a,b){return b.n-a.n||b.r-a.r}:function(a,b){return b.r-a.r||b.n-a.n});
    var max=Math.max.apply(null,rows.map(function(x){return x.n}).concat([1]));
    $('#isbSourceTable').innerHTML='<thead><tr><th>来源</th><th>询盘</th><th class="r">成交</th><th class="r">成交率</th></tr></thead><tbody>'+(rows.length?rows.map(function(x){return '<tr class="click'+(F.src===x.k?' on':'')+'" tabindex="0" data-v="'+esc(x.k)+'"><td>'+esc(x.k)+'</td><td><span class="vol"><i style="width:'+(x.n/max*120)+'px"></i><span class="numc">'+x.n+'</span></span></td><td class="r numc">'+x.w+'</td><td class="r"><span class="rate'+(x.n>=5&&x.r>=.1?' hi':'')+'">'+Math.round(x.r*100)+'%</span>'+(x.n<5?'<span class="small">样本少</span>':'')+'</td></tr>'}).join(''):'<tr><td colspan="4" class="empty">没有数据</td></tr>')+'</tbody>';
    bindRows('#isbSourceTable','src');
  }
  $('#isbSourceSort').addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;srcSort=b.dataset.k;$$('#isbSourceSort button').forEach(function(x){x.setAttribute('aria-pressed',x===b)});sources()});

  function owners(){
    var R=ALL.filter(function(q){return match(q,'o')});
    var rows=uniqR(R,function(q){return q.o}).map(function(x){var a=R.filter(function(q){return q.o===x[0]});return {k:x[0],n:x[1],act:cnt(a,function(q){return ACTIVE.indexOf(q.s)>-1}),w:cnt(a,function(q){return q.s==='成交'}),late:cnt(a,function(q){return q.late})}});
    $('#isbOwnerTable').innerHTML='<thead><tr><th>负责人</th><th class="r">询盘</th><th class="r">推进中</th><th class="r">成交</th><th class="r">成交率</th><th class="r">逾期</th></tr></thead><tbody>'+rows.map(function(x){return '<tr class="click'+(F.o===x.k?' on':'')+'" tabindex="0" data-v="'+esc(x.k)+'"><td>'+(x.k==='__unassigned__'?'<span class="tag t-bad">未分配</span>':esc(ownerLabel(x.k)))+'</td><td class="r numc">'+x.n+'</td><td class="r numc">'+x.act+'</td><td class="r numc">'+x.w+'</td><td class="r"><span class="rate'+(x.n>=5&&x.w/x.n>=.1?' hi':'')+'">'+Math.round(x.w/x.n*100)+'%</span></td><td class="r">'+(x.late?'<span class="tag t-bad">'+x.late+'</span>':'<span class="numc" style="color:var(--faint)">0</span>')+'</td></tr>'}).join('')+'</tbody>';
    ownerRadar(R,rows);
    bindRows('#isbOwnerTable','o');
  }
  function ownerRadar(R,rows){
    var el=$('#isbOwnerRadar'),COL=['#4C7DFF','#21B8A6','#F2A23A','#9B7BE8'];
    var L=rows.filter(function(x){return x.k!=='__unassigned__'&&x.n>=3}).slice(0,4).map(function(x){var a=R.filter(function(q){return q.o===x.k});return {k:x.k,name:ownerLabel(x.k),v:[x.n,x.act/x.n,x.w/x.n,x.act?1-x.late/x.act:1,sumCNY(a.filter(function(q){return q.s==='成交'}))],raw:[x.n+' 条',pct(x.act,x.n),pct(x.w,x.n),x.act?pct(x.act-x.late,x.act):'—',fmtW(sumCNY(a.filter(function(q){return q.s==='成交'})))+'元']}});
    if(L.length<2){el.innerHTML='';el.hidden=true;return}
    el.hidden=false;
    var AX=['询盘量','推进率','成交率','按时跟进','成交金额'],M=AX.map(function(_,i){return Math.max.apply(null,L.map(function(o){return o.v[i]}))||1});
    var W=360,H=250,cx=180,cy=124,RR=86,at=function(i,r){var a=-Math.PI/2+i*2*Math.PI/5;return [cx+r*Math.cos(a),cy+r*Math.sin(a)]},f=function(v){return v.toFixed(1)};
    var rings=[.25,.5,.75,1].map(function(t){return '<circle cx="'+cx+'" cy="'+cy+'" r="'+f(RR*t)+'"/>'}).join('');
    var spokes=AX.map(function(_,i){var p=at(i,RR);return '<line x1="'+cx+'" y1="'+cy+'" x2="'+f(p[0])+'" y2="'+f(p[1])+'"/>'}).join('');
    var labs=AX.map(function(t,i){var p=at(i,RR+16),an=Math.abs(p[0]-cx)<4?'middle':p[0]>cx?'start':'end';return '<text x="'+f(p[0])+'" y="'+f(p[1]+(p[1]<cy-RR?-2:p[1]>cy+10?10:4))+'" text-anchor="'+an+'">'+t+'</text>'}).join('');
    var polys=L.map(function(o,j){var on=F.o===o.k,dim=F.o&&!on,pts=o.v.map(function(v,i){return at(i,Math.max(.04,v/M[i])*RR).map(f).join(',')}).join(' ');return '<polygon class="op'+(on?' on':'')+(dim?' dim':'')+'" points="'+pts+'" fill="'+COL[j]+'" stroke="'+COL[j]+'"><title>'+esc(o.name)+'：'+AX.map(function(t,i){return t+' '+o.raw[i]}).join(' · ')+'</title></polygon>'+o.v.map(function(v,i){var p=at(i,Math.max(.04,v/M[i])*RR);return '<circle class="od'+(dim?' dim':'')+'" cx="'+f(p[0])+'" cy="'+f(p[1])+'" r="3" stroke="'+COL[j]+'"/>'}).join('')}).join('');
    el.innerHTML='<svg class="or-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="业务员多维对比"><g class="gr">'+rings+spokes+'</g>'+polys+'<g class="ax">'+labs+'</g></svg><div class="or-key">'+L.map(function(o,j){return '<button data-v="'+esc(o.k)+'" aria-pressed="'+(F.o===o.k)+'" class="'+(F.o===o.k?'on':'')+'"><i style="background:'+COL[j]+'"></i>'+esc(o.name)+'</button>'}).join('')+'<span>各维度以表现最好的业务员为满分 · 悬停看实际值</span></div>';
    el.onclick=function(e){var b=e.target.closest('button[data-v]');if(b)setF('o',b.dataset.v)};
  }
  function bindRows(t,k){var el=$(t);el.onclick=function(e){var r=e.target.closest('tr.click');if(r)setF(k,r.dataset.v)};el.onkeydown=function(e){var r=e.target.closest('tr.click');if(r&&(e.key==='Enter'||e.key===' ')){e.preventDefault();setF(k,r.dataset.v);var n=$(t+' tr[data-v="'+CSS.escape(r.dataset.v)+'"]');n&&n.focus()}}}

  function countries(){
    var R=ALL.filter(function(q){return match(q,'k')});
    var rows=uniqR(R,function(q){return q.kc}),max=rows.length?rows[0][1]:1;
    var show=ctryAll?rows:rows.slice(0,12);
    $('#isbCountryChart').innerHTML=show.map(function(x){var al=aliasCount[x[0]]?Object.keys(aliasCount[x[0]]).join(' / '):'';return '<li><button class="'+(F.k===x[0]?'on':'')+'" aria-pressed="'+(F.k===x[0])+'" data-v="'+esc(x[0])+'"><span>'+esc(x[0])+(al&&x[0]!=='未填'?'<span class="alias">含 '+esc(al)+'</span>':'')+'</span><span class="bar"><i style="width:'+(x[1]/max*100)+'%"></i></span><span class="n num">'+x[1]+'</span></button></li>'}).join('')||'<li class="empty">没有数据</li>';
    $('#isbCountriesMore').textContent=ctryAll?'收起':'显示全部 '+rows.length+' 个';
    $('#isbCountriesMore').hidden=rows.length<=12;
    $('#isbMergeNote').hidden=!merged.length;$('#isbMergeNote').innerHTML=ic('info')+'<span>同一国家存在中英文多种写法（如 Korea / Republic of Korea / 韩国），本页中英文写法已合并展示，共涉及 '+merged.length+' 个国家。建议在「设置」里统一国家字段，避免各处统计口径不一致。</span>';
    $('#isbCountryChart').onclick=function(e){var b=e.target.closest('button');if(b)setF('k',b.dataset.v)};
  }
  $('#isbCountriesMore').addEventListener('click',function(){ctryAll=!ctryAll;countries()});

  var COLS=[['c','客户 / 产品'],['kc','国家'],['srcN','来源'],['d','收到日期'],['o','负责人'],['s','状态'],['cny','预计金额'],['flag','提醒']];
  function detail(R){
    var rows=R.filter(function(q){return !dq||(q.c+' '+q.p).toLowerCase().indexOf(dq)>-1});
    rows.sort(function(a,b){var r;
      if(sortK==='flag'){r=(a.iss.length?1:0)-(b.iss.length?1:0)||(a.late||0)-(b.late||0)||(a.cny||0)-(b.cny||0)}
      else if(sortK==='cny'){r=(a.cny||-1)-(b.cny||-1)}
      else if(sortK==='s'){r=ORDER.indexOf(a.s)-ORDER.indexOf(b.s)}
      else r=String(a[sortK]).localeCompare(String(b[sortK]),'zh');
      return r*sortDir});
    var pages=Math.max(1,Math.ceil(rows.length/PER));if(page>pages)page=pages;
    var cur=rows.slice((page-1)*PER,page*PER);
    $('#isbDetailTable').innerHTML='<thead><tr>'+COLS.map(function(c){var s=sortK===c[0]?(sortDir>0?'ascending':'descending'):null;return '<th'+(s?' aria-sort="'+s+'"':'')+(c[0]==='cny'?' class="r"':'')+(['srcN','kc'].indexOf(c[0])>-1?' class="hide-m"':'')+'><button data-k="'+c[0]+'">'+c[1]+ic('sort')+'</button></th>'}).join('')+'</tr></thead><tbody>'+
      (cur.length?cur.map(function(q){
        var fl=q.iss.map(function(i){return i==='跟进逾期'?'<span class="tag t-bad">逾期 '+q.late+' 天</span>':'<span class="tag t-plain">'+i+'</span>'}).join(' ')||'<span style="color:var(--faint)">—</span>';
        return '<tr><td><button type="button" class="cname" data-isb-id="'+esc(q.id)+'">'+esc(q.c)+'</button><span class="cprod">'+esc(q.p||'—')+'</span></td><td class="hide-m">'+esc(q.kc)+'</td><td class="hide-m">'+esc(q.srcN)+'</td><td class="numc">'+esc(q.d)+'</td><td>'+esc(ownerLabel(q.o))+'</td><td><span class="tag t-'+STG[q.s].k+'">'+q.s+'</span></td>'+
          '<td class="r amtc">'+(q.a!=null?'<b>'+(q.cur==='USD'?'$':q.cur==='CNY'?'¥':'')+Math.round(q.a).toLocaleString('zh-CN')+'</b>'+(q.cur==='USD'?'<small>≈ '+fmtCNY(q.cny)+'</small>':''):'<span style="color:var(--faint)">未报价</span>')+'</td><td>'+fl+'</td></tr>'}).join('')
      :'<tr><td colspan="8"><div class="empty">'+ic('search')+'<h3>没有找到匹配的询盘</h3><p>换个关键词，或清除上方筛选。</p></div></td></tr>')+'</tbody>';
    $$('#isbDetailTable [data-isb-id]').forEach(b=>b.onclick=()=>window.openInqModal?.(b.dataset.isbId));
    $$('#isbDetailTable th button').forEach(function(b){b.addEventListener('click',function(){var k=b.dataset.k;if(sortK===k)sortDir=-sortDir;else{sortK=k;sortDir=k==='d'||k==='cny'||k==='flag'?-1:1}detail(ALL.filter(function(q){return match(q)}));var nb=$('#isbDetailTable th button[data-k="'+k+'"]');nb&&nb.focus()})});
    var pg=window.CRMPrototype.pageNav(page,pages,'data-p','true',true);
    $('#isbPager').innerHTML='<span>共 '+rows.length+' 条 · 第 '+((page-1)*PER+(rows.length?1:0))+'–'+Math.min(page*PER,rows.length)+' 条</span><span class="pg"><button data-p="'+(page-1)+'" aria-label="上一页"'+(page<=1?' disabled':'')+'>‹</button>'+pg+'<button data-p="'+(page+1)+'" aria-label="下一页"'+(page>=pages?' disabled':'')+'>›</button></span>';
  }
  $('#isbPager').addEventListener('click',function(e){var b=e.target.closest('button');if(!b||b.disabled)return;page=+b.dataset.p;detail(ALL.filter(function(q){return match(q)}));$('#inqstats-dh').scrollIntoView({block:'start'})});
  var dqT;$('#isbDetailSearch').addEventListener('input',function(e){clearTimeout(dqT);dqT=setTimeout(function(){dq=e.target.value.trim().toLowerCase();page=1;detail(ALL.filter(function(q){return match(q)}))},150)});

  function inquiryReport() {
    if (!currentUser || window.__crmInquiryDataOwner !== currentUser.id || dashStatus(['inquiries']) === 'error') {
      toast('询盘数据尚未就绪，请重新加载后导出');
      return;
    }
    const {money, pct} = window.FTWAnalysisPDF;
    const rows = ALL.filter(q => match(q));
    const countBy = (items, key) => {
      const groups = new Map();
      for (const row of items) {
        const name = key(row);
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(row);
      }
      return [...groups];
    };
    const won = items => cnt(items, q => q.s === '成交');
    const flowRows = ORDER.map(stage => {
      const selected = rows.filter(q => q.s === stage);
      return [stage, selected.length, pct(selected.length, rows.length), money(sumCNY(selected))];
    });
    const stagesInQuote = ['已报价','等回复','谈判中','成交','输单'];
    const quoteCount = cnt(rows, q => stagesInQuote.includes(q.s));
    const sourceRows = countBy(ALL.filter(q => match(q,'src')), q => q.srcN)
      .map(([name, items]) => [name, items.length, won(items), pct(won(items),items.length)])
      .sort((a,b) => b[1] - a[1]);
    const ownerRows = countBy(ALL.filter(q => match(q,'o')), q => q.o).map(([key, items]) => {
      const pending = cnt(items, q => ACTIVE.includes(q.s)), late = cnt(items, q => q.late);
      return [ownerLabel(key),items.length,pending,pct(pending,items.length),won(items),pct(won(items),items.length),
        late,pct(pending-late,pending),money(sumCNY(items.filter(q=>q.s==='成交')))];
    }).sort((a,b) => b[1] - a[1]);
    const countryRows = countBy(ALL.filter(q => match(q,'k')), q => q.kc)
      .map(([name, items]) => [name, items.length, Object.keys(aliasCount[name] || {}).join(' / ') || '—'])
      .sort((a,b) => b[1]-a[1]);
    const monthly = new Map(countBy(ALL.filter(q => match(q, 'm') && analyticsValidDate(q.d)), q => q.d.slice(0,7)));
    if (F.y) for (let i=1;i<=12;i++) {
      const month = F.y + '-' + String(i).padStart(2,'0');
      if (!monthly.has(month)) monthly.set(month, []);
    }
    const monthRows = [...monthly].sort(([a],[b])=>a.localeCompare(b))
      .map(([month, items])=>[month,items.length,won(items),pct(won(items),items.length)]);
    const inquire = rows.slice().sort((a,b) => b.d.localeCompare(a.d) || a.c.localeCompare(b.c,'zh-CN'));
    return {
      title: '询盘分析', landscape: true,
      filters: Object.values(SEL).map(id => {
        const select = $(id);
        return select.selectedOptions[0]?.textContent || select.options[0]?.textContent;
      }),
      notes: ['按收到询盘日期统计当前账号可见记录。明细包含上方筛选内所有询盘。', '预计金额缺少有效汇率时，折合金额显示待核对，汇总只计入可折算金额。'],
      sections: [
        {title:'指标概览',columns:['指标','结果'],rows:[
          ['筛选询盘 / 可见总数',rows.length+' / '+ALL.length],
          ['推进中',cnt(rows,q=>ACTIVE.includes(q.s))],
          ['推进中预计金额（CNY）',money(sumCNY(rows.filter(q=>ACTIVE.includes(q.s))))],
          ['成交',won(rows)], ['整体成交率',pct(won(rows),rows.length)],
          ['跟进逾期',cnt(rows,q=>q.late)], ['数据待完善',cnt(rows,q=>q.iss.some(i=>i!=='跟进逾期'))],
          ['已关闭',cnt(rows,q=>CLOSED.includes(q.s))]
        ]},
        {title:'询盘流向与阶段转化',
          note:'按页面阶段口径，报价转化 '+pct(won(rows),quoteCount)+'（'+won(rows)+' / '+quoteCount+'），有效转化 '+pct(won(rows),rows.length-cnt(rows,q=>q.s==='无效'))+'。',
          bars:{label:'各阶段询盘数',rows:flowRows.filter(r=>r[1]).map(r=>r.slice(0,2))},
          columns:['阶段','询盘数','占比','预计金额（CNY）'],rows:flowRows},
        {title:'月度询盘与成交',note:'保留其他筛选，展示所选年份或所有有数据的月份。',
          columns:['月份','收到询盘','其中已成交','成交率'],rows:monthRows},
        {title:'来源转化',note:'对比各来源，保留其他筛选。',columns:['来源','询盘数','成交数','成交率'],rows:sourceRows},
        {title:'业务员跟进',note:'对比各负责人，保留其他筛选。',
          columns:['负责人','询盘数','推进中','推进率','成交数','成交率','逾期','按时跟进率','成交金额（CNY）'],rows:ownerRows},
        {title:'国家 / 市场',note:'比较所有匹配市场，保留其他筛选。',columns:['国家 / 市场','询盘数','名称别写'],rows:countryRows},
        {title:'询盘明细与跟进提醒 · '+inquire.length+' 条',
          columns:['客户','产品','国家','来源','收到日期','负责人','状态','原币金额','折合 CNY','下次跟进 / 提醒'],
          rows:inquire.map(q=>[q.c,q.p||'—',q.kc,q.srcN,q.d||'—',ownerLabel(q.o),q.s,q.a==null?'未报价':money(q.a)+' '+q.cur,
            q.a==null?'—':money(q.cny),[q.nf,...q.iss.map(issue=>issue==='跟进逾期'?'逾期 '+q.late+' 天':issue)].filter(Boolean).join(' / ')||'—'])}
      ]
    };
  }
  window.FTWAnalysisPDF.bind('isbExportPdf', inquiryReport);

  $('#isbExport').addEventListener('click',function(){
    var R=ALL.filter(function(q){return match(q)}),head=['客户','产品','国家','来源','收到日期','负责人','状态','金额','币种','提醒'];
    var csv=[head].concat(R.map(function(q){return [q.c,q.p,q.kc,q.srcN,q.d,q.o,q.s,q.a==null?'':q.a,q.cur,q.iss.join('；')]})).map(function(r){return r.map(function(v){return '"'+String(v).replace(/^[=+@\-\t\r]/,m=>"'"+m).replace(/"/g,'""')+'"'}).join(',')}).join('\n');
    var a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));a.download='询盘分析_'+TODAY+'.csv';a.click();ftwToast('已导出 '+R.length+' 条询盘');
  });


 window.renderInqStatsBoard=()=>{refreshRecords();fillOptions();render();};
 ['ftw:dataReady','ftw:inquiriesChanged','ftw:ratesReady'].forEach(name=>window.addEventListener(name,window.renderInqStatsBoard));
 window.onViewActivated=((original)=>view=>{original?.(view);if(view==='inqstats')window.renderInqStatsBoard();})(window.onViewActivated);
 window.renderInqStatsBoard();
})();
