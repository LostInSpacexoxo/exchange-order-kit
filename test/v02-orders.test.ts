import test from 'node:test';
import assert from 'node:assert/strict';
import { Socket } from 'node:net';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BinanceSpot, BinanceFutures, Bybit, Okx, Bitget } from '../src/clients.js';
import {
  mapOrderToSdkPayload as map,
  parseCanonicalSymbol,
  submitUnifiedOrder as submit,
  toExchangeSymbol,
  type UnifiedOrderRequest,
  type InstrumentRules,
  type MarketType,
} from '../src/index.js';
import { credentials, sdkTransport } from '../src/transport.js';

const venues = ['binance', 'bybit', 'okx', 'bitget'] as const;
type Venue = (typeof venues)[number];
const order: UnifiedOrderRequest = {
  exchange: 'binance',
  symbol: 'BTC/USDT',
  market: 'spot',
  side: 'buy',
  type: 'limit',
  price: '12.5',
  quantity: '0.3',
  clientOrderId: 'example42',
};
const context = { contractSize: '.01', referencePrice: '12.5' };
const symbol = 'BTCUSDT';
const clientOrderId = order.clientOrderId;
const bybit = { symbol, qty: '0.3', orderLinkId: clientOrderId };
const bitget = { symbol, clientOid: clientOrderId };
const mix = { productType: 'USDT-FUTURES', marginCoin: 'USDT', marginMode: 'crossed' };
const spotOkx = { instId: 'BTC-USDT', tdMode: 'cash', sz: '0.3', clOrdId: clientOrderId };
const swapOkx = {
  instId: 'BTC-USDT-SWAP',
  tdMode: 'cross',
  sz: '30',
  clOrdId: clientOrderId,
  reduceOnly: true,
};
type Fields = Record<string, unknown>;
interface MappingCase {
  venue: Venue;
  market: MarketType;
  client: string;
  method: string;
  limitBuy: Fields;
  marketSell: Fields;
  tifField: string;
  tifValues: [string, string, string, string];
}
const mappings: MappingCase[] = [
  {
    venue: 'binance',
    market: 'spot',
    client: 'MainClient',
    method: 'submitNewOrder',
    limitBuy: {
      symbol,
      quantity: '0.3',
      price: '12.5',
      side: 'BUY',
      type: 'LIMIT',
      newClientOrderId: clientOrderId,
    },
    marketSell: { symbol, quantity: '0.3', side: 'SELL', type: 'MARKET', newClientOrderId: clientOrderId },
    tifField: 'timeInForce',
    tifValues: ['GTC', 'IOC', 'FOK', 'LIMIT_MAKER'],
  },
  {
    venue: 'binance',
    market: 'perp',
    client: 'USDMClient',
    method: 'submitNewOrder',
    limitBuy: {
      symbol,
      quantity: 0.3,
      price: 12.5,
      side: 'BUY',
      type: 'LIMIT',
      newClientOrderId: clientOrderId,
      reduceOnly: 'true',
    },
    marketSell: {
      symbol,
      quantity: 0.3,
      side: 'SELL',
      type: 'MARKET',
      newClientOrderId: clientOrderId,
      reduceOnly: 'true',
    },
    tifField: 'timeInForce',
    tifValues: ['GTC', 'IOC', 'FOK', 'GTX'],
  },
  {
    venue: 'bybit',
    market: 'spot',
    client: 'RestClientV5',
    method: 'submitOrder',
    limitBuy: { ...bybit, category: 'spot', side: 'Buy', price: '12.5', orderType: 'Limit' },
    marketSell: {
      ...bybit,
      category: 'spot',
      side: 'Sell',
      orderType: 'Market',
      timeInForce: 'IOC',
      marketUnit: 'baseCoin',
    },
    tifField: 'timeInForce',
    tifValues: ['GTC', 'IOC', 'FOK', 'PostOnly'],
  },
  {
    venue: 'bybit',
    market: 'perp',
    client: 'RestClientV5',
    method: 'submitOrder',
    limitBuy: {
      ...bybit,
      category: 'linear',
      side: 'Buy',
      price: '12.5',
      orderType: 'Limit',
      reduceOnly: true,
    },
    marketSell: {
      ...bybit,
      category: 'linear',
      side: 'Sell',
      orderType: 'Market',
      timeInForce: 'IOC',
      reduceOnly: true,
    },
    tifField: 'timeInForce',
    tifValues: ['GTC', 'IOC', 'FOK', 'PostOnly'],
  },
  {
    venue: 'okx',
    market: 'spot',
    client: 'RestClient',
    method: 'submitOrder',
    limitBuy: { ...spotOkx, side: 'buy', px: '12.5' },
    marketSell: { ...spotOkx, side: 'sell', ordType: 'market', tgtCcy: 'base_ccy' },
    tifField: 'ordType',
    tifValues: ['limit', 'ioc', 'fok', 'post_only'],
  },
  {
    venue: 'okx',
    market: 'perp',
    client: 'RestClient',
    method: 'submitOrder',
    limitBuy: { ...swapOkx, side: 'buy', px: '12.5' },
    marketSell: { ...swapOkx, side: 'sell', ordType: 'market' },
    tifField: 'ordType',
    tifValues: ['limit', 'ioc', 'fok', 'post_only'],
  },
  {
    venue: 'bitget',
    market: 'spot',
    client: 'RestClientV2',
    method: 'spotSubmitOrder',
    limitBuy: { ...bitget, side: 'buy', orderType: 'limit', size: '0.3', price: '12.5' },
    marketSell: { ...bitget, side: 'sell', orderType: 'market', size: '0.3', force: 'gtc' },
    tifField: 'force',
    tifValues: ['gtc', 'ioc', 'fok', 'post_only'],
  },
  {
    venue: 'bitget',
    market: 'perp',
    client: 'RestClientV2',
    method: 'futuresSubmitOrder',
    limitBuy: {
      ...bitget,
      ...mix,
      side: 'buy',
      orderType: 'limit',
      size: '0.3',
      price: '12.5',
      reduceOnly: 'YES',
    },
    marketSell: { ...bitget, ...mix, side: 'sell', orderType: 'market', size: '0.3', reduceOnly: 'YES' },
    tifField: 'force',
    tifValues: ['gtc', 'ioc', 'fok', 'post_only'],
  },
];
for (const {
  venue: exchange,
  market,
  client,
  method,
  limitBuy,
  marketSell,
  tifField,
  tifValues,
} of mappings) {
  test(exchange + ' ' + market + ' exact SDK payloads for all order policies', () => {
    const limit = { ...order, market, exchange, reduceOnly: market === 'perp' || undefined };
    const tifs = ['GTC', 'IOC', 'FOK', 'POST_ONLY'] as const;
    for (const [i, timeInForce] of tifs.entries()) {
      const mapped = map({ ...limit, timeInForce }, context);
      assert.equal(mapped.clientClass, client);
      assert.equal(mapped.method, method);
      const field = tifValues[i] === 'LIMIT_MAKER' ? 'type' : tifField;
      assert.deepEqual(mapped.payload, { ...limitBuy, [field]: tifValues[i] });
    }
    const marketOrder = { ...limit, type: 'market' as const, price: undefined };
    assert.deepEqual(map({ ...marketOrder, side: 'sell' }, context).payload, marketSell);
    const buySide = { binance: 'BUY', bybit: 'Buy', okx: 'buy', bitget: 'buy' }[exchange];
    assert.deepEqual(map(marketOrder, context).payload, {
      ...marketSell,
      side: buySide,
      ...(exchange === 'bitget' && market === 'spot' && { size: '3.75' }),
    });
    assert.throws(() => map({ ...marketOrder, timeInForce: 'FOK' }, context), /Market orders require IOC/);
    if (market === 'spot')
      assert.throws(() => map({ ...limit, reduceOnly: true }, context), /requires a perpetual/);
  });
}
test('contract values, quote budgets and client ID restrictions', () => {
  assert.throws(() => map({ ...order, exchange: 'okx', market: 'perp' }), /per contract/);
  assert.throws(() => map({ ...order, exchange: 'okx', clientOrderId: 'invalid-id' }), /alphanumeric/);
  for (const exchange of ['binance', 'bybit'] as const)
    assert.throws(() => map({ ...order, exchange, clientOrderId: 'A'.repeat(37) }), /36 characters/);
  const buy: UnifiedOrderRequest = { ...order, type: 'market', price: undefined, exchange: 'bitget' };
  assert.throws(() => map(buy), /reference price/);
  const result = map(buy, { referencePrice: '2.345', quoteStepSize: '.01' });
  assert.ok(result.method === 'spotSubmitOrder' && result.payload.size === '0.7');
});

