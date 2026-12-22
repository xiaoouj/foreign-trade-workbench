window.freightUI=(()=>{
  const byOrder=new Map(), key=v=>String(v||'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
  const sent=s=>['已发货','在途','已到港','已签收'].includes(s.status);
  const group=o=>byOrder.get(key(o.orderNo))||[];
  const amount=n=>(n/100).toFixed(2);
  const money=(f,n=f.total)=>esc(f.currency)+' '+amount(n);
  const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const btn=(name,attr)=>`<button type="button" class="link-btn" ${attr}>${esc(name)}</button>`;
  const modal=()=>document.querySelector('#modalForm');
  let ready=false;
  function index(list,enabled){
    ready=enabled;
    for(const id of ['freightPay','freightHistory'])document.getElementById(id).hidden=!enabled;
    byOrder.clear();
    if(!enabled)return;
    for(const s of list)if(s.orderNo){
      const k=key(s.orderNo);
      if(!byOrder.has(k))byOrder.set(k,[]);
      byOrder.get(k).push(s);
    }
  }
  function confirmed(rows){
    return rows.some(s=>s.freight?.finalIds?.length===rows.length&&rows.every(r=>s.freight.finalIds.includes(r.id)));
  }
  function status(o){
    const rows=group(o);
    if(!['已完成','已发货'].includes(o.status)||!rows.length||o.status==='已完成'&&!rows.some(s=>s.freight))return '';
    if(rows.some(s=>sent(s)&&!s.freight))return '待货代账单';
    if(rows.some(s=>s.freight?.total>s.freight?.paid))return '待付运费';
    if(!confirmed(rows))return '待确认发完';
    return rows.every(s=>s.freight?.waiver)?'无需结算':'运费已结清';
  }
  function button(s,o){
    if(!sent(s)||!o||!status(o))return '';
    const f=s.freight;
    return btn(!f?'录入运费':f.waiver?'无需结算':f.total>f.paid?'待付 '+f.currency+' '+amount(f.total-f.paid):'已结清','data-freight="'+esc(s.id)+'"');
  }
  function orderButton(o){
    const label=status(o);
    return label?'<br>'+btn(label,'data-freight-order="'+esc(o.id)+'"'):'';
  }
  function totals(rows,convert){
    let unpaid=0,paid=0,missing=0,count=0;
    for(const {freight:f} of rows)if(f?.total){
      count++;
      const a=convert((f.total-f.paid)/100,f.currency),b=convert(f.paid/100,f.currency);
      if(a==null||b==null){missing++;continue}
      unpaid+=a;paid+=b;
    }
    return {paid,unpaid,note:count?`<div class="fin-auto-note">已含货代应付未付 ${fmtMoney(unpaid)} · 已付 ${fmtMoney(paid)}，请勿重复手工登记。${missing?missing+' 笔缺汇率未计入':''}</div>`:''};
  }
  function form(title,html,label,submit){
    openModal(title,html,{wide:true,noFooter:!submit});
    const el=modal(),actor=currentUser?.id;
    delete el.dataset.freightBusy;
    if(submit)document.querySelector('#modalFoot .btn-save').textContent=label;
    el.onsubmit=async e=>{
      e.preventDefault();
      if(!submit||el.dataset.freightBusy)return;
      if(actor!==currentUser?.id)return toast('账号已变更，请刷新');
      el.dataset.freightBusy='1';
      try{await submit(Object.fromEntries(new FormData(el)),el)}
      catch(err){toast(err.message||'请刷新核对后重试')}
      finally{delete el.dataset.freightBusy}
    };
    return el;
  }
  async function post(url,body){
    const r=await api(url,{method:'POST',body:JSON.stringify(body)});
    const data=await r.json();
    if(!r.ok)throw Error(data.error||'保存失败，请刷新核对');
    return data;
  }
  async function save(action,rows,data){
    const items=rows.map(s=>({id:s.id,version:s.updatedAt,amount:data.amount??(s.freight?amount(s.freight.total-s.freight.paid):undefined)}));
    const result=await post('/api/shipments/freight',{...data,action,items});
    closeModal();
    toast(result.orders.some(o=>o.status==='已完成')?'结算已保存，订单已完成':'货代结算已更新');
    await Promise.all([loadShipments(),loadAll()]);
    renderOrders();renderShipments();renderFinance();
  }
  function payment(rows){
    const f=rows[0].freight,total=rows.reduce((n,s)=>n+s.freight.total-s.freight.paid,0);
    if(rows.some(s=>s.freight.currency!==f.currency||s.freight.agent!==f.agent))return toast('请选择同一货代和币种');
    form('登记已支付的货代费用',`<div class="field full">${esc(f.agent)} · ${rows.length} 笔 · 未付 ${money(f,total)}<p>${rows.map(s=>esc(s.shipmentNo)+' · '+money(f,s.freight.total-s.freight.paid)).join('，')}</p>仅记录已发生的付款，不会发起转账。</div>`+
      (rows.length===1?field('本次实付','amount',amount(total),'number','required step="0.01" min="0.01" max="'+amount(total)+'"'):'')+
      field('付款日期','date',today(),'date','required max="'+today()+'"')+field('付款凭证号或说明','ref','','text','required maxlength="100"'),
      rows.length===1?'确认登记':'批量登记全额付款',data=>save('pay',rows,data));
  }
  function detail(s){
    const f=s.freight,rows=group(s),ids=rows.map(r=>r.id);
    const final=!confirmed(rows)&&rows.every(sent);
    const head=`<div class="field full"><b>${esc(s.orderNo)} · ${esc(s.shipmentNo)}</b>　${esc(s.origin)} → ${esc(s.destination)}　共 ${rows.length} 批
      <p>${rows.map(r=>esc(r.shipmentNo)+'（'+esc(r.status)+'）').join('、')}</p>
      ${confirmed(rows)?'已确认整单发完':!final?'仍有待发货批次':'待确认整单发完'}</div>`;
    const check=final?'<label class="field full"><span><input type="checkbox" name="final" style="width:auto"> 已核对以上批次，确认整单已全部发完</span></label>':'';
    const base=data=>({...data,final:!!data.final,ids});
    const el=form('货代结算',head+(f?`<section class="field full"><b>${f.waiver?'无需结算 · '+esc(f.waiver):esc(f.agent)+' · 账单 '+money(f)+' · 已付 '+money(f,f.paid)+' · 未付 '+money(f,f.total-f.paid)}</b>
      ${f.file?'<a href="'+esc(f.file)+'" target="_blank" rel="noopener">查看账单附件</a>':''}
      ${f.payments.map(p=>'<p>'+esc(p.date)+'　'+money(f,p.amount)+'　'+esc(p.ref)+'</p>').join('')}
      ${f.transition?'<p>'+esc(f.transition.status)+' · '+new Date(f.transition.at).toLocaleString()+'</p>':''}
      <div>${f.total>f.paid?btn('登记付款','id="frPay"'):''} ${final?btn('确认整单发完','id="frConfirm"'):''}</div></section>`:'<div class="field full">'+btn('客户自提 / 到付等无需结算','id="frWaive"')+'</div>')+
      (f?.waiver?'':field('货代公司','agent',f?.agent,'text','required')+selectField('币种','currency',f?.currency||'CNY',CURRENCIES)+
      field('账单日期','date',f?.date||today(),'date','required')+field('预计付款日','due',f?.due,'date')+
      field('运输方式','mode',f?.mode,'text','required placeholder="如 海运拼箱"')+field('贸易条款','terms',f?.terms,'text','required placeholder="如 FOB"')+
      '<div class="field full"><label>实际费用明细</label><div id="frLines"></div><div>'+btn('＋ 添加费用','id="frAdd"')+'　<strong id="frSum"></strong></div></div>'+
      field('账单附件（可选，最大 10 MB）','attachment','','file','accept=".pdf,.jpg,.jpeg,.png,.webp,.xls,.xlsx"')+field('备注','note',f?.note,'text','maxlength="500"')+check),
      '保存账单',f?.waiver?null:async(data,form)=>{
        const file=data.attachment;delete data.attachment;
        data.lines=[...form.querySelectorAll('#frLines>div')].map(row=>({name:row.children[0].value,amount:row.children[1].value}));
        if(file?.size){
          if(file.size>10485760)throw Error('附件超过 10 MB');
          const raw=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)});
          data.file=(await post('/api/upload',{filename:file.name,data:raw})).url;
        }
        await save('bill',[s],base(data));
      });
    el.querySelector('#frPay')?.addEventListener('click',()=>payment([s]));
    el.querySelector('#frConfirm')?.addEventListener('click',()=>{if(confirm('确认该订单全部货物已发完？'))save('final',[s],{ids}).catch(e=>toast(e.message))});
    el.querySelector('#frWaive')?.addEventListener('click',()=>form('无需结算',head+field('原因','reason','','text','required')+check,'确认无需结算',d=>save('waive',[s],base(d))));
    if(f?.waiver)return;
    const lines=el.querySelector('#frLines');
    const sum=()=>el.querySelector('#frSum').textContent='合计 '+amount([...lines.children].reduce((n,r)=>n+Math.round(Number(r.children[1].value)*100),0));
    function add(l){
      const row=document.createElement('div');
      row.style='display:grid;grid-template-columns:1fr 1fr auto;gap:10px;margin-bottom:8px';
      row.innerHTML=`<input aria-label="项目" required placeholder="费用项目" value="${esc(l?.name)}"><input aria-label="实际金额" required placeholder="金额" type="number" min="0.01" step="0.01" value="${l?amount(l.amount):''}">${btn('移除','')}`;
      row.lastElementChild.onclick=()=>{if(lines.children.length>1)row.remove();sum()};
      lines.append(row);sum();
    }
    lines.oninput=sum;
    el.querySelector('#frAdd').onclick=()=>add();
    (f?.lines||[{name:'货代费用',amount:0}]).forEach(add);
    if(!f)lines.firstChild.children[1].value='';
  }
  function ledger(pay,order){
    const rows=(order?group(order):shipments.filter(s=>s.freight?.total&&(!pay||s.freight.paid<s.freight.total))).slice().sort((a,b)=>String(b.shipDate||b.freight?.date||'').localeCompare(String(a.shipDate||a.freight?.date||'')));
    const el=form(order?'订单出货批次':pay?'货代应付':'历史实际运费',`<div class="field full"><input type="search" placeholder="搜索单号、货代、路线、运输方式、贸易条款" aria-label="运费查询"></div>
      <div class="field full" style="overflow:auto"><table class="data-table"><thead><tr><th>出货 / 订单</th><th>路线 / 货代</th><th>方式 / 条款</th><th>重量 / 体积</th><th>账单 / 未付</th></tr></thead><tbody></tbody></table><p id="frCount"></p></div>`,pay?'登记所选付款':'',pay?()=>{
        const selected=[...el.querySelectorAll('input:checked')].map(i=>rows[i.value]);
        if(selected.length)payment(selected);else toast('请先勾选出货单');
      }:null);
    const search=el.querySelector('input');
    search.oninput=()=>{
      const words=search.value.toLowerCase().trim().split(/\s+/);
      const sums=new Map();
      el.querySelector('tbody').innerHTML=rows.map((s,i)=>{
        const f=s.freight;
        const info=[s.shipDate,s.shipmentNo,s.orderNo,s.clientName,s.origin,s.destination,f?.agent,f?.mode,f?.terms,f?.date,f?.currency].join(' ').toLowerCase();
        if(!words.every(w=>info.includes(w)))return '';
        if(f?.total){const k=f.agent+' · '+f.currency;sums.set(k,(sums.get(k)||0)+f.total-f.paid)}
        return `<tr><td>${pay?'<input type="checkbox" style="width:auto" value="'+i+'"> ':''}${sent(s)?btn(s.shipmentNo||'查看','data-freight="'+esc(s.id)+'"'):esc(s.status)}<br>${esc(s.orderNo)}<br>${esc(s.shipDate||f?.date)}</td><td>${esc(s.origin)} → ${esc(s.destination)}<br>${esc(f?.agent)}</td><td>${esc(f?.mode)}<br>${esc(f?.terms)}</td><td>${esc(s.weight||'—')} kg<br>${esc(s.volume||'—')} m³</td><td>${f?.total?money(f)+'<br>未付 '+amount(f.total-f.paid)+(pay&&f.due?'<br>到期 '+esc(f.due):''):f?.waiver?'无需结算':'未登记'}</td></tr>`;
      }).join('');
      el.querySelector('#frCount').textContent=el.querySelectorAll('tbody tr').length+' 条记录　'+(pay?[...sums].map(([k,v])=>k+' 未付 '+amount(v)).join('　'):'');
    };
    search.oninput();
  }
  document.addEventListener('click',e=>{
    const t=e.target.closest('button');
    if(!t||!ready)return;
    if(t.id==='freightHistory'||t.id==='freightPay')ledger(t.id==='freightPay');
    if(t.dataset.freightOrder){
      const o=orders.find(o=>o.id===t.dataset.freightOrder);
      if(o)group(o).length===1&&sent(group(o)[0])?detail(group(o)[0]):ledger(false,o);
    }
    if(t.dataset.freight){
      const s=shipments.find(s=>s.id===t.dataset.freight);
      if(s)detail(s);
    }
  });
  return {get ready(){return ready},index,button,orderButton,status,totals};
})();
