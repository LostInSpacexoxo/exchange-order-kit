import { OrderKitError } from './errors.js';
import { Decimal } from 'decimal.js';
import { parseCanonicalSymbol, toExchangeSymbol } from './symbols.js';
import type { InstrumentRules, Numeric, UnifiedOrderRequest } from './types.js';

export const D = Decimal.clone({ precision: 128 });
export function positive(value: unknown, label: string): Decimal {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    !/^\d*\.?\d+(e[+-]?\d+)?$/i.test(String(value))
  )
    throw new OrderKitError(label + ' must be a positive decimal');
  const n = new D(value);
  if (!n.isFinite() || !n.gt(0) || n.sd() > 32 || Math.abs(n.e) > 100)
    throw new OrderKitError('Invalid ' + label);
  return n;
}
export function exactNumber(d: Decimal): number {
  const n = d.toNumber();
  if (!Number.isFinite(n) || !d.eq(n)) throw new OrderKitError('Value exceeds numeric precision');
  return n;
}
export function roundPrice(price: Numeric, rules: InstrumentRules, side: 'buy' | 'sell' = 'buy'): number {
  const p = positive(price, 'price');
  let tick = positive(rules.tickSize, 'tickSize');
  // Hyperliquid allows integer prices or five significant digits within its decimal limit.
  if (rules.exchange === 'hyperliquid') tick = D.max(tick, D.min(1, new D(10).pow(p.e - 4)));
  const units = p.div(tick);
  return exactNumber(
    positive((side === 'sell' ? units.ceil() : units.floor()).mul(tick).toString(), 'rounded price'),
  );
}
export function roundQuantity(qty: Numeric, rules: InstrumentRules): number {
  const step = positive(rules.stepSize, 'stepSize');
  const result = positive(qty, 'quantity').div(step).floor().mul(step);
  if (!result.gt(0) || result.lt(rules.minQuantity ?? 0)) throw new OrderKitError('Below minimum quantity');
  return exactNumber(result);
}
export function orderNotional(quantity: Numeric, price: unknown, quoteStepSize?: Numeric) {
  const value = positive(price, 'reference price').mul(quantity);
  if (quoteStepSize === undefined) return value;
  const step = positive(quoteStepSize, 'quote increment');
  return positive(value.div(step).floor().mul(step).toFixed(), 'rounded quote budget');
}
export function roundOrderToInstrument(
  order: UnifiedOrderRequest,
  rules: InstrumentRules,
  referencePrice?: Numeric,
  quoteToUsd?: Numeric,
): UnifiedOrderRequest {
  const symbol = parseCanonicalSymbol(order.symbol, order.market);
  if (
    rules.exchange !== order.exchange ||
    rules.market !== order.market ||
    symbol.market !== order.market ||
    rules.exchangeSymbol !== toExchangeSymbol(order.exchange, symbol)
  )
    throw new OrderKitError('Instrument rules mismatch');
  const market = order.type === 'market';
  const quantity = roundQuantity(
    order.quantity,
    market
      ? {
          ...rules,
          stepSize: rules.marketStepSize ?? rules.stepSize,
          minQuantity: rules.marketMinQuantity ?? rules.minQuantity,
        }
      : rules,
  );
  const minimum = market ? (rules.marketMinNotional ?? rules.minNotional) : rules.minNotional;
  const price = order.price === undefined ? undefined : roundPrice(order.price, rules, order.side);
  if (minimum || rules.minNotionalUsd) {
    const notional = orderNotional(
      quantity,
      price ?? referencePrice,
      market && order.side === 'buy' ? rules.quoteStepSize : undefined,
    );
    if (
      notional.lt(minimum ?? 0) ||
      (rules.minNotionalUsd && notional.mul(positive(quoteToUsd, 'quoteToUsd')).lt(rules.minNotionalUsd))
    )
      throw new OrderKitError('Below minimum notional');
  }
  return { ...order, quantity, ...(price === undefined ? {} : { price }) };
}