const ack = { orderId: '17' };
type PrivateCase = [Venue, MarketType, object, string, unknown, string, unknown, string, Fields];
const privateRoutes: PrivateCase[] = [
  [
    'binance',
    'spot',
    BinanceSpot.prototype,
    'getOpenOrders',
    [],
    'submitNewOrder',
    ack,
    'cancelOrder',
    { symbol, orderId: '17' },
  ],
  [
    'binance',
    'perp',
    BinanceFutures.prototype,
    'getAllOpenOrders',
    [],
    'submitNewOrder',
    ack,
    'cancelOrder',
    { symbol, orderId: '17' },
  ],
  [
    'bybit',
    'spot',
    Bybit.prototype,
    'getActiveOrders',
    { result: { list: [] } },
    'submitOrder',
    { result: ack },
    'cancelOrder',
    { category: 'spot', symbol, orderId: '17' },
  ],
  [
    'bybit',
    'perp',
    Bybit.prototype,
    'getActiveOrders',
    { result: { list: [] } },
    'submitOrder',
    { result: ack },
    'cancelOrder',
    { category: 'linear', symbol, orderId: '17' },
  ],
  [
    'okx',
    'spot',
    Okx.prototype,
    'getOrderList',
    [],
    'submitOrder',
    [{ sCode: '0', ordId: '17' }],
    'cancelOrder',
    { instId: 'BTC-USDT', ordId: '17' },
  ],
  [
    'okx',
    'perp',
    Okx.prototype,
    'getOrderList',
    [],
    'submitOrder',
    [{ sCode: '0', ordId: '17' }],
    'cancelOrder',
    { instId: 'BTC-USDT-SWAP', ordId: '17' },
  ],
  [
    'bitget',
    'spot',
    Bitget.prototype,
    'getSpotOpenOrders',
    [],
    'spotSubmitOrder',
    { data: ack },
    'spotCancelOrder',
    { symbol, orderId: '17' },
  ],
  [
    'bitget',
    'perp',
    Bitget.prototype,
    'getFuturesOpenOrders',
    { data: { entrustedList: null } },
    'futuresSubmitOrder',
    { data: ack },
    'futuresCancelOrder',
    { symbol, productType: 'USDT-FUTURES', marginCoin: 'USDT', orderId: '17' },
  ],
];
for (const [
  exchange,
  market,
  proto,
  open,
  empty,
  place,
  acknowledgment,
  cancel,
  cancelArgs,
] of privateRoutes) {
  test(exchange + ' ' + market + ' guarded submission and cancellation with SDK stubs', async (t) => {
    t.mock.method(Socket.prototype, 'connect', () => {
      throw Error('unexpected network call');
    });
    const suffixes = ['API_KEY', 'API_SECRET'];
    if (exchange === 'bitget' || exchange === 'okx') suffixes.push('API_PASSPHRASE');
    const names = suffixes.map((suffix) => exchange.toUpperCase() + '_' + suffix);
    for (const name of names) {
      const previous = process.env[name];
      delete process.env[name];
      t.after(() => {
        if (previous === undefined) delete process.env[name];
        else process.env[name] = previous;
      });
    }
    const pair = parseCanonicalSymbol(order.symbol, market);
    const request = { ...order, exchange, market, symbol: pair };
    const rules: InstrumentRules = {
      exchange,
      symbol: pair,
      market,
      exchangeSymbol: toExchangeSymbol(exchange, pair),
      stepSize: 0.001,
      tickSize: 0.01,
      contractSize: 0.01,
    };
    let countCalls = 0,
      submits = 0,
      cancels = 0;
    let rejectCount = false,
      atCap = false;
    const client = proto as Record<string, Function>;
    t.mock.method(client, open, async (params?: Fields) => {
      countCalls++;
      assert.equal(params?.symbol, undefined);
      assert.ok(Object.values(params ?? {}).every((v) => v !== undefined));
      if (atCap) {
        const rows = [{ ordId: '42', orderId: '42' }];
        if (exchange === 'bybit') return { result: { list: rows } };
        if (exchange === 'bitget')
          return { data: market === 'spot' ? rows : { entrustedList: rows, endId: '42' } };
        return rows;
      }
      if (rejectCount) throw Error(process.env[names[1]!]!);
      return exchange === 'bitget' && market === 'spot' ? { data: empty } : empty;
    });
    if (exchange === 'binance' && market === 'perp')
      t.mock.method(BinanceFutures.prototype, 'getOpenAlgoOrders', async () => []);
    const expected = map(request, context);
    const send = t.mock.method(client, place, async (payload: unknown) => {
      assert.ok(countCalls > 0);
      assert.deepEqual(payload, expected.payload);
      submits++;
      return acknowledgment;
    });
    t.mock.method(client, cancel, async (params: unknown) => {
      assert.deepEqual(params, cancelArgs);
      cancels++;
      return acknowledgment;
    });
    const opts = {
      rules,
      transport: (m: ReturnType<typeof map>) => sdkTransport(m, credentials(exchange, market)),
    };
    assert.equal((await submit(request, { ...opts, allowLive: true })).dryRun, true);
    assert.equal(countCalls, 0);
    const live = { ...opts, live: true, allowLive: true };
    await assert.rejects(submit(request, { ...live, allowLive: false }), /disabled/);
    await assert.rejects(submit(request, { ...live, allowLive: undefined }), /allowLive/);
    for (const name of names) {
      await assert.rejects(submit(request, live), new RegExp(name));
      process.env[name] = 'test-placeholder-' + name;
    }
    await assert.rejects(submit(request, { ...live, maxNotionalUsd: 3 }), /maxNotionalUsd/);
    assert.equal(countCalls, 0);
    rejectCount = true;
    await assert.rejects(submit(request, live), { message: 'Unable to verify open orders' });
    rejectCount = false;
    atCap = true;
    await assert.rejects(submit(request, { ...live, maxOpenOrders: 1 }), /maxOpenOrders/);
    atCap = false;
    assert.equal(submits, 0);
    const receipt = await submit(request, live);
    assert.ok(!receipt.dryRun);
    assert.equal(receipt.orderId, '17');
    assert.doesNotMatch(JSON.stringify(receipt), /test-placeholder/);
    await receipt.cancel();
    assert.equal(cancels, 0);
    await receipt.cancel({ live: true });
    assert.equal(cancels, 1);
    send.mock.mockImplementation(async () => {
      throw Error(process.env[names[1]!]!);
    });
    await assert.rejects(submit(request, live), {
      message: 'Submission unconfirmed. Reconcile with the exchange before retrying.',
    });
  });
}

