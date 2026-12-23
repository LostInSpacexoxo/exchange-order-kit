import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exchanges,
  fetchInstrumentRules,
  fetchTopOfBook,
  parseCanonicalSymbol,
  toExchangeSymbol,
} from '../src/index.js';

function regionBlocked(exchange: string, e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const r = e as {
    code?: unknown;
    status?: unknown;
    body?: unknown;
    message?: string;
    response?: { status?: number };
  };
  const status = Number(r.status ?? r.response?.status ?? r.code);
  const reason = [r.message, JSON.stringify(r.body)].join(' ');
  return (
    status === 451 ||
    (status === 403 && (exchange === 'binance' || exchange === 'bybit')) ||
    /restricted (?:country|location|region)|geo.?block|not available in your (?:country|region)|access from your (?:country|region)/i.test(
      reason,
    )
  );
}
test('public REST for spot and perpetual markets', async (t) => {
  let reachable = 0;
  for (const exchange of exchanges) {
    for (const market of ['spot', 'perp'] as const) {
      await t.test(exchange + ' ' + market, async (t) => {
        const input =
          exchange === 'hyperliquid'
            ? market === 'spot'
              ? 'PURR/USDC'
              : 'BTC/USDC'
            : ['kraken', 'coinbase'].includes(exchange)
              ? 'BTC/USD'
              : 'BTC/USDT';
        const symbol = parseCanonicalSymbol(input, market);
        async function observe(label: string, check: () => Promise<void>) {
          try {
            await check();
            return true;
          } catch (e) {
            if (regionBlocked(exchange, e)) {
              t.diagnostic(label + ' endpoint denied public access (possible regional restriction)');
              return false;
            }
            throw new Error(label + ' failed for ' + exchange + ' ' + market, {
              cause: e instanceof assert.AssertionError ? e : undefined,
            });
          }
        }
        const expected = toExchangeSymbol(exchange, symbol);
        const rulesOk = await observe('rules', async () => {
          const rules = await fetchInstrumentRules(exchange, symbol);
          assert.equal(rules.exchangeSymbol, expected);
          assert.deepEqual(rules.symbol, symbol);
          for (const n of [rules.tickSize, rules.stepSize]) assert.ok(Number.isFinite(n) && n > 0);
          if (exchange === 'okx' && market === 'perp') assert.ok((rules.contractSize ?? 0) > 0);
        });
        const bookOk = await observe('book', async () => {
          const book = await fetchTopOfBook(exchange, symbol);
          assert.equal(book.exchangeSymbol, expected);
          assert.deepEqual(book.symbol, symbol);
          for (const n of [book.bid, book.ask]) assert.ok(Number.isFinite(n) && n > 0);
          assert.ok(book.bid <= book.mid && book.mid <= book.ask && book.spreadBps >= 0);
          assert.ok(Math.abs(Date.now() - book.timestamp) < 30000);
        });
        if (rulesOk && bookOk) reachable++;
        else t.skip('Public access restricted for one or both endpoints');
      });
    }
  }
  assert.ok(reachable > 0, 'At least one venue must return real rules and a quote');
});
