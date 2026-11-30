import { createCatalogExchange } from './catalog-exchange.js';
import { dateOrBlank, numberOrNull } from './product-catalog.js';

const source = 'Frankfurter v2';
const shanghai = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Shanghai' });
const money = value => Math.round(value * 100) / 100;

export function exchangeCurrency(value) {
  const currency = String(value || 'USD').trim().toUpperCase();
  return currency === 'RMB' ? 'CNY' : currency;
}

export function orderExchangeTarget(order) {
  const currency = exchangeCurrency(order.currency);
  const created = new Date(typeof order.createdAt === 'string' && /^\d+$/.test(order.createdAt) ? Number(order.createdAt) : order.createdAt);
  const date = dateOrBlank(order.orderDate) || (created.getTime() > 0 ? shanghai.format(created) : '');
  return { currency, date };
}

function validRate(rate, {currency,date}) {
  return rate && rate.currency === currency && rate.date === date
    && dateOrBlank(rate.rateDate) && rate.rateDate <= date
    && Number.isFinite(rate.rate) && rate.rate > 0 && typeof rate.source === 'string' && rate.source;
}

export function createOrderExchange({ read, write, convert = createCatalogExchange(), now = Date.now }) {
  let rates = {};
  const retryAt = new Map();
  const keyOf = ({currency,date}) => currency + ':' + date;

  function snapshot(order, previous) {
    const target = orderExchangeTarget(order), amount = numberOrNull(order.amount);
    if (target.currency === 'CNY' || amount == null || amount < 0) return null;
    const rate = [previous, rates[keyOf(target)]].find(candidate => validRate(candidate, target));
    return rate ? {...rate, amountCny:money(amount * rate.rate)} : null;
  }

  function needsRate(order) {
    const {currency,date} = orderExchangeTarget(order);
    return /^[A-Z]{3}$/.test(currency) && currency !== 'CNY' && !!date && date <= shanghai.format(now())
      && numberOrNull(order.amount) > 0 && !snapshot(order, order.orderFx);
  }

  async function fill(rows) {
    const targets = new Map();
    for (const order of rows) {
      if (!needsRate(order)) continue;
      const target = orderExchangeTarget(order), key = keyOf(target);
      if ((retryAt.get(key) || 0) <= now()) targets.set(key, target);
    }
    // Bound concurrency by currency/year; each group shares one upstream response.
    const groups = groupTargets(targets.values());
    const batches = [...groups.values()];
    for (let i = 0; i < batches.length; i += 4) {
      const batch = batches.slice(i,i+4).flat();
      const result = await convert(batch.map(({currency,date}) => ({currency,date,price:1})));
      const next = {...rates};
      let changed = false;
      batch.forEach((target,index) => {
        const row = result[index], key = keyOf(target);
        const rate = {...target, rate:row?.rate, rateDate:row?.rateDate, source};
        if (validRate(rate,target)) {
          next[key] = rate;
          retryAt.delete(key);
          changed = true;
        } else {
          retryAt.set(key,now() + (row?.fxStatus === 'unavailable' ? 60000 : 60 * 60000));
        }
      });
      if (changed) {
        await write(next);
        rates = next;
      }
    }
  }

  return {
    async load() { rates = await read(); },
    fill,
    snapshot,
    needsRate
  };
}

function groupTargets(targets) {
  const groups = new Map();
  for (const target of targets) {
    const key = target.currency + ':' + target.date.slice(0,4);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(target);
  }
  return groups;
}