test('Bybit counts multiple pages and both linear settlement coins', async (t) => {
  const calls: unknown[] = [];
  t.mock.method(
    Bybit.prototype,
    'getActiveOrders',
    async (params: { cursor?: string; settleCoin: string }) => {
      calls.push(params);
      return {
        result: { list: [{}], nextPageCursor: params.settleCoin === 'USDT' && !params.cursor ? 'page2' : '' },
      };
    },
  );
  const session = sdkTransport(map({ ...order, exchange: 'bybit', market: 'perp' }), {});
  assert.equal(await session.countOpenOrders(5), 3);
  assert.deepEqual(calls, [
    { category: 'linear', settleCoin: 'USDT', openOnly: 0, limit: 5 },
    { category: 'linear', settleCoin: 'USDT', openOnly: 0, limit: 4, cursor: 'page2' },
    { category: 'linear', settleCoin: 'USDC', openOnly: 0, limit: 3 },
  ]);
});
test('Bitget counts partially filled futures orders after an empty live page', async (t) => {
  const statuses: string[] = [];
  t.mock.method(Bitget.prototype, 'getFuturesOpenOrders', async (params: { status: string }) => {
    statuses.push(params.status);
    return { data: { entrustedList: params.status === 'live' ? null : [{ orderId: '42' }], endId: '42' } };
  });
  const session = sdkTransport(map({ ...order, exchange: 'bitget', market: 'perp' }), {});
  assert.equal(await session.countOpenOrders(5), 1);
  assert.deepEqual(statuses, ['live', 'partially_filled']);
});
test('OKX rejects individual submission and cancellation errors inside a response', async (t) => {
  const session = sdkTransport(map({ ...order, exchange: 'okx' }), {});
  t.mock.method(Okx.prototype, 'submitOrder', async () => [{ ordId: '17', sCode: '51000' }]);
  t.mock.method(Okx.prototype, 'cancelOrder', async () => [{ ordId: '18', sCode: '0' }]);
  await assert.rejects(session.submit(), /did not confirm/);
  await assert.rejects(session.cancel('17'), /did not confirm/);
});
test('CLI lists ten venues and order defaults to preview with stubbed public data', () => {
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const preload = `
    import { RestClient } from ${JSON.stringify(import.meta.resolve('okx-api'))};
    import net from 'node:net';
    net.Socket.prototype.connect = () => { throw Error('unexpected network call') };
    RestClient.prototype.getInstruments = async () => [{ instId: 'BTC-USDT', lotSz: '.01', minSz: '.01', tickSz: '.1' }];
  `;
  const run = (args: string[]) =>
    spawnSync(
      process.execPath,
      ['--import', 'data:text/javascript,' + encodeURIComponent(preload), cli, ...args],
      { encoding: 'utf8', env: {} },
    );
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /preview\|order/);
  assert.match(help.stdout, /gate, kucoin, coinbase, kraken, htx, hyperliquid, binance, bybit, okx, bitget/);
  const args = [
    'order',
    'okx',
    'BTC/USDT',
    '--type',
    'limit',
    '--side',
    'buy',
    '--price',
    '12',
    '--qty',
    '.3',
    '--client-order-id',
    'example42',
    '--tif',
    'POST_ONLY',
  ];
  const preview = run(args);
  assert.equal(preview.status, 0, preview.stderr);
  const result = JSON.parse(preview.stdout);
  assert.equal(result.dryRun, true);
  assert.equal(result.mapped.payload.ordType, 'post_only');
  assert.equal(result.mapped.payload.clOrdId, 'example42');
  const denied = run([...args, '--live']);
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /Missing environment variable OKX_API_KEY/);
  const invalid = run(['rules', 'bitget', 'BTC/USDC:USDC']);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /perpetuals require USDT/);
});
