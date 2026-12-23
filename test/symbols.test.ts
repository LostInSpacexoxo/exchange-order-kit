import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCanonicalSymbol as parse,
  toExchangeSymbol as to,
  fromExchangeSymbol as from,
  type ExchangeId,
  type MarketType,
} from '../src/index.js';

const cases: [ExchangeId, MarketType, string, string][] = [
  ['binance', 'spot', 'BTC/USDT', 'BTCUSDT'],
  ['binance', 'perp', 'BTC/USDT:USDT', 'BTCUSDT'],
  ['bybit', 'spot', 'BTC/USDT', 'BTCUSDT'],
  ['bybit', 'perp', 'BTC/USDT:USDT', 'BTCUSDT'],
  ['okx', 'spot', 'BTC/USDT', 'BTC-USDT'],
  ['okx', 'perp', 'BTC/USDT:USDT', 'BTC-USDT-SWAP'],
  ['bitget', 'spot', 'BTC/USDT', 'BTCUSDT'],
  ['bitget', 'perp', 'BTC/USDT:USDT', 'BTCUSDT'],
  ['gate', 'spot', 'BTC/USDT', 'BTC_USDT'],
  ['gate', 'perp', 'ETH/USDT', 'ETH_USDT'],
  ['kucoin', 'spot', 'BTC/USDT', 'BTC-USDT'],
  ['kucoin', 'perp', 'BTC/USDT', 'XBTUSDTM'],
  ['coinbase', 'spot', 'BTC/USD', 'BTC-USD'],
  ['coinbase', 'spot', 'BTC/USDT', 'BTC-USDT'],
  ['coinbase', 'perp', 'BTC/USD', 'BTC-PERP-INTX'],
  ['kraken', 'spot', 'BTC/USD', 'BTC/USD'],
  ['kraken', 'perp', 'BTC/USD', 'PF_XBTUSD'],
  ['htx', 'spot', 'BTC/USDT', 'btcusdt'],
  ['htx', 'perp', 'BTC/USDT', 'BTC-USDT'],
  ['hyperliquid', 'spot', 'PURR/USDC', 'PURR/USDC'],
  ['hyperliquid', 'perp', 'BTC/USDC', 'BTC'],
];
for (const [venue, market, input, raw] of cases) {
  test(venue + ' ' + raw + ' round trip', () => {
    const symbol = parse(input, market);
    assert.equal(to(venue, symbol), raw);
    assert.deepEqual(from(venue, raw, market), symbol);
  });
}
test('aliases, legacy Kraken asset codes, settlement and short perps', () => {
  for (const raw of ['XXBTZUSD', 'XBTUSD', 'XBT/USD'])
    assert.deepEqual(from('kraken', raw), parse('BTC/USD'));
  for (const raw of ['XDG/USD', 'XXDGZUSD', 'XDGUSD'])
    assert.deepEqual(from('kraken', raw), parse('DOGE/USD'));
  assert.deepEqual(parse('btc/usdt:usdt'), parse({ base: 'XBT', quote: 'usdt', market: 'perp' }));
  assert.deepEqual(parse('BTC-PERP'), parse('BTC/USD', 'perp'));
  assert.deepEqual(from('coinbase', 'BTC_USDC-PERPETUAL'), parse('BTC/USDC', 'perp'));
});
test('rejects malformed or ambiguous input', () => {
  for (const raw of ['BTC', 'BTC/', 'BTC/USD:BTC', 'USD/USD', 'BTC/USD/ETH', 'BTC-/USD'])
    assert.throws(() => parse(raw));
  assert.throws(() => from('htx', 'fooxyz'));
  assert.throws(() => from('kucoin', 'BTCUSDT'));
  assert.throws(() => from('kraken', 'PF_XBTUSD', 'spot'));
  assert.throws(() => to('hyperliquid', parse('BTC/EUR', 'perp')));
  assert.throws(() => to('unknown' as ExchangeId, 'BTC/USD'));
});
