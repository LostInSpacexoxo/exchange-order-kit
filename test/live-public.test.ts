import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exchanges,
  fetchInstrumentRules,
  fetchTopOfBook,
  parseCanonicalSymbol,
  toExchangeSymbol,
} from '../src/index.js';

function regionBlocked(e: unknown): boolean {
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
        try {
          const [rules, book] = await Promise.all([
            fetchInstrumentRules(exchange, symbol),
            fetchTopOfBook(exchange, symbol),
          ]);
          assert.equal(rules.exchangeSymbol, toExchangeSymbol(exchange, symbol));
          assert.equal(book.exchangeSymbol, rules.exchangeSymbol);
          assert.deepEqual(book.symbol, symbol);
          for (const n of [rules.tickSize, rules.stepSize, book.bid, book.ask])
            assert.ok(Number.isFinite(n) && n > 0);
          assert.ok(book.bid <= book.mid && book.mid <= book.ask && book.spreadBps >= 0);
          assert.ok(Math.abs(Date.now() - book.timestamp) < 30000);
          reachable++;
        } catch (e) {
          if (regionBlocked(e)) return t.skip('Public endpoint reports a regional restriction');
          // Public SDK errors may carry request/agent state.
          throw new Error('Public assertion or lookup failed for ' + exchange + ' ' + market, {
            cause: e instanceof assert.AssertionError ? e : undefined,
          });
        }
      });
    }
  }
  assert.ok(reachable > 0, 'At least one venue must return real rules and a quote');
});
