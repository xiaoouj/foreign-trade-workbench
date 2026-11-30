import assert from 'node:assert/strict';
import test from 'node:test';
import { createCatalogExchange } from '../catalog-exchange.js';
import { createCatalogRoutes } from '../catalog-routes.js';
import { validateProduct } from '../product-catalog.js';

test('dated USD and EUR prices convert on their own date, with bounded earlier-rate fallback', async () => {
  const calls = [];
  const convert = createCatalogExchange({
    today: () => '2026-11-30',
    fetchRates: async input => {
      const params = new URL(input).searchParams;
      const currency = params.get('base');
      calls.push([currency, params.get('from'), params.get('to')]);
      return { ok:true, json:async () => [
        { date:'2023-12-29', base:currency, quote:'CNY', rate:8 },
        { date:'2024-01-02', base:currency, quote:'CNY', rate:currency === 'USD' ? 7.14 : 7.69 },
        { date:'2024-01-15', base:currency, quote:'CNY', rate:6.67 }
      ] };
    }
  });
  const rows = [
    { price:100, date:'2024-01-01', currency:'USD' },
    { price:100, date:'2024-01-02', currency:'USD' },
    { price:100, date:'2024-01-02', currency:'EUR' },
    { price:100, date:'2024-01-14', currency:'USD' },
    { price:100, currency:'USD' },
    { price:100, date:'2026-12-01', currency:'USD' },
    { price:100, date:'2024-01-03', currency:'' },
    { price:0, currency:'RMB' }
  ];
  const results = await convert(rows);
  assert.deepEqual(calls, [['USD','2023-12-25','2024-12-31'],['EUR','2023-12-25','2024-12-31']]);
  assert.deepEqual([results[0].cny,results[0].rateDate], [800,'2023-12-29']);
  assert.equal(results[1].cny, 100 * 7.14);
  assert.equal(results[2].cny, 100 * 7.69);
  assert.deepEqual(results.slice(3,7).map(row => row.fxStatus), ['missing','date','date','currency']);
  assert.equal(results[7].cny, 0);
  await convert(rows);
  assert.equal(calls.length, 2);
  const offline = createCatalogExchange({ today:()=>'2026-11-30', fetchRates:async()=>{throw new Error('offline');} });
  assert.deepEqual((await offline(rows.slice(0,1)))[0], {...rows[0],fxStatus:'unavailable'});
  assert.equal(validateProduct({name:'Test',priceDate:'2024-02-29'}).priceDate,'2024-02-29');
  assert.throws(()=>validateProduct({name:'Test',priceDate:'2023-02-29'}));
});

test('catalog display uses the selected quote date and leaves history groups and original manual prices intact', async () => {
  const data = {
    products:[{ id:'historical', name:'Historical' }, { id:'manual', name:'Manual', price:30, currency:'USD', priceDate:'2024-01-03' }],
    'product-history':[
      { id:'old', productId:'historical', date:'2024-01-01', currency:'USD', unit:'SET', unitPrice:120, disposition:'linked', kind:'客户对外报价' },
      { id:'new', productId:'historical', date:'2024-01-04', currency:'USD', unit:'SET', unitPrice:100, disposition:'linked', kind:'客户对外报价' }
    ]
  };
  const route = createCatalogRoutes({
    read: async key => data[key] || [],
    send: (res, _, payload) => { res.payload = payload; },
    convertPrices: async rows => rows.map(row => ({...row,cny:row.price * 8}))
  });
  const get = async resource => {
    const url = new URL(resource,'http://localhost');
    const res = {setHeader(){}};
    await route({},res,url,url.pathname,'GET',{id:'a',role:'admin'});
    return res.payload;
  };
  const { items } = await get('/api/products/catalog?priceDisplay=cny');
  assert.deepEqual(items[0].displayPrice,{price:100,max:undefined,currency:'USD',unit:'SET',date:'2024-01-04',kind:'客户对外报价',cny:800});
  assert.equal(items[0].prices[0].max,120);
  assert.equal(items[1].price,30);
  assert.equal(items[1].displayPrice.cny,240);
  assert.equal((await get('/api/products/manual/detail?priceDisplay=cny')).product.displayPrice.date,'2024-01-03');
  assert.equal((await get('/api/products/catalog')).items[0].displayPrice,undefined);
});
