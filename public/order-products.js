(function (root) {
  const {normalize, isFee} = root.FTWProductTaxonomy;
  const text = value => String(value ?? '').trim();
  const unitKey = value => {
    const key = normalize(value);
    if (/^(pcs?\.?|pieces?|个|件)$/.test(key)) return 'pc';
    if (/^(sets?|套)$/.test(key)) return 'set';
    return key;
  };
  function itemIdentity(line) {
    return {
      name: text(line.name || line.productName || line.product),
      model: text(line.model || line.description || line.desc || line.parameters),
      unit: text(line.unit)
    };
  }
  const linkedId = line => String(line.productId || line.productSnapshot?.id || '');
  const itemKey = line => {
    const {name, model, unit} = itemIdentity(line);
    return JSON.stringify([normalize(name),normalize(model),unitKey(unit),linkedId(line)]);
  };
  const isCharge = line => ['shipping','installation','tax','discount','service'].includes(normalize(line.type))
    || isFee(itemIdentity(line).name) || /^(tax|vat|discount|subtotal|total|税费|折扣|合计|总计)(?:\b|\s|$)/i.test(itemIdentity(line).name);

  function productMatcher(products) {
    const byId = new Map(), byName = new Map();
    function add(product) {
      byId.set(String(product.id),product);
      if (product.mergedInto) return;
      const names = product.names || [product.name,product.nameEn,product.code,...(product.aliases || [])];
      for (const name of new Set(names.map(normalize).filter(Boolean))) {
        if (!byName.has(name)) byName.set(name,[]);
        byName.get(name).push(product);
      }
    }
    for (const product of products) add(product);
    function byLink(id) {
      let product = byId.get(String(id)), seen = new Set();
      while (product?.mergedInto) {
        if (seen.has(product.id)) return null;
        seen.add(product.id);
        product = byId.get(String(product.mergedInto));
      }
      return product || null;
    }
    function match(line) {
      const id = linkedId(line);
      if (id) return {product:byLink(id), hasCandidates:true};
      const {name, model, unit} = itemIdentity(line);
      const candidates = byName.get(normalize(name)) || [];
      const spec = normalize(model), measure = unitKey(unit);
      const matches = candidates.filter(product => {
        if (product.status === '停用') return false;
        const sku = normalize(product.code);
        if (sku && sku === normalize(name)) return true;
        if (spec && spec !== normalize(product.model || product.description)) return false;
        return !unitKey(product.unit) || !measure || measure === unitKey(product.unit);
      });
      return {product:matches.length === 1 ? matches[0] : null, hasCandidates:candidates.length > 0, ambiguous:matches.length > 1};
    }
    return {add, byLink, match};
  }
  root.FTWOrderProducts = Object.freeze({itemIdentity, itemKey, linkedId, isCharge, productMatcher});
})(globalThis);
