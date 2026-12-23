#!/usr/bin/env node
import { OrderKitError } from './errors.js';
import { parseArgs } from 'node:util';
import {
  exchanges,
  fetchInstrumentRules,
  fetchTopOfBook,
  hyperliquidNotice,
  parseCanonicalSymbol,
  submitUnifiedOrder,
  toExchangeSymbol,
} from './index.js';
import { checkExchange } from './symbols.js';
import type { UnifiedOrderRequest } from './types.js';

const usage = `exchange-order-kit symbol|rules|book <exchange> <symbol> [--market spot|perp]
exchange-order-kit preview|order <exchange> <symbol> --side buy|sell --type limit|market --qty <n>
  [--price <n>] [--market spot|perp] [--tif GTC|IOC|FOK|POST_ONLY] [--max-notional <usd>] [--max-open-orders <n>]
  [--reduce-only] [--client-order-id <id>] [--live]
Exchanges: ${exchanges.join(', ')}`;
async function main(args: string[]) {
  const [command, exchange, input, ...flags] = args;
  if (exchange === 'hyperliquid' && args.includes('--live')) console.error(hyperliquidNotice);
  if (args.includes('--help') || args[0] === 'help') return console.log(usage);
  if (!exchange || !input || !command || !['symbol', 'rules', 'book', 'preview', 'order'].includes(command))
    throw new OrderKitError(usage);
  checkExchange(exchange);
  let values;
  try {
    const string = { type: 'string' } as const;
    values = parseArgs({
      args: flags,
      options: {
        market: string,
        ...((command === 'preview' || command === 'order') && {
          side: string,
          type: string,
          qty: string,
          price: string,
          tif: string,
          'max-notional': string,
          'max-open-orders': string,
          'client-order-id': string,
          'reduce-only': { type: 'boolean' as const },
          live: { type: 'boolean' as const },
        }),
      },
    }).values;
  } catch {
    throw new OrderKitError(usage);
  }
  const market = values.market;
  if (market !== undefined && market !== 'spot' && market !== 'perp')
    throw new OrderKitError('Invalid --market');
  const symbol = parseCanonicalSymbol(input, market);
  if (market && market !== symbol.market) throw new OrderKitError('Conflicting market');
  let result;
  switch (command) {
    case 'symbol':
      result = toExchangeSymbol(exchange, symbol);
      break;
    case 'rules':
      result = await fetchInstrumentRules(exchange, symbol);
      break;
    case 'book':
      result = await fetchTopOfBook(exchange, symbol);
      break;
    case 'order':
    case 'preview': {
      const { side, type, qty, price, tif } = values;
      if (
        (side !== 'buy' && side !== 'sell') ||
        (type !== 'limit' && type !== 'market') ||
        typeof qty !== 'string' ||
        (price !== undefined && typeof price !== 'string')
      )
        throw new OrderKitError(usage);
      const order: UnifiedOrderRequest = {
        exchange,
        symbol,
        market: symbol.market,
        side,
        type,
        quantity: qty,
        price,
        clientOrderId: typeof values['client-order-id'] === 'string' ? values['client-order-id'] : undefined,
        reduceOnly: values['reduce-only'] === true || undefined,
        timeInForce: tif as UnifiedOrderRequest['timeInForce'],
      };
      result = await submitUnifiedOrder(order, {
        live: values.live === true,
        allowLive: values.live === true,
        maxOpenOrders:
          values['max-open-orders'] === undefined ? undefined : Number(values['max-open-orders']),
        maxNotionalUsd: values['max-notional'] === undefined ? 100 : Number(values['max-notional']),
      });
      break;
    }
  }
  console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
}
main(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof OrderKitError ? error.message : 'Exchange request failed');
  process.exitCode = 1;
});
