import { OrderKitError } from './errors.js';
import {
  Gate,
  KuSpot,
  KuFutures,
  CoinbaseGlobal,
  Coinbase,
  KrakenSpot,
  KrakenFutures,
  HtxSpot,
  HtxFutures,
  Hyperliquid,
} from './clients.js';
import type { ExchangeId, MappedSdkOrder, MarketType } from './types.js';

/** Bound to one mapped order. submit returns the exchange-assigned order ID. */
export interface OrderTransport {
  countOpenOrders(cap: number): Promise<number>;
  submit(): Promise<string>;
  cancel(orderId: string): Promise<void>;
}
export type TransportFactory = (mapped: MappedSdkOrder) => OrderTransport;
const traceFlags = ['GATETRACE', 'KUCOINTRACE', 'CBTRACE', 'KRAKENTRACE', 'HTXTRACE'];
const tracing = () => traceFlags.some((name) => Boolean(process.env[name]));
const startedWithTracing = tracing();
function env(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) throw new OrderKitError('Missing environment variable ' + name);
  return value;
}
interface Credentials {
  apiKey?: string;
  apiSecret?: string;
  apiPassphrase?: string;
  privateKey?: string;
  accountId?: string;
}
export function credentials(exchange: ExchangeId, market: MarketType): Credentials {
  if (startedWithTracing || tracing())
    throw new OrderKitError('Disable SDK HTTP tracing before live execution');
  if (exchange === 'hyperliquid') return { privateKey: env('HYPERLIQUID_PRIVATE_KEY') };
  const prefix = exchange.toUpperCase();
  return {
    apiKey: env(prefix + '_API_KEY'),
    apiSecret: env(prefix + '_API_SECRET'),
    ...(exchange === 'kucoin' && { apiPassphrase: env('KUCOIN_API_PASSPHRASE') }),
    ...(exchange === 'htx' && market === 'spot' && { accountId: env('HTX_ACCOUNT_ID') }),
  };
}
function accepted(condition: unknown): asserts condition {
  if (!condition) throw new OrderKitError('Exchange did not confirm the requested operation');
}
function id(value: unknown): string {
  accepted(
    (typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value)) ||
      (typeof value === 'number' && Number.isSafeInteger(value) && value > 0),
  );
  return String(value);
}
function count(value: number): number {
  accepted(Number.isSafeInteger(value) && value >= 0);
  return value;
}
function listLength(rows: unknown): number {
  accepted(Array.isArray(rows));
  return rows.length;
}
export function sdkTransport(m: MappedSdkOrder, keys: ReturnType<typeof credentials>): OrderTransport {
  const network = { timeout: 10000 };
  switch (m.exchange) {
    case 'gate': {
      const c = new Gate(keys, network);
      if (m.market === 'spot')
        return {
          async countOpenOrders() {
            const groups = await c.getSpotOpenOrders({ account: 'spot', limit: 100 });
            return groups.reduce((n, g) => n + count(g.total), 0);
          },
          async submit() {
            return id((await c.submitSpotOrder(m.payload)).id);
          },
          async cancel(order_id) {
            accepted(
              id((await c.cancelSpotOrder({ order_id, currency_pair: m.payload.currency_pair })).id) ===
                order_id,
            );
          },
        };
      const settle = m.payload.settle;
      return {
        async countOpenOrders(cap) {
          const limit = Math.min(cap, 100);
          const orders = await c.getFuturesOrders({ settle, status: 'open', limit });
          const length = listLength(orders);
          return length >= limit ? cap : length;
        },
        async submit() {
          return id((await c.submitFuturesOrder(m.payload)).id);
        },
        async cancel(order_id) {
          accepted(id((await c.cancelFuturesOrder({ settle, order_id })).id) === order_id);
        },
      };
    }
    case 'kucoin': {
      if (m.market === 'spot') {
        const c = new KuSpot(keys, network);
        return {
          async countOpenOrders(cap) {
            const { data } = await c.getHFActiveSymbols();
            let total = 0;
            accepted(Array.isArray(data.symbols));
            for (const symbol of data.symbols) {
              total += count((await c.getHFActiveOrdersPaginated({ symbol, pageSize: 1 })).data.totalNum);
              if (total >= cap) break;
            }
            return total;
          },
          async submit() {
            return id((await c.submitHFOrder(m.payload)).data.orderId);
          },
          async cancel(orderId) {
            accepted((await c.cancelHFOrder({ orderId, symbol: m.payload.symbol })).data.orderId === orderId);
          },
        };
      }
      const c = new KuFutures(keys, network);
      return {
        async countOpenOrders(cap) {
          let total = 0;
          for (const side of ['buy', 'sell'] as const) {
            for (const type of ['limit', 'market', 'limit_stop', 'market_stop'] as const) {
              total += count(
                (await c.getOrders({ status: 'active', type, side, pageSize: 1 })).data.totalNum,
              );
              if (total >= cap) return total;
            }
          }
          return total;
        },
        async submit() {
          return id((await c.submitOrder(m.payload)).data.orderId);
        },
        async cancel(orderId) {
          accepted((await c.cancelOrderById({ orderId })).data.cancelledOrderIds.includes(orderId));
        },
      };
    }
    case 'coinbase': {
      if (m.market === 'perp') {
        const c = new CoinbaseGlobal(keys, network);
        return {
          async countOpenOrders() {
            return listLength(await c.getOpenOrders({ include_isolated: true }));
          },
          async submit() {
            const { order } = await c[m.method](m.payload);
            accepted(order.order_state !== 'rejected');
            return id(order.order_id);
          },
          async cancel(order_id) {
            accepted((await c.cancelOrder({ order_id })).order_state === 'cancelled');
          },
        };
      }
      const c = new Coinbase(keys, network);
      return {
        async countOpenOrders(cap) {
          const page = await c.getOrders({
            order_status: ['OPEN', 'PENDING', 'QUEUED', 'CANCEL_QUEUED'],
            limit: Math.min(cap, 100),
          });
          accepted(typeof page.has_next === 'boolean');
          return page.has_next ? cap : listLength(page.orders);
        },
        async submit() {
          const r = await c.submitOrder(m.payload);
          accepted(r.success);
          return id(r.success_response?.order_id);
        },
        async cancel(orderId) {
          accepted((await c.cancelOrders({ order_ids: [orderId] })).results[0]?.success);
        },
      };
    }
    case 'kraken': {
      if (m.market === 'spot') {
        const c = new KrakenSpot(keys, network);
        return {
          async countOpenOrders() {
            const { open } = (await c.getOpenOrders()).result;
            accepted(open && typeof open === 'object' && !Array.isArray(open));
            return Object.keys(open).length;
          },
          async submit() {
            return id((await c.submitOrder(m.payload)).result.txid[0]);
          },
          async cancel(txid) {
            accepted((await c.cancelOrder({ txid })).result.count === 1);
          },
        };
      }
      const c = new KrakenFutures(keys, network);
      return {
        async countOpenOrders() {
          return listLength((await c.getOpenOrders()).openOrders);
        },
        async submit() {
          const { sendStatus } = await c.submitOrder(m.payload);
          accepted(['placed', 'partiallyFilled', 'filled'].includes(sendStatus.status));
          return id(sendStatus.order_id);
        },
        async cancel(order_id) {
          accepted((await c.cancelOrder({ order_id })).cancelStatus.status === 'cancelled');
        },
      };
    }
    case 'htx': {
      if (m.market === 'spot') {
        const c = new HtxSpot(keys, network);
        return {
          async countOpenOrders(cap) {
            const size = Math.min(cap, 500);
            const { data } = await c.getOpenOrders({ 'account-id': String(m.payload['account-id']), size });
            const length = listLength(data);
            return length >= size ? cap : length;
          },
          async submit() {
            return id((await c.submitOrder(m.payload)).data);
          },
          async cancel(orderId) {
            accepted(id((await c.cancelOrderById({ orderId })).data) === orderId);
          },
        };
      }
      const c = new HtxFutures(keys, network);
      return {
        async countOpenOrders() {
          return (await c.getLinearSwapIsolatedOpenOrders()).data.total_size;
        },
        async submit() {
          return id((await c.submitLinearSwapIsolatedOrder(m.payload)).data.order_id_str);
        },
        async cancel(order_id) {
          const r = await c.cancelLinearSwapIsolatedOrder({
            contract_code: m.payload.contract_code,
            order_id,
          });
          accepted(r.data.successes === order_id);
        },
      };
    }
    case 'hyperliquid': {
      const c = new Hyperliquid(keys, network);
      return {
        async countOpenOrders() {
          return listLength(await c.getOpenOrders());
        },
        async submit() {
          const r =
            m.method === 'submitLimitOrder'
              ? await c.submitLimitOrder(m.payload)
              : await c.submitMarketOrder(m.payload);
          accepted(r.status === 'ok');
          const status = r.response.data.statuses[0];
          accepted(status && !('error' in status));
          return id('resting' in status ? status.resting.oid : status.filled.oid);
        },
        async cancel(orderId) {
          const r = await c.cancelOrders({ cancels: [{ a: m.payload.symbol, o: Number(orderId) }] });
          accepted(r.status === 'ok' && r.response.data.statuses[0] === 'success');
        },
      };
    }
  }
}
