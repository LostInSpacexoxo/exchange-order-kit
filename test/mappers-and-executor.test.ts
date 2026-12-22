import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseCanonicalSymbol,
  mapOrderToSdkPayload as map,
  validateUnifiedOrder,
  submitUnifiedOrder as submit,
  type UnifiedOrderRequest,
  type InstrumentRules,
  type ExchangeId,
  type MarketType,
  type TransportFactory,
} from '../src/index.js';

const base: UnifiedOrderRequest = {
  exchange: 'gate',
  symbol: 'BTC/USDT',
  market: 'spot',
  side: 'buy',
  type: 'limit',
  quantity: '0.3',
  price: '12.50',
};
const rules: InstrumentRules = {
  exchange: 'gate',
  symbol: parseCanonicalSymbol(base.symbol),
  market: 'spot',
  exchangeSymbol: 'BTC_USDT',
  tickSize: 0.1,
  stepSize: 0.1,
};
const id = 'kit-example';
const hex = '0x' + 'ab'.repeat(16);
const fixtures: [ExchangeId, MarketType, string, string, string, object][] = [
  [
    'gate',
    'spot',
    'BTC/USDT',
    'RestClient',
    'submitSpotOrder',
    {
      currency_pair: 'BTC_USDT',
      account: 'spot',
      side: 'buy',
      type: 'limit',
      amount: '0.3',
      price: '12.5',
      time_in_force: 'gtc',
      text: 't-' + id,
    },
  ],
  [
    'gate',
    'perp',
    'BTC/USDT',
    'RestClient',
    'submitFuturesOrder',
    { settle: 'usdt', contract: 'BTC_USDT', size: 3, price: '12.5', tif: 'gtc', text: 't-' + id },
  ],
  [
    'kucoin',
    'spot',
    'BTC/USDT',
    'SpotClient',
    'submitHFOrder',
    {
      symbol: 'BTC-USDT',
      clientOid: id,
      type: 'limit',
      side: 'buy',
      size: '0.3',
      price: '12.5',
      timeInForce: 'GTC',
    },
  ],
  [
    'kucoin',
    'perp',
    'BTC/USDT',
    'FuturesClient',
    'submitOrder',
    {
      symbol: 'XBTUSDTM',
      clientOid: id,
      type: 'limit',
      side: 'buy',
      size: 3,
      price: '12.5',
      timeInForce: 'GTC',
    },
  ],
  [
    'coinbase',
    'spot',
    'BTC/USD',
    'CBAdvancedTradeClient',
    'submitOrder',
    {
      client_order_id: id,
      product_id: 'BTC-USD',
      side: 'BUY',
      order_configuration: { limit_limit_gtc: { base_size: '0.3', limit_price: '12.5', post_only: false } },
    },
  ],
  [
    'coinbase',
    'perp',
    'BTC/USD',
    'CBAdvancedTradeGlobalClient',
    'submitBuy',
    {
      instrument_name: 'BTC_USDC-PERPETUAL',
      amount: 0.3,
      type: 'limit',
      price: 12.5,
      label: id,
      time_in_force: 'good_til_cancelled',
    },
  ],
  [
    'kraken',
    'spot',
    'BTC/USD',
    'SpotClient',
    'submitOrder',
    {
      pair: 'BTC/USD',
      type: 'buy',
      ordertype: 'limit',
      volume: '0.3',
      price: '12.5',
      cl_ord_id: id,
      timeinforce: 'GTC',
    },
  ],
  [
    'kraken',
    'perp',
    'BTC/USD',
    'DerivativesClient',
    'submitOrder',
    { symbol: 'PF_XBTUSD', side: 'buy', size: 3, limitPrice: 12.5, orderType: 'lmt', cliOrdId: id },
  ],
  [
    'htx',
    'spot',
    'BTC/USDT',
    'SpotClient',
    'submitOrder',
    {
      'account-id': 'test-account',
      symbol: 'btcusdt',
      type: 'buy-limit',
      amount: '0.3',
      price: '12.5',
      'client-order-id': id,
    },
  ],
  [
    'htx',
    'perp',
    'BTC/USDT',
    'FuturesClient',
    'submitLinearSwapIsolatedOrder',
    {
      contract_code: 'BTC-USDT',
      volume: 3,
      direction: 'buy',
      price: '12.5',
      lever_rate: 1,
      offset: 'both',
      order_price_type: 'limit',
      client_order_id: 42,
    },
  ],
  [
    'hyperliquid',
    'spot',
    'PURR/USDC',
    'RestClient',
    'submitLimitOrder',
    {
      symbol: 'PURR/USDC',
      side: 'buy',
      size: '0.3',
      clientOrderId: hex,
      price: '12.5',
      timeInForce: 'GTC',
      postOnly: false,
    },
  ],
  [
    'hyperliquid',
    'perp',
    'BTC/USDC',
    'RestClient',
    'submitLimitOrder',
    {
      symbol: 'BTC',
      side: 'buy',
      size: '0.3',
      clientOrderId: hex,
      price: '12.5',
      timeInForce: 'GTC',
      postOnly: false,
    },
  ],
];
for (const [exchange, market, symbol, client, method, payload] of fixtures) {
  test('exact ' + exchange + ' ' + market + ' SDK arguments', () => {
    const clientOrderId =
      exchange === 'hyperliquid' ? hex : exchange === 'htx' && market === 'perp' ? '42' : id;
    const m = map(
      { ...base, exchange, market, symbol, clientOrderId },
      { contractSize: '0.1', accountId: 'test-account' },
    );
    assert.equal(m.clientClass, client);
    assert.equal(m.method, method);
    assert.deepEqual(m.payload, payload);
  });
}
test('market-buy quote budgets, TIF and unsupported combinations', () => {
  for (const exchange of ['gate', 'htx'] as const) {
    const order = { ...base, exchange, type: 'market' as const, price: undefined };
    assert.throws(() => map(order), /reference price/);
    const m = map(order, { referencePrice: 12.5 });
    assert.ok('amount' in m.payload && m.payload.amount === '3.75');
  }
  const perp = { ...base, market: 'perp' as const, reduceOnly: true, side: 'sell' as const };
  const m = map(perp, { contractSize: 0.1 });
  assert.ok(m.method === 'submitFuturesOrder' && m.payload.size === -3 && m.payload.reduce_only);
  const post = map({ ...base, timeInForce: 'POST_ONLY' });
  assert.ok(post.method === 'submitSpotOrder' && post.payload.time_in_force === 'poc');
  assert.throws(() => map({ ...perp, exchange: 'kucoin', timeInForce: 'FOK' }), /FOK/);
  assert.throws(
    () => map({ ...perp, exchange: 'hyperliquid', symbol: 'BTC/USDC', timeInForce: 'FOK' }),
    /FOK/,
  );
  for (const change of [
    { price: 0 },
    { quantity: NaN },
    { reduceOnly: true },
    { type: 'market' },
    { symbol: 'BTC-PERP' },
  ]) {
    assert.throws(() => validateUnifiedOrder({ ...base, ...change } as UnifiedOrderRequest));
  }
});

