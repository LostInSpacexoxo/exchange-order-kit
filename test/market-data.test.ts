import assert from 'node:assert/strict';
import test from 'node:test';
import { Socket } from 'node:net';
import { BinanceSpot, BinanceFutures, Bybit, Okx, Bitget } from '../src/clients.js';
import {
  fetchInstrumentRules,
  fetchTopOfBook,
  roundOrderToInstrument,
  parseCanonicalSymbol,
  type UnifiedOrderRequest,
  type InstrumentRules,
} from '../src/index.js';

const symbol = 'BTCUSDT';
const spot = { symbol };
const futures = { symbol, productType: 'USDT-FUTURES' };
const spotV5 = { symbol, category: 'spot' };
const linearV5 = { symbol, category: 'linear' };
const spotOkx = { instId: 'BTC-USDT', instType: 'SPOT' };
const swapOkx = { instId: 'BTC-USDT-SWAP', instType: 'SWAP' };
const levels = { bids: [['99', '1']], asks: [['101', '1']] };
const v5Book = { result: { b: levels.bids, a: levels.asks } };
const ticker = { data: [{ symbol, bidPr: '99', askPr: '101' }] };
const filters = [
  { filterType: 'LOT_SIZE', stepSize: '.001', minQty: '.002' },
  { filterType: 'PRICE_FILTER', tickSize: '.05' },
];
const baseRules = { tickSize: 0.05, stepSize: 0.001, minQuantity: 0.002, minNotional: 5 };
const binanceBook = ['getOrderBook', { symbol, limit: 5 }, levels] as const;
type Call = readonly [method: string, params: unknown, result: unknown];
type Case = [
  exchange: UnifiedOrderRequest['exchange'],
  market: UnifiedOrderRequest['market'],
  prototype: object,
  rules: Call,
  book: Call,
  expected: Partial<InstrumentRules>,
];
const cases: Case[] = [
  [
    'binance',
    'spot',
    BinanceSpot.prototype,
    [
      'getExchangeInfo',
      spot,
      {
        symbols: [
          {
            symbol,
            baseAsset: 'BTC',
            quoteAsset: 'USDT',
            filters: [
              ...filters,
              { filterType: 'NOTIONAL', minNotional: '5', applyMinToMarket: false },
              { filterType: 'MARKET_LOT_SIZE', stepSize: '.01', minQty: '.03' },
            ],
          },
        ],
      },
    ],
    binanceBook,
    { ...baseRules, marketStepSize: 0.01, marketMinQuantity: 0.03, marketMinNotional: 0 },
  ],
  [
    'binance',
    'perp',
    BinanceFutures.prototype,
    [
      'getExchangeInfo',
      undefined,
      {
        symbols: [
          {
            symbol,
            baseAsset: 'BTC',
            quoteAsset: 'USDT',
            contractType: 'PERPETUAL',
            filters: [...filters, { filterType: 'MIN_NOTIONAL', notional: '5' }],
          },
        ],
      },
    ],
    binanceBook,
    baseRules,
  ],
  [
    'bybit',
    'spot',
    Bybit.prototype,
    [
      'getInstrumentsInfo',
      spotV5,
      {
        result: {
          list: [
            {
              symbol,
              baseCoin: 'BTC',
              quoteCoin: 'USDT',
              priceFilter: { tickSize: '.05' },
              lotSizeFilter: { basePrecision: '.001', minOrderQty: '1', minOrderAmt: '5' },
            },
          ],
        },
      },
    ],
    ['getOrderbook', { ...spotV5, limit: 1 }, v5Book],
    { ...baseRules, minQuantity: 0.001 },
  ],
  [
    'bybit',
    'perp',
    Bybit.prototype,
    [
      'getInstrumentsInfo',
      linearV5,
      {
        result: {
          list: [
            {
              symbol,
              baseCoin: 'BTC',
              quoteCoin: 'USDT',
              contractType: 'LinearPerpetual',
              priceFilter: { tickSize: '.05' },
              lotSizeFilter: { qtyStep: '.001', minOrderQty: '.002', minNotionalValue: '5' },
            },
          ],
        },
      },
    ],
    ['getOrderbook', { ...linearV5, limit: 1 }, v5Book],
    baseRules,
  ],
  [
    'okx',
    'spot',
    Okx.prototype,
    ['getInstruments', spotOkx, [{ ...spotOkx, tickSz: '.05', lotSz: '.001', minSz: '.002' }]],
    ['getOrderBook', { instId: spotOkx.instId, sz: '1' }, [levels]],
    { tickSize: 0.05, stepSize: 0.001, minQuantity: 0.002 },
  ],
  [
    'okx',
    'perp',
    Okx.prototype,
    [
      'getInstruments',
      swapOkx,
      [
        {
          ...swapOkx,
          tickSz: '.05',
          lotSz: '.1',
          minSz: '.2',
          ctType: 'linear',
          ctVal: '.01',
          ctValCcy: 'BTC',
          settleCcy: 'USDT',
        },
      ],
    ],
    ['getOrderBook', { instId: swapOkx.instId, sz: '1' }, [levels]],
    { tickSize: 0.05, stepSize: 0.001, minQuantity: 0.002, contractSize: 0.01 },
  ],
  [
    'bitget',
    'spot',
    Bitget.prototype,
    [
      'getSpotSymbolInfo',
      spot,
      {
        data: [
          {
            symbol,
            baseCoin: 'BTC',
            quoteCoin: 'USDT',
            pricePrecision: '2',
            quantityPrecision: '3',
            quotePrecision: '6',
            minTradeAmount: '.002',
            minTradeUSDT: '5',
          },
        ],
      },
    ],
    ['getSpotTicker', spot, ticker],
    { ...baseRules, tickSize: 0.01, minQuantity: 0.001, quoteStepSize: 0.000001 },
  ],
  [
    'bitget',
    'perp',
    Bitget.prototype,
    [
      'getFuturesContractConfig',
      futures,
      {
        data: [
          {
            symbol,
            baseCoin: 'BTC',
            quoteCoin: 'USDT',
            symbolType: 'perpetual',
            priceEndStep: '5',
            pricePlace: '2',
            sizeMultiplier: '.001',
            minTradeNum: '.002',
            minTradeUSDT: '5',
          },
        ],
      },
    ],
    ['getFuturesTicker', futures, ticker],
    baseRules,
  ],
];
for (const [exchange, market, prototype, rulesCall, bookCall, expected] of cases) {
  test(exchange + ' ' + market + ' public client, decimal increments and minima', async (t) => {
    t.mock.method(Socket.prototype, 'connect', () => {
      throw Error('unexpected network call');
    });
    for (const [method, params, response] of [rulesCall, bookCall]) {
      t.mock.method(prototype as Record<string, Function>, method, async (actual: unknown) => {
        assert.deepEqual(actual, params);
        return response;
      });
    }
    const pair = parseCanonicalSymbol('BTC/USDT', market);
    const rules = await fetchInstrumentRules(exchange, pair);
    const book = await fetchTopOfBook(exchange, pair);
    const exchangeSymbol = exchange === 'okx' ? (market === 'spot' ? spotOkx : swapOkx).instId : symbol;
    assert.deepEqual(rules, {
      exchange,
      market,
      symbol: pair,
      exchangeSymbol,
      ...expected,
      priceDecimals: 2,
      quantityDecimals: 3,
    });
    assert.equal(book.bid, 99);
    assert.equal(book.ask, 101);
    assert.equal(book.mid, 100);
    assert.equal(book.spreadBps, 200);
    const order: UnifiedOrderRequest = {
      exchange,
      market,
      symbol: pair,
      side: 'sell',
      type: 'limit',
      quantity: '.0509',
      price: '100.001',
    };
    const rounded = roundOrderToInstrument(order, rules);
    assert.equal(rounded.quantity, 0.05);
    assert.equal(rounded.price, 100 + rules.tickSize);
    assert.throws(() => roundOrderToInstrument({ ...order, quantity: '.0009' }, rules), /minimum quantity/);
    if (expected.minNotional)
      assert.throws(() => roundOrderToInstrument({ ...order, price: '5' }, rules), /minimum notional/);
    if (rules.marketStepSize) {
      const marketOrder = { ...order, price: undefined, type: 'market' as const };
      assert.equal(roundOrderToInstrument({ ...marketOrder, quantity: '.035' }, rules, 1).quantity, 0.03);
      assert.throws(
        () => roundOrderToInstrument({ ...marketOrder, quantity: '.029' }, rules, 1),
        /minimum quantity/,
      );
    }
  });
}
test('Bitget non-dollar spot minima use the quote-to-USD conversion', async (t) => {
  t.mock.method(Bitget.prototype, 'getSpotSymbolInfo', async () => ({
    data: [
      {
        symbol: 'ETHBTC',
        baseCoin: 'ETH',
        quoteCoin: 'BTC',
        pricePrecision: '5',
        quantityPrecision: '3',
        quotePrecision: '6',
        minTradeUSDT: '5',
      },
    ],
  }));
  const rules = await fetchInstrumentRules('bitget', 'ETH/BTC');
  assert.equal(rules.minNotionalUsd, 5);
  assert.equal(rules.minNotional, undefined);
  const order: UnifiedOrderRequest = {
    exchange: 'bitget',
    symbol: 'ETH/BTC',
    market: 'spot',
    side: 'buy',
    type: 'limit',
    quantity: '.1',
    price: '.001',
  };
  assert.deepEqual(roundOrderToInstrument(order, rules, undefined, 50000), {
    ...order,
    quantity: 0.1,
    price: 0.001,
  });
  assert.throws(() => roundOrderToInstrument(order, rules, undefined, 49999), /minimum notional/);
});
test('OKX refuses inverse contracts and empty or crossed books', async (t) => {
  t.mock.method(Okx.prototype, 'getInstruments', async () => [{ instId: swapOkx.instId, ctType: 'inverse' }]);
  await assert.rejects(fetchInstrumentRules('okx', 'BTC/USDT:USDT'), /linear swap/);
  const book = t.mock.method(Okx.prototype, 'getOrderBook', async () => []);
  await assert.rejects(fetchTopOfBook('okx', 'BTC/USDT'), /missing/);
  book.mock.mockImplementation(
    async (): ReturnType<Okx['getOrderBook']> => [
      { ts: '1', asks: [['99', '1', '0', '1']], bids: [['101', '1', '0', '1']] },
    ],
  );
  await assert.rejects(fetchTopOfBook('okx', 'BTC/USDT'), /Crossed/);
});

test('concatenated symbols cannot select a different base and quote for execution', async (t) => {
  t.mock.method(BinanceSpot.prototype, 'getExchangeInfo', async () => ({
    symbols: [
      {
        symbol: 'BTCFDUSD',
        baseAsset: 'BTC',
        quoteAsset: 'FDUSD',
        filters,
      },
    ],
  }));
  await assert.rejects(fetchInstrumentRules('binance', 'BTCFD/USD'), /requested base and quote/);
});
