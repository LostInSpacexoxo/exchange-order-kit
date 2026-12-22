import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCanonicalSymbol,
  roundPrice,
  roundQuantity,
  roundOrderToInstrument,
  type UnifiedOrderRequest,
  type InstrumentRules,
} from '../src/index.js';

const rules: InstrumentRules = {
  exchange: 'gate',
  market: 'spot',
  symbol: parseCanonicalSymbol('ETH/USDT'),
  exchangeSymbol: 'ETH_USDT',
  tickSize: 0.05,
  stepSize: 0.1,
  minQuantity: 0.2,
  minNotional: 1,
};
const order: UnifiedOrderRequest = {
  exchange: 'gate',
  symbol: 'ETH/USDT',
  market: 'spot',
  side: 'buy',
  type: 'limit',
  quantity: 1,
  price: 2,
};
test('rounds base sizes and prices in decimal increments', () => {
  assert.equal(roundQuantity('0.30000000000000004', rules), 0.3);
  assert.equal(roundPrice('4.129', rules, 'sell'), 4.15);
  assert.equal(roundPrice('4.129', rules, 'buy'), 4.1);
  assert.equal(roundPrice('1.25e-7', { ...rules, tickSize: 1e-8 }), 1.2e-7);
  assert.equal(roundPrice(0.3, rules), 0.3);
});
test('checks minima after rounding and requires market reference when needed', () => {
  assert.throws(() => roundQuantity(0.199, rules), /minimum quantity/);
  assert.throws(
    () => roundOrderToInstrument({ ...order, quantity: 0.21, price: 4.99 }, rules),
    /minimum notional/,
  );
  assert.throws(
    () => roundOrderToInstrument({ ...order, type: 'market', price: undefined }, rules),
    /reference price/,
  );
  assert.deepEqual(roundOrderToInstrument(order, rules), order);
  assert.throws(() => roundOrderToInstrument(order, { ...rules, exchange: 'htx' }), /mismatch/);
  for (const value of [Infinity, 0, NaN, -1, '', '1e1000']) assert.throws(() => roundQuantity(value, rules));
  assert.throws(() => roundPrice(1, { ...rules, tickSize: 0 }));
});
test('Hyperliquid significant digit and integer price rules', () => {
  const hl = { ...rules, exchange: 'hyperliquid' as const, tickSize: 0.00001 };
  assert.equal(roundPrice('123.456', hl), 123.45);
  assert.equal(roundPrice('99999.91', hl, 'sell'), 100000);
  assert.equal(roundPrice(123456, hl), 123456);
});
