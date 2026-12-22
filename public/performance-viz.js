// Production series and targets, rendered in the supplied prototype's chart style.
let perfChartMode='chart';
function perfYearData(){const year=$('#perfDate').value.slice(0,4),deals=combinedDeals();return Array.from({length:12},(_,i)=>{const k=year+'-'+String(i+1).padStart(2,'0');return {k,actual:deals.filter(o=>o.month===k&&o.cny!=null).reduce((n,o)=>n+o.cny,0),target:perfTargetReady?Number(salesConfig.yearMonthly?.[k])||0:0};});}
function perfAxisMoney(n){return n>=1e8?(n/1e8).toFixed(1)+'亿':n>=1e4?(n/1e4).toFixed(1)+'万':Math.round(n).toLocaleString();}
function perfPlot(data,cumulative=false){
 let actual=0,target=0;const rows=cumulative?data.map(d=>({...d,actual:actual+=d.actual,target:target+=d.target})):data;
const now=todayStr().slice(0,7);
return CrmViz.timeline(rows.map((r,i)=>({k:r.k,value:r.k>now&&!data[i].actual?null:r.actual,target:r.target})),
   {type:cumulative?'line':'bars',series:cumulative?'累计实绩':'实绩',comparison:'目标',targetReady:perfTargetReady,money:true,interactive:true,selected:$('#perfDate').value,title:cumulative?'累计实绩与目标':'每月实绩与目标'});
}
function bindPerfMonthCharts(host){
 host.querySelectorAll('[data-perf-month]').forEach(el=>{
  el.onclick=()=>{$('#perfDate').value=el.dataset.perfMonth;perfPeriod='month';const ref=el.dataset.perfMonth;renderPerformance();host.querySelector('[data-perf-month="'+ref+'"]')?.focus({preventScroll:true});};
 });
}
function perfDataTable(rows){let actual=0,target=0;return `<div class="tbl-wrap" style="padding:0"><table class="tbl"><thead><tr><th>月份</th><th class="r">实绩</th><th class="r">目标</th><th class="r">完成率</th><th class="r hide-m">累计实绩</th><th class="r hide-m">累计完成率</th></tr></thead><tbody>${rows.map(d=>{actual+=d.actual;target+=d.target;return `<tr${d.k===todayStr().slice(0,7)?' style="background:#fffce0"':''}><td class="numc">${d.k}</td><td class="r numc">${fmtMoney(d.actual)}</td><td class="r numc">${perfTargetReady?fmtMoney(d.target):'读取中'}</td><td class="r numc">${d.target?(d.actual/d.target*100).toFixed(1)+'%':'—'}</td><td class="r numc hide-m">${fmtMoney(actual)}</td><td class="r numc hide-m">${target?(actual/target*100).toFixed(1)+'%':'—'}</td></tr>`;}).join('')}</tbody></table></div>`;}
function renderPerfTrendCharts(){
 const rows=perfYearData(),monthly=$('#pfMonthlyChart'),cumulative=$('#pfCumulative'),isCumulative=perfChartMode==='cumulative';
 $$('#pfChartModes [data-perf-mode]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.perfMode===perfChartMode));b.onclick=()=>{perfChartMode=b.dataset.perfMode;renderPerfTrendCharts();};});
 $('#performance-mleg').innerHTML='';

 monthly.hidden=isCumulative;monthly.innerHTML=isCumulative?'':perfChartMode==='table'?perfDataTable(rows):perfPlot(rows);bindPerfMonthCharts(monthly);
 cumulative.hidden=!isCumulative;cumulative.innerHTML=isCumulative?perfPlot(rows,true):'';bindPerfMonthCharts(cumulative);
}
function perfMonthWeeks(month) {
 const first = new Date(month + '-01T00:00:00Z');
 const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
 const date = day => month + '-' + String(day).padStart(2, '0');
 const ranges = [];
 let start = 1;
 let end = Math.min(days, 7 - (first.getUTCDay() + 6) % 7);
 while (start <= days) {
   ranges.push({start: date(start), end: date(end)});
   start = end + 1;
   end = Math.min(days, end + 7);
 }
 return ranges;
}


const perfStatusColors={'生产中':'#2f5bd3','待收尾款':'#9a6200','待发货':'#c68a12','已收款':'#0b8a97','已发货':'#6a4bb8','已完成':'#1b7a4b','新询盘':'#2f5bd3','已报价':'#c68a12','等回复':'#6a4bb8','谈判中':'#0b8a97','成交':'#1b7a4b','暂缓':'#9aa0b2','无效':'#c3c7d1','输单':'#b5bac7'};
function perfStatusSplit(rows,label,extraClass=''){
 return CrmViz.distribution(rows,label,extraClass);
}
function renderPerfStatus(months){
 const host=$('#pfStatus'),select=$('#pfStatusWeek');select.hidden=perfCompanySummaryOnly();
 if(select.hidden){host.innerHTML='<div class="empty">切换个人目标可查看订单状态。</div>';return;}
 const month=$('#perfDate').value,weeks=perfMonthWeeks(month);
 if(select.dataset.month!==month){select.dataset.month=month;select.innerHTML='<option value="">所选周期</option>'+weeks.map(({start,end})=>`<option value="${start}">${start.slice(5)} 至 ${end.slice(5)}</option>`).join('');}
 const week=weeks.find(range=>range.start===select.value),orders=combinedDeals().filter(o=>months.includes(o.month)&&(!week||orderDateValue(o)>=week.start&&orderDateValue(o)<=week.end));
 if(!orders.length){host.innerHTML='<div class="empty">所选范围暂无生产及后续订单</div>';return;}
 const counts=new Map();orders.forEach(o=>counts.set(o.status||'未设置',(counts.get(o.status||'未设置')||0)+1));
 host.innerHTML=perfStatusSplit([...counts].map(([status,count])=>({status,count})),'笔生产及后续订单','perf-status-list');
}
function renderPerfInquiryDistribution(){
 const months=periodMonths(perfPeriod),list=perfInquiries().filter(q=>months.includes(String(q.receivedAt||'').slice(0,7)));
 if(!list.length){$('#pfFunnel').innerHTML='<div class="empty">当前周期暂无询盘</div>';return;}
 const counts=new Map();list.forEach(q=>counts.set(q.status||'新询盘',(counts.get(q.status||'新询盘')||0)+1));
 $('#pfFunnel').innerHTML=perfStatusSplit([...counts].map(([status,count])=>({status,count})),'条询盘收到于本周期');
}
