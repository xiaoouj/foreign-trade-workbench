// Shared by the classic browser scripts and the Node server (side-effect import).
// Stages describe work; agreed deposits never stand in for actual receipts.
(function (root) {
  const statuses = Object.freeze(['待确认', '待收预付款', '生产中', '待收尾款', '待发货', '已发货', '已完成', '已取消']);
  const opportunityStages = Object.freeze(['初步接触', '需求确认', '方案报价', '商务谈判', '赢单', '输单']);
  const nonnegative = value => (typeof value === 'number' || typeof value === 'string' && value.trim()) &&
    Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  const percentValue = value => { const pct = nonnegative(value); return pct != null && pct <= 100 ? pct : null; };
  const roundMoney = value => Math.round((value + Number.EPSILON) * 100) / 100;
  function deposit(order) {
    const fixed = nonnegative(order.depositAmount), percent = percentValue(order.depositPercent), total = nonnegative(order.amount);
    return {percent: fixed != null ? null : percent, amount: fixed ?? (percent != null && total != null ? Math.round(total * percent) / 100 : null)};
  }
  const legacyStatuses = Object.freeze(['已确认', '已收款']);
  const stage = order => ({'已确认':'待收预付款', '已收款':'待发货'}[order.status] || order.status || '待确认');
  const isCancelled = order => ['已取消', 'Cancelled'].includes(order.status);
  const isDeal = order => !isCancelled(order) && (['生产中', '待收尾款', '待发货', '已发货', '已完成'].includes(stage(order)) || payment(order).received > 0 || Number(order.productionProgress) === 100);
  const isConfirmed = order => ['待收预付款', '生产中', '待收尾款', '待发货', '已发货', '已完成'].includes(stage(order));
  function payment(order) {
    const fixed = nonnegative(order.paidAmount), percent = percentValue(order.paidPercent);
    const explicit = fixed != null || percent != null;
    // Agreed deposits never imply a receipt. Preserve historical full-payment statuses.
    const historical = !explicit && !(Number(order.retentionAmount) > 0) && ['已收款', '已完成'].includes(order.status);
    const awaiting = !explicit && ['待确认', '待收预付款'].includes(stage(order));
    const amount = nonnegative(order.amount);
    const paidPercent = fixed != null ? (amount > 0 ? Math.round(fixed / amount * 10000) / 100 : amount === 0 ? 0 : null)
      : percent ?? (historical ? 100 : awaiting ? 0 : null);
    const received = fixed ?? (paidPercent != null && amount != null ? Math.round(amount * paidPercent) / 100 : null);
    const known = received != null && amount != null;
    const outstanding = known ? roundMoney(amount - received) : null;
    return {paidPercent, amount, received, outstanding, known, source:explicit?'recorded':historical?'historical':awaiting?'awaiting':'unknown'};
  }
  function collection(order) {
    const receipt = payment(order);
    const balance = receipt.outstanding;
    const reserve = Math.max(0, Number(order.retentionAmount) || 0);
    const retained = balance == null ? null : Math.min(reserve, balance);
    const beforeShipment = balance == null ? null : Math.round((balance - retained) * 100) / 100;
    const recorded = stage(order);
    let operational = recorded;
    const delivered = ['已发货', '已完成', '已取消', 'Cancelled'].includes(order.status);
    const finished = Number(order.productionProgress) === 100 ||
      ['待收尾款', '待发货'].includes(recorded);
    if (!delivered && finished) {
      operational = beforeShipment == null ? '收款待核对' : beforeShipment > 0 ? '待收尾款' : '待发货';
    } else if (!delivered && receipt.received > 0 &&
               ['待确认', '待收预付款', '未完成'].includes(recorded)) {
      operational = '生产中';
    }
    const agreed = deposit(order).amount || 0;
    const depositDue = receipt.known ? Math.max(0, Math.round((agreed - receipt.received) * 100) / 100) : null;
    const pendingBalance = !isCancelled(order) && beforeShipment > 0 &&
      (receipt.received > 0 || operational === '待收尾款');
    return {operational, retained, beforeShipment, depositDue, pendingBalance};
  }
  root.FTWOrderWorkflow = Object.freeze({statuses, legacyStatuses, opportunityStages, stage, isCancelled, isDeal, isConfirmed, deposit, payment, collection});
})(globalThis);
