const modules = {
  clients: '客户档案', orders: '订单', quotations: '报价单', inquiries: '询盘',
  suppliers: '供应商', shipments: '出货记录', products: '产品档案',
  users: '用户', comms: '沟通记录', 'comm-templates': '话术', emails: '开发信',
  finance: '财务记录', exceptions: '异常记录'
};
const actions = { create: '新增', update: '修改', delete: '删除' };
const fields = {
  products: {
    name: '产品名称', code: '产品编码', categoryGroup: '产品大类', subcategory: '产品小类',
    category: '原分类', status: '状态', nameEn: '英文名称', model: '型号／规格', unit: '单位',
    price: '参考价', currency: '参考价币种', priceDate: '参考价日期',
    costPrice: '采购成本价', costCurrency: '成本币种', costDate: '成本日期',
    supplierId: '供应商', leadTime: '交期', parameters: '技术参数', notes: '备注',
    description: '产品描述', descriptionEn: '英文描述', attachments: '资料附件',
    aliases: '别名', tags: '标签', industries: '应用行业'
  },
  clients: {
    company: '公司名称', country: '国家／地区', stage: '客户阶段', source: '来源',
    owner: '负责人', contactName: '联系人', contactEmail: '邮箱', contactPhone: '电话',
    annualValue: '年度成交额', nextFollowUp: '下次跟进', notes: '备注'
  },
  orders: {
    orderNo: '订单号', clientName: '客户', status: '状态', orderCategory: '订单类别',
    owner: '负责人', amount: '金额', currency: '币种', orderDate: '下单日期',
    deliveryDate: '交期', productionProgress: '生产进度', depositPercent: '定金比例',
    paidPercent: '已收款比例', paidAmount: '已收款金额', depositAmount: '约定预付款金额',
    stage: '商机阶段', probability: '成交概率', paymentTerms: '付款方式', items: '产品明细', notes: '备注'
  },
  quotations: {
    quoteNo: '报价号', clientName: '客户', projectName: '项目', status: '状态',
    version: '版本', totalAmount: '报价金额', currency: '币种', validUntil: '有效期',
    deliveryDays: '交货天数', orderCategory: '订单类别', owner: '负责人',
    tradeTerms: '贸易条款', paymentTerms: '付款方式', depositPercent: '定金比例',
    items: '报价明细', contactName: '联系人', notes: '备注'
  },
  inquiries: {
    clientName: '客户', product: '意向产品', model: '型号', status: '跟进状态', owner: '负责人',
    source: '来源', country: '国家／地区', expectedAmount: '预估金额', currency: '币种',
    receivedAt: '接收日期', nextFollowAt: '下次跟进', contactName: '联系人',
    contactEmail: '邮箱', contactPhone: '电话', sampleSent: '样品状态', notes: '备注'
  },
  users: { name: '姓名', role: '角色', managerId: '直属上级' },
  suppliers: {
    name: '供应商名称', category: '类别', contact: '联系人', phone: '电话',
    email: '邮箱', products: '供应产品', notes: '备注'
  }
};
const readableValues = new Set([
  'category', 'categoryGroup', 'subcategory', 'status', 'stage', 'orderCategory',
  'price', 'currency', 'costPrice', 'costCurrency', 'priceDate', 'costDate', 'version', 'unit'
]);
const shorten = (value, max = 38) => {
  const chars = Array.from(String(value ?? '').replace(/\s+/g, ' ').trim());
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
};
const join = (...values) => values.filter(Boolean).join(' · ');

export function auditSubject(table, row = {}) {
  if (table === 'products') return join(shorten(row.name), shorten(row.code, 24));
  if (table === 'orders') return join(shorten(row.orderNo, 24), shorten(row.clientName));
  if (table === 'quotations') return join(shorten(row.quoteNo, 24), shorten(row.clientName));
  if (table === 'inquiries') return join(shorten(row.clientName), shorten(row.product));
  if (table === 'clients') return shorten(row.company);
  if (table === 'users' || table === 'suppliers' || table === 'comm-templates') return shorten(row.name);
  if (table === 'shipments') return join(shorten(row.orderNo, 24), shorten(row.clientName));
  return '';
}

export function auditChangeList(table, before, after) {
  return Object.entries(fields[table] || {}).flatMap(([key, label]) => {
    const oldValue = before[key] ?? '';
    const newValue = after[key] ?? '';
    if (JSON.stringify(oldValue) === JSON.stringify(newValue)) return [];
    if (!readableValues.has(key)) return [label];
    return [label + ' ' + (shorten(oldValue, 18) || '未填写') + ' → ' + (shorten(newValue, 18) || '未填写')];
  });
}

export function auditSummary(table, action, after, before) {
  const subject = auditSubject(table, after || before);
  const text = join((actions[action] || '') + (modules[table] || '记录'), subject);
  if (action !== 'update' || !before || !after) return text;
  const changes = auditChangeList(table, before, after);
  return join(text, changes.length ? '改动 ' + changes.join('、') : '无已列明字段的变更');
}

export function auditProductBatch(rows, patch) {
  const affected = rows.filter(row => auditChangeList('products', row, { ...row, ...patch }).length);
  const requested = Object.entries(fields.products)
    .filter(([key]) => Object.hasOwn(patch, key))
    .map(([key, label]) => label + '设为「' + (shorten(patch[key], 18) || '空') + '」');
  const examples = affected.slice(0, 2).map(row => auditSubject('products', row) || row.id);
  return join(
    '批量保存 ' + rows.length + ' 个产品，实际变更 ' + affected.length + ' 个',
    requested.join('、'),
    examples.length ? '涉及 ' + examples.join('、') + (affected.length > examples.length ? ' 等' : '') : ''
  );
}
