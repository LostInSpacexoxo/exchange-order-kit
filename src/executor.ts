import { OrderKitError } from './errors.js';
import { fetchInstrumentRules, fetchTopOfBook } from './market-data.js';
import { mapOrderToSdkPayload, validateUnifiedOrder } from './mappers.js';
import { orderNotional, positive, roundOrderToInstrument } from './rounding.js';
import { parseCanonicalSymbol } from './symbols.js';
import { credentials, sdkTransport, type OrderTransport, type TransportFactory } from './transport.js';
import type {
  ExchangeId,
  InstrumentRules,
  MappedSdkOrder,
  Numeric,
  SafetyLimits,
  UnifiedOrderRequest,
} from './types.js';

export interface SubmitOptions extends Partial<SafetyLimits> {
  live?: boolean;
  dryRun?: boolean;
  referencePrice?: Numeric;
  /** Trusted quote-to-USD conversion, required for non-dollar quotes. */
  quoteToUsd?: Numeric;
  rules?: InstrumentRules;
  transport?: TransportFactory;
}
interface Preview {
  dryRun: true;
  mapped: MappedSdkOrder;
  notionalUsd: string;
}
interface Submission {
  dryRun: false;
  mapped: MappedSdkOrder;
  notionalUsd: string;
  orderId: string;
  /** Bound to the ID returned by this submission. */
  cancel(options?: { live?: boolean }): Promise<{ dryRun: boolean; orderId: string }>;
}
const busy = new Set<ExchangeId>();
export async function submitUnifiedOrder(
  request: UnifiedOrderRequest,
  options: SubmitOptions = {},
): Promise<Preview | Submission> {
  const order = structuredClone(request);
  const { live, dryRun, allowLive, maxOpenOrders = 5, maxNotionalUsd = 100, transport, quoteToUsd } = options;
  validateUnifiedOrder(order);
  if (dryRun === false && live !== true) throw new OrderKitError('Explicit live: true is required');
  if (live === true && (dryRun === true || (allowLive !== undefined && allowLive !== true)))
    throw new OrderKitError('Live execution is disabled');
  if (live === true && ['binance', 'bybit', 'okx', 'bitget'].includes(order.exchange) && allowLive !== true)
    throw new OrderKitError('Explicit allowLive: true is required for this exchange');
  const keys = live === true ? credentials(order.exchange, order.market) : undefined;
  const cap = positive(maxNotionalUsd, 'maxNotionalUsd');
  if (!Number.isSafeInteger(maxOpenOrders) || maxOpenOrders < 1)
    throw new OrderKitError('Invalid maxOpenOrders');
  const symbol = parseCanonicalSymbol(order.symbol, order.market);
  const fx = positive(
    quoteToUsd ?? (['USD', 'USDT', 'USDC'].includes(symbol.quote) ? 1 : undefined),
    'quoteToUsd',
  );
  const providedReference = options.referencePrice;
  const rules =
    options.rules && (!keys || transport)
      ? structuredClone(options.rules)
      : await fetchInstrumentRules(order.exchange, symbol);
  let reference = order.price ?? providedReference;
  if (reference === undefined) {
    const book = await fetchTopOfBook(order.exchange, symbol);
    reference = order.side === 'buy' ? book.ask : book.bid;
  }
  const rounded = roundOrderToInstrument(order, rules, reference, fx.toFixed());
  const quoteStep = rounded.type === 'market' && rounded.side === 'buy' ? rules.quoteStepSize : undefined;
  const notional = orderNotional(rounded.quantity, rounded.price ?? reference, quoteStep).mul(fx);
  if (notional.gt(cap)) throw new OrderKitError('Order exceeds maxNotionalUsd');
  const mapped = mapOrderToSdkPayload(rounded, {
    referencePrice: reference,
    contractSize: rules.contractSize,
    quoteStepSize: quoteStep,
    accountId: keys?.accountId,
  });
  const notionalUsd = notional.toFixed();
  if (!keys) return { dryRun: true, mapped, notionalUsd };

  if (busy.has(order.exchange)) throw new OrderKitError('Concurrent live submission on this exchange');
  busy.add(order.exchange);
  try {
    let session: OrderTransport;
    let count: number;
    try {
      const bound = structuredClone(mapped);
      session = transport ? transport(bound) : sdkTransport(bound, keys);
      count = await session.countOpenOrders(maxOpenOrders);
    } catch {
      throw new OrderKitError('Unable to verify open orders');
    }
    if (!Number.isSafeInteger(count) || count < 0 || count >= maxOpenOrders)
      throw new OrderKitError('Open-order count invalid or at maxOpenOrders');
    let orderId: string;
    try {
      orderId = await session.submit();
      if (typeof orderId !== 'string' || !orderId) throw new OrderKitError();
    } catch {
      throw new OrderKitError('Submission unconfirmed. Reconcile with the exchange before retrying.');
    }
    let cancellation: Promise<void> | undefined;
    return {
      dryRun: false,
      mapped,
      notionalUsd,
      orderId,
      async cancel(intent) {
        if (intent?.live !== true) return { dryRun: true, orderId };
        credentials(order.exchange, order.market);
        cancellation ??= Promise.resolve()
          .then(() => session.cancel(orderId))
          .catch(() => {
            cancellation = undefined;
            throw new OrderKitError('Cancellation unconfirmed. Check the order status.');
          });
        await cancellation;
        return { dryRun: false, orderId };
      },
    };
  } finally {
    busy.delete(order.exchange);
  }
}
