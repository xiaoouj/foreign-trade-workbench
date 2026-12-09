import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import './public/product-taxonomy.js';
import { auditProductBatch, auditSubject, auditSummary } from './audit-summary.js';
import { uploadedQuoteSource } from './catalog-upload.js';
import { catalogDisplayPrice, createCatalogExchange } from './catalog-exchange.js';
import { SOURCE_URL, isCatalogManager, key, prepareSource, planImport, visibleHistory, paged, publicHistoryRow, filterHistory, priceGroups, completeness, productCategoryGroups, validateProduct } from './product-catalog.js';

const { groups: builtInGroups, unknown, classify } = globalThis.FTWProductTaxonomy;
const groupImageFallback = new Map([['辊筒输送机', '输送机-滚筒'], ['配件', '配件-轴承/齿轮/电机']]);
function categorized(p, groups) {
  return {
    ...p,
    categoryOverride: p.categoryGroup || '',
    subcategoryOverride: p.subcategory || '',
    ...classify({ ...p, description: p.model || p.description }, groups)
  };
}

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const facets = (rows, fields) => Object.fromEntries(fields.map(field => [field, [...new Set(rows.map(r => r[field]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'))]));
const defaultCategoryImages = new Map([
  ['全部产品', 'catalog-overview.jpg'],
  ['链条输送机', 'chain-conveyor.jpg'],
  ['塑料网带输送机', 'modular-plastic-belt-conveyor.jpg'],
  ['链板输送机', 'slat-conveyor.jpg'],
  ['皮带输送机', 'belt-conveyor.jpg'],
  ['机械手', 'robot-arm.jpg'],
  ['陶瓷配件', 'ceramic-parts.jpg'],
  ['货架', 'warehouse-rack.jpg'],
  ['陶瓷辅机', 'ceramic-auxiliary.jpg'],
  ['窑炉', 'industrial-kiln.jpg'],
  [unknown, 'unclassified-products.jpg']
]);
function defaultCategoryImage(category) {
  const file = defaultCategoryImages.get(category)
    || (/滚筒/.test(category) ? 'roller-conveyor.png'
      : /配件.*(?:轴承|齿轮|电机)/.test(category) ? 'mechanical-parts.png' : '');
  return file ? '/category-images/' + file : '';
}
export function createCatalogRoutes({
  root, read, write, commit, upsertCatalog, canUpsert = () => Boolean(upsertCatalog), body, send, audit, convertPrices = createCatalogExchange(),
  readPriceRows = async ids => (await read('product-history')).filter(row=>!ids || ids.includes(row.productId)),
  readProductsById = async ids => (await read('products')).filter(product=>ids.includes(product.id)),
  readHistoryByIds = async ids => (await read('product-history')).filter(row=>ids.includes(row.id)),
  readHistoryByProductIds = async ids => (await read('product-history')).filter(row=>ids.includes(row.productId))
}) {
  let sourcePromise;
  const source = () => sourcePromise ||= readFile(path.join(process.env.FTW_IMPORT_SOURCE_DIR || path.join(root, 'import-source'), 'quote-knowledge.json'), 'utf8').then(text => prepareSource(JSON.parse(text))).catch(e => { sourcePromise = null; throw Object.assign(new Error('历史报价来源文件未安装或格式错误：' + e.message), { status: 503 }); });
  const manager = user => { if (!isCatalogManager(user)) fail('需要管理员或经理权限', 403); };
  async function historyFor(user) { return visibleHistory(await read('product-history'), user, await read('clients')); }
  async function historyForProduct(user, productId) {
    const [rows, clients] = await Promise.all([readHistoryByProductIds([productId]), isCatalogManager(user) ? [] : read('clients')]);
    return visibleHistory(rows, user, clients);
  }
  async function priceHistoryFor(user,ids) {
    if (ids && !ids.length) return new Map();
    const [rows,clients] = await Promise.all([readPriceRows(ids),isCatalogManager(user)?[]:read('clients')]);
    const result = new Map();
    for (const row of visibleHistory(rows,user,clients)) {
      if (!row.productId) continue;
      if (!result.has(row.productId)) result.set(row.productId,[]);
      result.get(row.productId).push(row);
    }
    return result;
  }
  return async function route(req, res, url, p, method, user) {
    if (!p.startsWith('/api/products')) return false;
    const reply = (status, data) => { res.setHeader('Cache-Control', 'no-store'); send(res, status, data); return true; };
    let settingsPromise;
    const settingsForRequest = () => settingsPromise ||= read('product-category-settings');
    const groupsForRequest = async () => productCategoryGroups(await settingsForRequest());
    if (p === '/api/products/category-groups' && method === 'GET') {
      return reply(200, {groups:await groupsForRequest(), canManage:isCatalogManager(user)});
    }
    if (p === '/api/products/category-groups' && method === 'POST') {
      manager(user);
      const input = await body(req);
      const category = typeof input?.name === 'string'
        ? input.name.normalize('NFKC').trim().replace(/\s+/g,' ') : '';
      if (!category || category.length > 40 || /[\x00-\x1f\x7f]/.test(category)) fail('请输入 1–40 个字符的分类名称');
      const settings = await settingsForRequest();
      if ([...productCategoryGroups(settings), unknown, '全部产品', '自动归类', '运费及杂费'].some(name => key(name) === key(category))) {
        fail('该名称已使用，请输入其他分类名称',409);
      }
      const id = createHash('sha256').update(category).digest('hex');
      const previous = settings.find(item => item.id === id);
      const setting = {...previous,id,category,customGroup:!builtInGroups.includes(category),disabledGroup:false,image:previous?.image || '',
        updatedAt:Date.now(),updatedBy:user.id,updatedByName:user.name};
      if (canUpsert()) await upsertCatalog({'product-category-settings':[setting]});
      else await commit({'product-category-settings':[...settings.filter(item => item.id !== id),setting]});
      audit(user,'create','products',id,'新建产品大类：' + category);
      return reply(201,{name:category});
    }
    if (p === '/api/products/catalog-prices' && method === 'GET') {
      const ids = [...new Set(url.searchParams.getAll('id'))];
      if (!ids.length || ids.length>100 || ids.some(id=>!id || id.length>128)) fail('产品编号格式无效');
      const [products,history] = await Promise.all([readProductsById(ids),priceHistoryFor(user,ids)]);
      const rows = products.filter(product=>!product.mergedInto);
      const prices = await convertPrices(rows.map(product=>catalogDisplayPrice(product,priceGroups(history.get(product.id)||[]))));
      return reply(200, {items:rows.map((product,i)=>({id:product.id,displayPrice:prices[i]}))});
    }
    let allProductsPromise;
    const loadAllProducts = () => allProductsPromise ||= read('products');
    const loadActiveProducts = async () => (await loadAllProducts()).filter(x => !x.mergedInto);
    if (p === '/api/products/category-groups' && method === 'DELETE') {
      manager(user);
      const input = await body(req);
      const name = typeof input?.name === 'string' ? input.name.trim() : '';
      if (!name || !Number.isInteger(input.expectedCount) || input.expectedCount < 0) fail('请先确认删除大类及涉及的产品数量');
      const all = await loadAllProducts(), products = all.filter(x => !x.mergedInto);
      const settings = await settingsForRequest(), groups = productCategoryGroups(settings);
      if (!groups.includes(name)) fail('产品大类不存在或已删除',404);
      const affected = new Set(products.filter(p => categorized(p,groups).categoryGroup === name).map(p => p.id));
      if (affected.size !== input.expectedCount) {
        return reply(409,{code:'CATEGORY_COUNT_CHANGED',error:'该大类的产品数量已变化，请重新确认',count:affected.size});
      }
      const id = createHash('sha256').update(name).digest('hex'), now = Date.now();
      const removedIds = settings.filter(row => row.category === name && row.id !== id).map(row => row.id);
      const nextSettings = settings.filter(row => row.category !== name);
      const disabledSetting = builtInGroups.includes(name) ? {
        id,category:name,disabledGroup:true,image:'',updatedAt:now,updatedBy:user.id,updatedByName:user.name
      } : null;
      if (disabledSetting) nextSettings.push(disabledSetting);
      else if (settings.some(row => row.id === id)) removedIds.push(id);
      if (canUpsert()) {
        const movedProducts = all.filter(p => affected.has(p.id)).map(p => ({...p,categoryGroup:unknown,subcategory:'',updatedAt:Math.max(now,(Number(p.updatedAt)||0)+1)}));
        const upserts = {};
        if (movedProducts.length) upserts.products = movedProducts;
        if (disabledSetting) upserts['product-category-settings'] = [disabledSetting];
        await upsertCatalog(upserts, removedIds.length ? {'product-category-settings': removedIds} : {});
      } else {
        const changes = {};
        // Keep product IDs, original source classifications and history links intact.
        if (affected.size) changes.products = all.map(p => affected.has(p.id)
          ? {...p,categoryGroup:unknown,subcategory:'',updatedAt:Math.max(now,(Number(p.updatedAt)||0)+1)} : p);
        // In JSON mode publish the moved products before removing the category setting.
        changes['product-category-settings'] = nextSettings;
        await commit(changes);
      }
      audit(user,'delete','products',id,`删除产品大类：${name}，${affected.size} 个产品移入待归类`);
      return reply(200,{name,moved:affected.size});
    }
    if (p === '/api/products/category-index' && method === 'GET') {
      const [all, groups] = await Promise.all([loadAllProducts(), groupsForRequest()]);
      return reply(200, all.map(p => {
        if (p.mergedInto) return { id: p.id, mergedInto: p.mergedInto };
        const { categoryGroup, subcategory } = categorized(p,groups);
        return { id: p.id, names: [p.name, p.nameEn, p.code, ...(p.aliases || [])].filter(Boolean), code:p.code, model:p.model || p.description, unit:p.unit, status:p.status, categoryGroup, subcategory };
      }));
    }
    if (p === '/api/products/catalog' && method === 'GET') {
      const products = await loadActiveProducts();
      const params = url.searchParams, words = key(params.get('q')).split(' ').filter(Boolean);
      const groups = await groupsForRequest();
      const classified = products.map(p => categorized(p,groups));
      let rows = classified.filter(r => ['category', 'categoryGroup', 'subcategory', 'status', 'unit'].every(field => !params.get(field) || (r[field] || (field === 'status' ? '在用' : '')) === params.get(field)) && words.every(word => key([r.name, r.nameEn, r.code, r.model, r.category, r.categoryGroup, r.subcategory, r.description, r.parameters, ...(r.tags || []), ...(r.industries || []), ...(r.aliases || [])].join(' ')).includes(word)));
      if (params.get('industry')) rows = rows.filter(p => (p.industries || []).includes(params.get('industry')));
      if (params.get('incomplete') === '1') rows = rows.filter(p => completeness(p) < 100);
      rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || a.name.localeCompare(b.name, 'zh-CN'));
      const priceMode = params.get('priceMode');
      let history;
      if (priceMode === 'history' || priceMode === 'missing') {
        history = await priceHistoryFor(user,rows.length<=100 ? rows.map(product=>product.id) : undefined);
        const hasPrice = product => (history.get(product.id)||[]).some(row=>
          row.disposition==='linked' && Number.isFinite(row.unitPrice) && row.unitPrice>=0);
        rows = priceMode === 'history' ? rows.filter(hasPrice) :
          rows.filter(product=>(product.price==null || product.price==='') && !hasPrice(product));
      } else if (priceMode === 'manual') rows = rows.filter(product=>product.price!=null && product.price!=='');
      const page = paged(rows, params);
      history ||= await priceHistoryFor(user,page.items.map(product=>product.id));
      const items = page.items.map(product=>{
        const historyRows = history.get(product.id) || [];
        return {...product,completeness:completeness(product),prices:priceGroups(historyRows),historyCount:historyRows.length};
      });
      const priceDisplay = params.get('priceDisplay');
      if (priceDisplay === 'original' || priceDisplay === 'cny') {
        const original = items.map(product=>catalogDisplayPrice(product,product.prices));
        const prices = priceDisplay === 'cny' ? await convertPrices(original) : original;
        items.forEach((product,i)=>{product.displayPrice=prices[i];});
      }
      const categorySettings = new Map((await settingsForRequest()).map(item => [item.category, item.image || '']));
      const categories = new Map();
      for (const p of products) if (p.category) {
        const group = categories.get(p.category) || { name: p.category, count: 0 };
        group.count++; categories.set(p.category, group);
      }
      const categoryRows = [...categories.values()].map(category => {
        const customImage = categorySettings.get(category.name) || '';
        const defaultImage = defaultCategoryImage(category.name);
        return { ...category, image: customImage || defaultImage, defaultImage, customImage: !!customImage };
      }).sort((a,b) => b.count - a.count || a.name.localeCompare(b.name,'zh-CN'));
      const groupCounts = new Map([...groups, unknown].map(name => [name, { name, count: 0, subcategories: new Set() }]));
      for (const product of classified) {
        const group = groupCounts.get(product.categoryGroup);
        group.count++;
        if (product.subcategory) group.subcategories.add(product.subcategory);
      }
      const categoryGroups = [...groupCounts.values()].filter(g => g.name !== unknown || g.count).map(group => {
        const legacyName = groupImageFallback.get(group.name);
        const customImage = categorySettings.get(group.name) ?? categorySettings.get(legacyName) ?? '';
        const defaultImage = defaultCategoryImage(legacyName || group.name);
        return {
          ...group,
          subcategories: [...group.subcategories].sort((a, b) => a.localeCompare(b, 'zh-CN')),
          image: customImage || defaultImage, defaultImage, customImage: !!customImage
        };
      });
      return reply(200, { ...page, items, categories: categoryRows, categoryGroups, overviewImage: defaultCategoryImage('全部产品'), facets: { ...facets(products, ['category','unit']), industry: [...new Set(products.flatMap(p => p.industries || []))].sort((a,b)=>a.localeCompare(b,'zh-CN')) }, stats: { total: products.length, active: products.filter(p => !p.status || p.status === '在用').length, pending: products.filter(p => p.status === '待完善').length, categories: categories.size, categoryGroups: groups.length }, canManage: isCatalogManager(user) });
    }
    if (p === '/api/products/category-images' && method === 'PUT') {
      manager(user);
      const input = await body(req), category = String(input.category || '').trim(), image = String(input.image || '').trim();
      const groups = await groupsForRequest();
      if (!category || category.length > 100 || !groups.includes(category) && !(await loadActiveProducts()).some(product => product.category === category)) fail('产品分类不存在');
      if (image && !/^\/(?:uploads\/[A-Za-z0-9._-]+|category-images\/[A-Za-z0-9._-]+\.(?:png|jpe?g|webp))$/i.test(image)) fail('分类图片地址无效');
      const settings = await settingsForRequest();
      const id = createHash('sha256').update(category).digest('hex');
      const previous = settings.find(item => item.id === id);
      const setting = { ...previous, id, category, image, updatedAt: Date.now(), updatedBy: user.id, updatedByName: user.name };
      if (canUpsert()) await upsertCatalog({ 'product-category-settings': [setting] });
      else await commit({ 'product-category-settings': [...settings.filter(item => item.id !== id), setting] });
      audit(user, 'update', 'products', id, image ? `更新分类图片：${category}` : `恢复分类默认图片：${category}`);
      return reply(200, { ...setting, defaultImage: defaultCategoryImage(groupImageFallback.get(category) || category), customImage: !!image, previousImage: previous?.image || '' });
    }
    if (p === '/api/products/history' && method === 'GET') {
      const visible = await historyFor(user), rows = filterHistory(visible, url.searchParams);
      return reply(200, { ...paged(rows.map(publicHistoryRow), url.searchParams), facets: facets(visible, ['country', 'clientName', 'category', 'currency', 'kind', 'disposition']), years: [...new Set(visible.map(r => r.date?.slice(0, 4)).filter(Boolean))].sort().reverse(), stats: { total: visible.length, linked: visible.filter(r => r.disposition === 'linked').length, fee: visible.filter(r => r.disposition === 'fee').length, review: visible.filter(r => r.disposition === 'review').length }, canManage: isCatalogManager(user) });
    }
    if (p === '/api/products/documents' && method === 'GET') {
      const visible = await historyFor(user), ids = new Set(visible.flatMap(r => r.documentIds || []));
      const clients = await read('clients');
      const docs = visibleHistory(await read('product-documents'), user, clients).filter(d => isCatalogManager(user) || ids.has(d.id));
      const counts = new Map(); for (const r of visible) for (const id of r.documentIds || []) counts.set(id, (counts.get(id) || 0) + 1);
      return reply(200, { ...paged(filterHistory(docs, url.searchParams).map(d => ({ ...publicHistoryRow(d), detailCount: counts.get(d.id) || 0 })), url.searchParams), facets: facets(docs, ['clientName', 'country', 'currency', 'kind']) });
    }
    if (p === '/api/products/imports' && method === 'GET') {
      manager(user);
      const batches = await read('product-imports');
      return reply(200, batches.map(({ sourceColumns, documentColumns, ...record }) => record).sort((a, b) => b.importedAt - a.importedAt));
    }
    if (p === '/api/products/import-template' && method === 'GET') {
      manager(user); const s = await source();
      return reply(200, { columns: s.sourceColumns });
    }
    if (p === '/api/products/import-preview' && ['GET', 'POST'].includes(method)) {
      manager(user); const upload = method === 'POST' ? await body(req) : null;
      const s = upload ? uploadedQuoteSource(upload, await source()) : await source();
      const [all, history] = await Promise.all([loadAllProducts(), read('product-history')]);
      const plan = planImport(s, all, history, user);
      return reply(200, { batchId: s.batchId, counts: plan.counts, documents: s.docs.length, samples: plan.additions.slice(0, 12), sourceUrl: upload ? '' : SOURCE_URL, filename: s.filename || '历史报价导入', sourceGeneratedDate: '' });
    }
    if (p === '/api/products/import-history' && method === 'POST') {
      manager(user); const input = await body(req);
      const s = input.upload ? uploadedQuoteSource(input.upload, await source()) : await source();
      if (input.batchId !== s.batchId) fail('来源已变化，请重新预览', 409);
      const [all, history, documents, batches] = await Promise.all([loadAllProducts(), read('product-history'), read('product-documents'), read('product-imports')]);
      const plan = planImport(s, all, history, user), oldIds = new Set(history.map(r => r.id)), oldDocs = new Set(documents.map(d => d.id));
      const additions = plan.rows.filter(r => !oldIds.has(r.id));
      const newDocs = s.docs.filter(d => !oldDocs.has(d.id)).map(d => ({ ...d, owner: user.id, ownerName: user.name }));
      if (!additions.length && !newDocs.length) return reply(200, { imported: false, counts: plan.counts, batchId: s.batchId });
      const now = Date.now();
      const batch = { id: s.batchId, sourceUrl: input.upload ? '' : SOURCE_URL, filename: s.filename || '历史报价导入', format: input.upload?.format || 'workbuddy', sourceGeneratedDate: '', importedAt: now, importedBy: user.id, importedByName: user.name, sourceColumns: s.sourceColumns, documentColumns: s.documentColumns, counts: plan.counts, documents: s.docs.length };
      if (canUpsert()) {
        const upserts = { 'product-imports': [batch] };
        if (plan.additions.length) upserts.products = plan.additions;
        if (additions.length) upserts['product-history'] = additions;
        if (newDocs.length) upserts['product-documents'] = newDocs;
        await upsertCatalog(upserts);
      } else {
        await commit({ products: [...all, ...plan.additions], 'product-history': [...history, ...additions], 'product-documents': [...documents, ...newDocs], 'product-imports': [...batches.filter(b => b.id !== s.batchId), batch] });
      }
      audit(user, 'create', 'products', s.batchId, '历史报价导入：' + plan.counts.created + ' 个产品，' + additions.length + ' 条明细');
      return reply(201, { imported: true, counts: plan.counts, batchId: s.batchId });
    }
    if (p === '/api/products/bulk' && method === 'POST') {
      manager(user); const input = await body(req), ids = [...new Set(input.ids || [])];
      if (!ids.length || ids.length > 100) fail('请选择至多100个有效产品');
      const patch = {}; for (const k of ['category', 'categoryGroup', 'subcategory', 'status']) if (k in (input.patch || {})) patch[k] = input.patch[k];
      if (!Object.keys(patch).length) fail('请选择分类或状态');
      const normalized = validateProduct(patch, { name: '批量更新' }, await groupsForRequest()), now = Date.now();
      if (canUpsert()) {
        const targets = (await readProductsById(ids)).filter(p => !p.mergedInto);
        if (targets.length !== ids.length) fail('请选择至多100个有效产品');
        const updated = targets.map(p => ({ ...p, ...normalized, updatedAt: now }));
        await upsertCatalog({ products: updated });
        audit(user, 'update', 'products', '', auditProductBatch(targets, normalized));
      } else {
        const all = await loadAllProducts(), products = all.filter(x => !x.mergedInto);
        if (ids.some(id => !products.some(p => p.id === id))) fail('请选择至多100个有效产品');
        await write('products', all.map(p => ids.includes(p.id) ? { ...p, ...normalized, updatedAt: now } : p));
        audit(user, 'update', 'products', '', auditProductBatch(all.filter(p => ids.includes(p.id)), normalized));
      }
      return reply(200, { updated: ids.length });
    }
    if (p === '/api/products/merge' && method === 'POST') {
      manager(user); const input = await body(req);
      const ids = [...new Set(input.removeIds || [])];
      if (!input.keepId || !ids.length || ids.length > 50 || ids.includes(input.keepId)) fail('请选择保留产品和要合并的产品');
      const now = Date.now();
      let keep, sources;
      if (canUpsert()) {
        const fetched = (await readProductsById([input.keepId, ...ids])).filter(p => !p.mergedInto);
        keep = fetched.find(p => p.id === input.keepId);
        sources = fetched.filter(p => ids.includes(p.id));
        if (!keep || sources.length !== ids.length) fail('请选择保留产品和要合并的产品');
        const updatedKeep = { ...keep, aliases: [...new Set([...(keep.aliases || []), ...sources.flatMap(s => [s.name, ...(s.aliases || [])])])].filter(a => a !== keep.name), updatedAt: now };
        const updatedSources = sources.map(s => ({ ...s, status: '停用', mergedInto: keep.id, updatedAt: now }));
        const movedHistory = (await readHistoryByProductIds(ids)).map(r => ({ ...r, originalProductId: r.originalProductId || r.productId, productId: keep.id }));
        const upserts = { products: [updatedKeep, ...updatedSources] };
        if (movedHistory.length) upserts['product-history'] = movedHistory;
        await upsertCatalog(upserts);
      } else {
        const all = await loadAllProducts(), products = all.filter(x => !x.mergedInto);
        keep = products.find(p => p.id === input.keepId);
        if (!keep || ids.some(id => !products.some(p => p.id === id))) fail('请选择保留产品和要合并的产品');
        sources = products.filter(p => ids.includes(p.id));
        const updated = all.map(p => p.id === keep.id ? { ...p, aliases: [...new Set([...(p.aliases || []), ...sources.flatMap(s => [s.name, ...(s.aliases || [])])])].filter(a => a !== p.name), updatedAt: now } : ids.includes(p.id) ? { ...p, status: '停用', mergedInto: keep.id, updatedAt: now } : p);
        const history = (await read('product-history')).map(r => ids.includes(r.productId) ? { ...r, originalProductId: r.originalProductId || r.productId, productId: keep.id } : r);
        await commit({ products: updated, 'product-history': history });
      }
      const examples = sources.slice(0, 2).map(p => auditSubject('products', p)).join('、');
      audit(user, 'merge', 'products', keep.id, `合并 ${sources.length} 个产品至 ${auditSubject('products', keep)} · 来源 ${examples}${sources.length > 2 ? ' 等' : ''}`);
      return reply(200, { merged: ids.length, keepId: keep.id });
    }
    const reviewMatch = p.match(/^\/api\/products\/review\/([\w-]+)$/);
    if (reviewMatch && method === 'POST') {
      manager(user); const input = await body(req);
      let row, product, updatedRow;
      if (canUpsert()) {
        row = (await readHistoryByIds([reviewMatch[1]]))[0];
        if (!row) fail('历史明细不存在', 404);
        if (input.expectedDisposition && input.expectedDisposition !== row.disposition) fail('明细已被整理，请刷新后重试', 409);
        const upserts = {};
        if (input.action === 'link') {
          product = input.productId ? (await readProductsById([input.productId])).find(p => !p.mergedInto && p.status !== '停用') : null;
          if (!product) fail('产品不存在或已停用');
        } else if (input.action === 'create') {
          const fields = validateProduct(input.product, {}, await groupsForRequest());
          product = { ...fields, id: randomUUID(), createdAt: Date.now(), updatedAt: Date.now(), status: fields.status || '待完善', source: '历史报价整理', owner: user.id, ownerName: user.name };
          upserts.products = [product];
        } else if (input.action !== 'fee') fail('请选择关联产品、新建产品或服务费用');
        updatedRow = { ...row, disposition: product ? 'linked' : 'fee', productId: product?.id || null, reason: '人工整理', reviewedBy: user.id, reviewedAt: Date.now() };
        upserts['product-history'] = [updatedRow];
        await upsertCatalog(upserts);
      } else {
        const [all, history] = await Promise.all([loadAllProducts(), read('product-history')]);
        const products = all.filter(x => !x.mergedInto);
        const index = history.findIndex(r => r.id === reviewMatch[1]);
        if (index < 0) fail('历史明细不存在', 404);
        row = history[index]; if (input.expectedDisposition && input.expectedDisposition !== row.disposition) fail('明细已被整理，请刷新后重试', 409); let nextProducts = all;
        if (input.action === 'link') { product = products.find(p => p.id === input.productId && p.status !== '停用'); if (!product) fail('产品不存在或已停用'); }
        else if (input.action === 'create') {
          const fields = validateProduct(input.product, {}, await groupsForRequest());
          product = { ...fields, id: randomUUID(), createdAt: Date.now(), updatedAt: Date.now(), status: fields.status || '待完善', source: '历史报价整理', owner: user.id, ownerName: user.name };
          nextProducts = [...all, product];
        } else if (input.action !== 'fee') fail('请选择关联产品、新建产品或服务费用');
        updatedRow = history[index] = { ...row, disposition: product ? 'linked' : 'fee', productId: product?.id || null, reason: '人工整理', reviewedBy: user.id, reviewedAt: Date.now() };
        await commit({ products: nextProducts, 'product-history': history });
      }
      const decision = { link: '关联产品', create: '新建产品', fee: '标为服务费用' }[input.action];
      const target = product ? auditSubject('products', product) : '';
      audit(user, 'update', 'products', product?.id || row.id, ['整理历史报价明细', row.documentNo || row.quoteNo || row.id, decision, target].filter(Boolean).join(' · '));
      return reply(200, { row: publicHistoryRow(updatedRow), product });
    }
    const detail = p.match(/^\/api\/products\/([\w-]+)\/detail$/);
    if (detail && method === 'GET') {
      const [fetched, linked] = await Promise.all([readProductsById([detail[1]]), historyForProduct(user, detail[1])]);
      const product = fetched[0]; if (!product) fail('产品不存在', 404);
      const params = new URLSearchParams(url.searchParams); params.set('productId', product.id);
      const clients = new Map();
      for (const row of linked) if (row.clientName) {
        const key = JSON.stringify([row.clientName,row.country]);
        const c = clients.get(key) || { name: row.clientName, country: row.country, count: 0, latestDate: '' };
        c.count++; if (row.date > c.latestDate) c.latestDate = row.date; clients.set(key,c);
      }
      const prices = priceGroups(linked);
      const item = { ...categorized(product,await groupsForRequest()), completeness: completeness(product) };
      if (params.get('priceDisplay') === 'cny') {
        [item.displayPrice] = await convertPrices([catalogDisplayPrice(product, prices)]);
      }
      return reply(200, { relatedClients: [...clients.values()].sort((a,b)=>b.count-a.count), product: item, history: paged(filterHistory(linked, params).map(publicHistoryRow), params), prices, canManage: isCatalogManager(user) });
    }
    if (p === '/api/products' && method === 'GET') return reply(200, await loadActiveProducts());
    if (p === '/api/products' && method === 'POST') {
      const fields = validateProduct(await body(req), {}, await groupsForRequest()), now = Date.now();
      const product = { ...fields, id: randomUUID(), status: fields.status || '在用', owner: user.id, ownerName: user.name, createdAt: now, updatedAt: now };
      if (canUpsert()) await upsertCatalog({ products: [product] });
      else await write('products', [...(await loadAllProducts()), product]);
      audit(user, 'create', 'products', product.id, auditSummary('products', 'create', product));
      return reply(201, product);
    }
    const match = p.match(/^\/api\/products\/([\w-]+)$/);
    if (match && ['PUT', 'DELETE'].includes(method)) {
      if (canUpsert()) {
        const previous = (await readProductsById([match[1]]))[0];
        if (!previous) fail('产品不存在', 404);
        if (previous.mergedInto) fail('此产品已合并，请使用保留档案', 409);
        const input = method === 'DELETE' ? { status: '停用' } : await body(req);
        if ('expectedUpdatedAt' in input && input.expectedUpdatedAt !== previous.updatedAt) fail('产品已被修改，请刷新后重试', 409);
        const fields = validateProduct(input, previous, await groupsForRequest()), product = { ...previous, ...fields, updatedAt: Date.now() };
        await upsertCatalog({ products: [product] });
        audit(user, 'update', 'products', product.id, auditSummary('products', 'update', product, previous));
        return reply(200, product);
      }
      const all = await loadAllProducts();
      const index = all.findIndex(p => p.id === match[1]); if (index < 0) fail('产品不存在', 404);
      const previous = all[index]; if (previous.mergedInto) fail('此产品已合并，请使用保留档案', 409);
      const input = method === 'DELETE' ? { status: '停用' } : await body(req);
      if ('expectedUpdatedAt' in input && input.expectedUpdatedAt !== previous.updatedAt) fail('产品已被修改，请刷新后重试', 409);
      const fields = validateProduct(input, previous, await groupsForRequest()), product = { ...previous, ...fields, updatedAt: Date.now() };
      all[index] = product;
      await write('products', all);
      audit(user, 'update', 'products', product.id, auditSummary('products', 'update', product, previous));
      return reply(200, product);
    }
    return reply(404, { error: '产品接口不存在' });
  };
}
