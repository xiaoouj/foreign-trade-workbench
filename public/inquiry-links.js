const inquiryCustomerKey=s=>String(s||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
function inquiryRecordMatches(a,b){if(a.clientId&&b.clientId)return String(a.clientId)===String(b.clientId);return !!inquiryCustomerKey(a.clientName)&&inquiryCustomerKey(a.clientName)===inquiryCustomerKey(b.clientName);}
function inquiryLinkedRows(inq){const quotes=(window.getAllQuotations?.()||[]).filter(q=>q.inquiryId===inq.id&&inquiryRecordMatches(q,inq)),ids=new Set(quotes.map(q=>q.id));return {quotes,orders:(window.CRMPrototype?CRMPrototype.allOrders():orders).filter(o=>inquiryRecordMatches(o,inq)&&(o.inquiryId===inq.id||(!o.inquiryId&&ids.has(o.quoteId))))};}
function inquiryLinkSummary(inq){const linked=inquiryLinkedRows(inq);const candidates=(window.getAllQuotations?.()||[]).filter(q=>!q.inquiryId&&inquiryRecordMatches(q,inq)).length;return `<button type="button" class="inq-links-button" data-inq-links="${esc(inq.id)}">${linked.quotes.length||linked.orders.length?`报价 ${linked.quotes.length} · 订单 ${linked.orders.length}`:candidates?`待核对报价 ${candidates}`:'关联报价 / 订单'}</button>`;}
function inquirySelectorHtml(value,kind='quote'){return `<div class="field full"><label>来源询盘（可选）</label><select name="inquiryId" data-no-combo data-auto-quote="${kind==='quote'}"><option value="">${kind==='quote'?'自动建立对应询盘商机':'未关联来源询盘'}</option></select><small class="muted">${kind==='quote'?'未选择来源时，保存报价会自动建立商机；也可选择已有询盘。':'请选择本次订单的来源询盘。'}订单已确认后才成交。</small></div>`;}

const orderStagesByInquiry = new Map([
 ['新询盘','初步接触'],['已报价','方案报价'],['等回复','方案报价'],
 ['谈判中','商务谈判'],['成交','赢单'],['输单','输单']
]);
const orderStageFromInquiry = inquiry => orderStagesByInquiry.get(inquiry?.status) || '赢单';

function bindInquirySelector(form,record,selectedClient,onChange){
 const client=form.querySelector('[name=clientName]'),select=form.querySelector('[name=inquiryId]');if(!client||!select)return;
 let initial=true;
 function refresh(){const previous=initial?(record.inquiryId||''):select.value;initial=false;const selectedId=client.selectedOptions?.[0]?.dataset.clientId;
 const matched=selectedId?clients.find(c=>String(c.id)===selectedId):selectedClient?selectedClient():clients.find(c=>inquiryCustomerKey(c.company)===inquiryCustomerKey(client.value));const customer={clientName:client.value,clientId:matched?.id};
 const rows=(window.getAllInquiries?.()||[]).filter(q=>inquiryRecordMatches(q,customer));select.innerHTML=`<option value="">${select.dataset.autoQuote==='true'?'自动建立对应询盘商机':'未关联来源询盘'}</option>`+rows.map(q=>`<option value="${esc(q.id)}">${esc(q.product||'未填产品')} · ${esc(q.receivedAt||'日期未填')} · ${esc(q.status||'新询盘')} · ${esc(q.ownerName||'')}</option>`).join('');select.value=rows.some(q=>q.id===previous)?previous:'';
 if(previous!==select.value)onChange?.();
 }
 refresh();client.addEventListener('change',refresh);
 if(onChange)select.addEventListener('change',onChange);
}
async function openInquiryLinks(id){
 const inq=(window.getAllInquiries?.()||[]).find(q=>q.id===id);if(!inq)return toast('询盘已不存在');
 const linked=inquiryLinkedRows(inq),allQuotes=window.getAllQuotations?.()||[];
 const availableQuotes=allQuotes.filter(q=>inquiryRecordMatches(q,inq)&&!q.inquiryId),availableOrders=orders.filter(o=>inquiryRecordMatches(o,inq)&&!o.inquiryId&&!allQuotes.find(q=>q.id===o.quoteId)?.inquiryId);
 const confirmed=linked.orders.some(FTWOrderWorkflow.isConfirmed);
 const conflict=confirmed&&['输单','无效','暂缓'].includes(inq.status)?'已有关联确认订单，但当前为人工关闭状态。请核对后手动调整询盘。':inq.status==='成交'&&linked.orders.length&&linked.orders.every(o=>o.status==='已取消')?'关联订单均已取消，询盘成交状态暂保留。请人工核对是否需要调整。':'';
 const options=(rows,key)=>'<option value="">请选择</option>'+rows.map(r=>`<option value="${esc(r.id)}">${esc(r[key]||'无单号')} · ${esc(r.projectName||r.status||'')} · ${esc(r.createdAt?fmtDateShort(r.createdAt):'日期未填')}</option>`).join('');
 openModal('询盘业务关联',`<div class="field full inq-link-panel"><h3>${esc(inq.clientName)} · ${esc(inq.product||'未填产品')}</h3><p>当前状态：${esc(inq.status||'新询盘')}</p>${inq.originQuoteId?'<p class="muted">此商机由报价自动建立。</p>':''}${conflict?`<p class="sales-warning">${esc(conflict)}</p>`:''}<p class="muted">保存关联报价 → 已报价；发送报价 → 等回复；客户确认报价 → 谈判中；订单已确认 → 成交。已进入更后阶段时不自动回退，输单、无效、暂缓保留人工状态。</p><h4>已关联业务</h4>${linked.quotes.map(q=>`<div>报价 ${esc(q.quoteNo)} · ${esc(q.status)} <button type="button" class="sales-link" data-link-quote="${esc(q.id)}">查看 / 编辑</button></div>`).join('')}${linked.orders.map(o=>`<div>订单 ${esc(o.orderNo)} · ${esc(o.status)} <button type="button" class="sales-link" data-link-order="${esc(o.id)}">查看订单</button></div>`).join('')||(!linked.quotes.length?'<p class="muted">尚未关联报价或订单</p>':'')}<h4>补关联历史记录</h4><p class="muted">以下为本客户尚未关联询盘的业务，请按产品、项目与日期核对。</p><div class="field"><label>对应客户档案</label><select name="linkClient" aria-label="按公司名称或档案编号选择客户"><option value="">沿用当前客户名称</option>${clients.map(c=>`<option value="${esc(c.id)}" data-client-id="${esc(c.id)}">${esc(c.company)} · ${esc(c.contactName||'')}</option>`).join('')}</select><small class="muted">历史询盘若填写了联系人姓名，可在此明确选择公司档案；保存时更新该询盘的客户。</small></div><div class="field"><label>关联已有报价</label><select name="linkQuote" data-no-combo>${options(availableQuotes,'quoteNo')}</select></div><div class="field"><label>关联直接录入的订单</label><select name="linkOrder" data-no-combo>${options(availableOrders,'orderNo')}</select></div><div id="inquiryLinkResult" role="status"></div><button type="button" class="btn-ghost" id="inquiryCreateQuote">＋ 从本询盘新建报价</button><h4>阶段记录</h4>${(Array.isArray(inq.stageLog)?inq.stageLog:[]).slice().reverse().map(log=>`<p class="inq-stage-log">${esc(fmtDateShort(log.at))} · ${esc(log.from)} → ${esc(log.to)}<br>${esc(log.reason||'')} · ${esc(log.by||'')}</p>`).join('')||'<p class="muted">暂无记录；详细联动记录从本次升级后保留。</p>'}</div>`,{wide:true});
 const form=$('#modalForm');let saving=false;
 const clientSelect=form.elements.linkClient;clientSelect.value=clients.some(c=>c.id===inq.clientId)?inq.clientId:'';
 clientSelect.onchange=()=>{const c=clients.find(c=>c.id===clientSelect.value),customer=c?{clientId:c.id,clientName:c.company}:inq;const qs=allQuotes.filter(q=>inquiryRecordMatches(q,customer)&&!q.inquiryId),os=orders.filter(o=>inquiryRecordMatches(o,customer)&&!o.inquiryId&&!allQuotes.find(q=>q.id===o.quoteId)?.inquiryId);form.elements.linkQuote.innerHTML=options(qs,'quoteNo');form.elements.linkOrder.innerHTML=options(os,'orderNo');};
 form.querySelectorAll('[data-link-quote]').forEach(b=>b.onclick=()=>openQuoteModal(b.dataset.linkQuote));form.querySelectorAll('[data-link-order]').forEach(b=>b.onclick=()=>openOrderDetail(b.dataset.linkOrder));$('#inquiryCreateQuote').onclick=()=>createQuoteFromInquiry(inq);
 form.onsubmit=async e=>{e.preventDefault();if(saving)return;const quoteId=form.elements.linkQuote.value,orderId=form.elements.linkOrder.value;const client=clients.find(c=>c.id===clientSelect.value),clientChanged=client&&(client.id!==inq.clientId||client.company!==inq.clientName);if(!quoteId&&!orderId&&!clientChanged)return toast('请选择要关联的报价或订单');saving=true;
 try{if(clientChanged){const r=await api('/api/inquiries/'+encodeURIComponent(inq.id),{method:'PUT',body:JSON.stringify({clientId:client.id,clientName:client.company})}),data=await r.json();if(!r.ok)throw Error(data.error||'客户关联保存失败');Object.assign(inq,data);$('#inquiryLinkResult').textContent='已保存客户档案关联';}
 for(const [kind,rid] of [['quotations',quoteId],['orders',orderId]]){if(!rid)continue;const response=await api('/api/'+kind+'/'+encodeURIComponent(rid),{method:'PUT',body:JSON.stringify({inquiryId:inq.id})});const data=await response.json();if(!response.ok)throw Error(data.error||'关联失败');const list=kind==='quotations'?allQuotes:orders;Object.assign(list.find(r=>r.id===rid),data);$('#inquiryLinkResult').textContent='已保存 '+(kind==='quotations'?'报价':'订单')+'关联';form.elements[kind==='quotations'?'linkQuote':'linkOrder'].value='';}
 closeModal();await window.refreshInquiries?.();await window.loadQuotations?.();toast('业务已关联，询盘状态已同步');
 }catch(error){$('#inquiryLinkResult').textContent=error.message;toast(error.message);}finally{saving=false;}};
}
async function reconcileInquiryLinks(button){
 button.disabled=true;try{const response=await api('/api/inquiries/reconcile',{method:'POST',body:'{}'}),data=await response.json();if(!response.ok)throw Error(data.error||'同步失败');await window.refreshInquiries?.();toast(`已同步 ${data.changed.length} 条已关联询盘`);}catch(error){toast(error.message);}finally{button.disabled=false;}
}
function refreshLinkedInquiries(event){
 if(event.detail?.inquiriesRequested || event.detail?.fromCore)return;
 if(currentUser)Promise.resolve(window.refreshInquiries?.()).catch(e=>console.warn('刷新询盘联动失败',e.message));}
window.addEventListener('ftw:quotationsChanged',refreshLinkedInquiries);
window.addEventListener('ftw:dataReady',refreshLinkedInquiries);
