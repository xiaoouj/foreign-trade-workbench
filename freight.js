import {quoteNumberKey as key} from './sales-records.js';
export const sent=s=>['已发货','在途','已到港','已签收'].includes(s.status);
export const linked=(all,o)=>all.filter(s=>s.freight?.orderId===o.id || (key(o.orderNo)&&key(s.orderNo)===key(o.orderNo)));
export const managed=s=>s.freight || s.freightTracking;
export class FreightError extends Error {}
function check(ok,msg){if(!ok)throw new FreightError(msg)}
function text(v,max=100){
  check(typeof v==='string' && v.trim() && v.length<=max,'请核对必填信息及长度');
  return v.trim();
}
function cents(v){
  check(/^\d{1,10}(\.\d{1,2})?$/.test(String(v)) && Number(v)>0,'金额必须大于零，最多两位小数');
  return Math.round(Number(v)*100);
}
function date(v){
  check(/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'日期无效');
  return v;
}
export function complete(o,group){
  const p=globalThis.FTWOrderWorkflow.payment({...o,status:'已发货'});
  return p.known && p.outstanding===0 && group.length>0 &&
    group.every(s=>sent(s)&&s.freight?.orderId===o.id && (s.freight.waiver || s.freight.total===s.freight.paid)) &&
    group.some(s=>s.freight.finalIds?.length===group.length && group.every(r=>s.freight.finalIds.includes(r.id)));
}
export function settle({orders,shipments,body,user,access,at=Date.now(),batch}){
  const {action,items}=body;
  check(Array.isArray(items)&&items.length>0&&items.length<=(action==='pay'?200:1),'请选择有效出货单');
  const touched=new Set(), changed=[], affected=new Set();
  let account;
  for(const item of items){
    const s=shipments.find(r=>r.id===item?.id);
    check(s && access(s.owner)&&!touched.has(s.id),'出货单重复或不可用');
    touched.add(s.id);
    check(sent(s)&&key(s.orderNo)&&item.version===s.updatedAt,'请确认已出货并刷新最新记录');
    const matches=orders.filter(o=>key(o.orderNo)===key(s.orderNo)),o=matches[0];
    check(matches.length===1&&access(o.owner)&&(!s.clientId||!o.clientId||s.clientId===o.clientId),'请核对订单编号、客户及权限');
    const group=linked(shipments,o);
    check(group.every(r=>access(r.owner))&&['已发货','已完成'].includes(o.status),'请确认订单已发货并有全部出货权限');
    check(o.status!=='已完成'||group.some(r=>r.freight?.orderId===o.id),'历史已完成订单保留原状');
    const f=structuredClone(s.freight||{orderId:o.id,paid:0,payments:[],total:0,lines:[]});
    check(f.orderId===o.id,'关联订单已变化');
    const stamp={at,by:user.id,batch};
    if(action==='bill'){
      check(!f.waiver,'已免结算');
      const currency=text(body.currency,3);
      check(/^[A-Z]{3}$/.test(currency),'币种错误');
      const agent=text(body.agent);
      check(!f.paid||(f.currency===currency&&f.agent===agent),'已有付款，不能变更货代或币种');
      check(Array.isArray(body.lines)&&body.lines.length>0&&body.lines.length<=50,'请填写费用明细');
      const lines=body.lines.map(l=>({name:text(l?.name),amount:cents(l.amount)}));
      const total=lines.reduce((n,l)=>n+l.amount,0);
      check(total>=f.paid,'账单不能小于已付金额');
      if(f.bill){
        const {bill,agent,currency,date,lines,total,file}=f;
        f.revisions=[...(f.revisions||[]),{bill,agent,currency,date,lines,total,file}];
      }
      if(body.file){
        check(/^\/uploads\/[a-f0-9]{8}-[^/\\?#]+\.(pdf|xlsx?|png|jpe?g|webp)$/i.test(body.file),'附件无效');
        f.file=body.file;
      }
      Object.assign(f,{agent,currency,lines,total,date:date(body.date),mode:text(body.mode),terms:text(body.terms),due:body.due?date(body.due):'',note:String(body.note||'').slice(0,500),bill:stamp});
    }else if(action==='waive'){
      check(!f.total&&!f.waiver,'已登记费用');
      f.waiver=text(body.reason,300);f.bill=stamp;
    }else if(action==='pay'){
      const amount=cents(item.amount);
      check(date(body.date)<=new Date(at+8*3600000).toISOString().slice(0,10),'付款日期不能晚于今天');
      account??=[f.agent,f.currency];
      check(f.agent===account[0]&&f.currency===account[1]&&amount<=f.total-f.paid,'请核对货代、币种和未付余额');
      f.paid+=amount;f.payments.push({...stamp,amount,date:date(body.date),ref:text(body.ref)});
    }else check(action==='final'&&(f.total||f.waiver),'操作无效');
    if(body.final===true||action==='final'){
      check(group.every(sent)&&Array.isArray(body.ids)&&body.ids.length===group.length&&group.every(r=>body.ids.includes(r.id)),'出货清单有变化或还有待发货批次，请核对');
      f.finalIds=group.map(r=>r.id);f.confirmed=stamp;
    }
    s.freight=f;s.updatedAt=Math.max(at,Number(s.updatedAt||0)+1);
    changed.push(s);affected.add(o);
  }
  const updates=[];
  for(const o of affected){
    const status=complete(o,linked(shipments,o))?'已完成':'已发货';
    if(status!==o.status){
      o.status=status;o.updatedAt=at;updates.push(o);
      changed.find(s=>s.freight.orderId===o.id).freight.transition={status,at};
    }
  }
  return {orders:updates,shipments:changed};
}