const failTransport: TransportFactory = () => {
  throw new Error('unexpected private call');
};
test('default preview, cap checks, exact boundary and unpriced quotes', async () => {
  const options = { rules, transport: failTransport };
  assert.equal((await submit(base, options)).dryRun, true);
  await assert.rejects(submit({ ...base, quantity: 9 }, options), /maxNotionalUsd/);
  assert.equal((await submit({ ...base, quantity: 8 }, options)).notionalUsd, '100');
  await assert.rejects(
    submit({ ...base, type: 'market', price: undefined, quantity: 1 }, { ...options, referencePrice: 101 }),
    /maxNotionalUsd/,
  );
  await assert.rejects(submit(base, { ...options, dryRun: false }), /Explicit live/);
  await assert.rejects(submit(base, { ...options, live: true, allowLive: false }), /disabled/);
  await assert.rejects(submit(base, { ...options, maxOpenOrders: NaN }), /maxOpenOrders/);
  await assert.rejects(submit({ ...base, symbol: 'BTC/EUR' }, options), /quoteToUsd/);
});

function withFakeGateKeys() {
  const names = ['GATE_API_KEY', 'GATE_API_SECRET'] as const;
  const previous = names.map((k) => process.env[k]);
  names.forEach((k) => {
    process.env[k] = 'local-test-placeholder-' + k;
  });
  return () =>
    names.forEach((k, i) => {
      if (previous[i] === undefined) delete process.env[k];
      else process.env[k] = previous[i];
    });
}
test('live preflight fails closed, sanitizes errors, and cancels only the acknowledged ID', async (t) => {
  t.after(withFakeGateKeys());
  const cancelled: string[] = [];
  let submissions = 0,
    openCount = 5;
  const options = {
    live: true,
    rules,
    transport: () => ({
      countOpenOrders: async () => openCount,
      submit: async () => {
        submissions++;
        return 'owned-order';
      },
      cancel: async (id: string) => {
        cancelled.push(id);
      },
    }),
  };
  for (const value of [5, 10, NaN, -1, 0.5]) {
    openCount = value;
    await assert.rejects(submit(base, options), /maxOpenOrders/);
  }
  assert.equal(submissions, 0);
  openCount = 4;
  const placed = await submit(base, options);
  assert.ok(!placed.dryRun);
  assert.equal(submissions, 1);
  assert.equal(JSON.stringify(placed).includes('local-test-placeholder'), false);
  assert.equal((await placed.cancel()).dryRun, true);
  assert.deepEqual(cancelled, []);
  placed.orderId = 'unrelated-order';
  await Promise.all([placed.cancel({ live: true }), placed.cancel({ live: true })]);
  assert.deepEqual(cancelled, ['owned-order']);
  await assert.rejects(
    submit(base, {
      ...options,
      transport: () => ({
        ...options.transport(),
        submit: async () => {
          throw new Error(process.env.GATE_API_SECRET);
        },
      }),
    }),
    (e: Error) => e.message.includes('unconfirmed') && !e.message.includes('local-test-placeholder'),
  );
});
test('overlapping account checks cannot both submit', async (t) => {
  t.after(withFakeGateKeys());
  let unlock!: () => void;
  const blocked = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  const options = {
    live: true,
    rules,
    transport: () => ({
      countOpenOrders: async () => {
        await blocked;
        return 0;
      },
      submit: async () => 'owned',
      cancel: async () => {},
    }),
  };
  const first = submit(base, options);
  await assert.rejects(submit(base, options), /Concurrent/);
  unlock();
  assert.equal((await first).dryRun, false);
});

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
function invoke(args: string[], preload?: string, env: NodeJS.ProcessEnv = {}) {
  const prefix = preload ? ['--import', 'data:text/javascript,' + encodeURIComponent(preload)] : [];
  return spawnSync(process.execPath, [...prefix, cli, ...args], { env, encoding: 'utf8' });
}
test('CLI symbol, usage and Hyperliquid disclosure before credentials', () => {
  assert.equal(invoke(['symbol', 'kucoin', 'BTC/USDT', '--market', 'perp']).stdout.trim(), 'XBTUSDTM');
  assert.equal(invoke(['symbol', 'gate', 'BTC/USDT', '--live']).status, 1);
  const r = invoke([
    'preview',
    'hyperliquid',
    'BTC-PERP',
    '--type',
    'limit',
    '--price',
    '10',
    '--qty',
    '1',
    '--side',
    'buy',
    '--live',
  ]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /referral code.*0\.1% builder fee/);
  assert.match(r.stderr, /Missing environment variable/);
});
test('CLI default preview and live Gate dispatch use only local SDK stubs', () => {
  const preload = `
    import { RestClient } from ${JSON.stringify(import.meta.resolve('gateio-api'))};
    import net from 'node:net';
    net.Socket.prototype.connect = () => { throw Error('network disabled in CLI test') };
    RestClient.prototype.getSpotCurrencyPair = async () => ({ precision: 1, amount_precision: 1 });
    RestClient.prototype.getSpotOpenOrders = async () => [];
    RestClient.prototype.submitSpotOrder = async p => {
      if (p.currency_pair !== 'BTC_USDT' || p.amount !== '0.3') throw Error('wrong payload');
      return {id:'local-id'};
    };
  `;
  const args = [
    'preview',
    'gate',
    'BTC/USDT',
    '--side',
    'buy',
    '--type',
    'limit',
    '--qty',
    '0.3',
    '--price',
    '12.50',
  ];
  const preview = invoke(args, preload);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(JSON.parse(preview.stdout).dryRun, true);
  const live = invoke([...args, '--live'], preload, {
    GATE_API_KEY: 'fake-local-key',
    GATE_API_SECRET: 'fake-local-secret',
  });
  assert.equal(live.status, 0, live.stderr);
  assert.equal(JSON.parse(live.stdout).orderId, 'local-id');
  assert.doesNotMatch(live.stdout + live.stderr, /fake-local/);
});

test('all private SDK routes count before submit and cancel the exchange-assigned ID', async (t) => {
  const { Socket } = await import('node:net');
  t.mock.method(Socket.prototype, 'connect', () => {
    throw new Error('Network disabled for private SDK tests');
  });
  const {
    Gate,
    KuSpot,
    KuFutures,
    Coinbase,
    CoinbaseGlobal,
    KrakenSpot,
    KrakenFutures,
    HtxSpot,
    HtxFutures,
    Hyperliquid,
  } = await import('../src/clients.js');
  const { sdkTransport } = await import('../src/transport.js');
  type Stub = [method: string, response: unknown];
  type Scenario = [
    exchange: ExchangeId,
    market: MarketType,
    client: object,
    count: Stub,
    submit: Stub,
    cancel: Stub,
  ];
  const scenarios: Scenario[] = [
    [
      'gate',
      'spot',
      Gate.prototype,
      ['getSpotOpenOrders', []],
      ['submitSpotOrder', { id: '17' }],
      ['cancelSpotOrder', { id: '17' }],
    ],
    [
      'gate',
      'perp',
      Gate.prototype,
      ['getFuturesOrders', []],
      ['submitFuturesOrder', { id: 17 }],
      ['cancelFuturesOrder', { id: 17 }],
    ],
    [
      'kucoin',
      'spot',
      KuSpot.prototype,
      ['getHFActiveSymbols', { data: { symbols: [] } }],
      ['submitHFOrder', { data: { orderId: '17' } }],
      ['cancelHFOrder', { data: { orderId: '17' } }],
    ],
    [
      'kucoin',
      'perp',
      KuFutures.prototype,
      ['getOrders', { data: { totalNum: 0 } }],
      ['submitOrder', { data: { orderId: '17' } }],
      ['cancelOrderById', { data: { cancelledOrderIds: ['17'] } }],
    ],
    [
      'coinbase',
      'spot',
      Coinbase.prototype,
      ['getOrders', { orders: [], has_next: false }],
      ['submitOrder', { success: true, success_response: { order_id: '17' } }],
      ['cancelOrders', { results: [{ success: true }] }],
    ],
    [
      'coinbase',
      'perp',
      CoinbaseGlobal.prototype,
      ['getOpenOrders', []],
      ['submitBuy', { order: { order_id: '17', order_state: 'open' } }],
      ['cancelOrder', { order_state: 'cancelled' }],
    ],
    [
      'kraken',
      'spot',
      KrakenSpot.prototype,
      ['getOpenOrders', { result: { open: {} } }],
      ['submitOrder', { result: { txid: ['17'] } }],
      ['cancelOrder', { result: { count: 1 } }],
    ],
    [
      'kraken',
      'perp',
      KrakenFutures.prototype,
      ['getOpenOrders', { openOrders: [] }],
      ['submitOrder', { sendStatus: { status: 'placed', order_id: '17' } }],
      ['cancelOrder', { cancelStatus: { status: 'cancelled' } }],
    ],
    [
      'htx',
      'spot',
      HtxSpot.prototype,
      ['getOpenOrders', { data: [] }],
      ['submitOrder', { data: '17' }],
      ['cancelOrderById', { data: '17' }],
    ],
    [
      'htx',
      'perp',
      HtxFutures.prototype,
      ['getLinearSwapIsolatedOpenOrders', { data: { total_size: 0 } }],
      ['submitLinearSwapIsolatedOrder', { data: { order_id_str: '17' } }],
      ['cancelLinearSwapIsolatedOrder', { data: { successes: '17' } }],
    ],
    [
      'hyperliquid',
      'spot',
      Hyperliquid.prototype,
      ['getOpenOrders', []],
      ['submitLimitOrder', { status: 'ok', response: { data: { statuses: [{ resting: { oid: 17 } }] } } }],
      ['cancelOrders', { status: 'ok', response: { data: { statuses: ['success'] } } }],
    ],
    [
      'hyperliquid',
      'perp',
      Hyperliquid.prototype,
      ['getOpenOrders', []],
      ['submitMarketOrder', { status: 'ok', response: { data: { statuses: [{ filled: { oid: 17 } }] } } }],
      ['cancelOrders', { status: 'ok', response: { data: { statuses: ['success'] } } }],
    ],
    [
      'coinbase',
      'perp',
      CoinbaseGlobal.prototype,
      ['getOpenOrders', []],
      ['submitSell', { order: { order_id: '17', order_state: 'open' } }],
      ['cancelOrder', { order_state: 'cancelled' }],
    ],
  ];
  for (const [exchange, market, client, open, place, cancel] of scenarios) {
    const symbol = fixtures.find((f) => f[0] === exchange && f[1] === market)![2];
    await t.test(exchange + ' ' + market + ' ' + place[0], async (t) => {
      const mapped = map(
        {
          ...base,
          exchange,
          market,
          symbol,
          side: place[0] === 'submitSell' ? 'sell' : 'buy',
          ...(place[0] === 'submitMarketOrder' && { type: 'market', price: undefined }),
        },
        { contractSize: 0.1, accountId: 'test-account', referencePrice: 12.5 },
      );
      const calls: string[] = [];
      for (const [method, response] of [open, place, cancel]) {
        t.mock.method(
          client as Record<string, (...args: unknown[]) => unknown>,
          method,
          async (params: unknown) => {
            calls.push(method);
            if (method === place[0]) assert.deepEqual(params, mapped.payload);
            if (method === cancel[0]) assert.match(JSON.stringify(params), /\b17\b/);
            return response;
          },
        );
      }
      const keys =
        exchange === 'hyperliquid'
          ? { privateKey: '0x' + randomBytes(32).toString('hex') }
          : {
              apiKey: 'local-placeholder',
              apiSecret: 'local-placeholder',
              apiPassphrase: 'local-placeholder',
            };
      const session = sdkTransport(mapped, keys);
      assert.equal(await session.countOpenOrders(5), 0);
      assert.equal(await session.submit(), '17');
      await session.cancel('17');
      assert.equal(calls[0], open[0]);
      assert.deepEqual(calls.slice(-2), [place[0], cancel[0]]);
    });
  }
});
