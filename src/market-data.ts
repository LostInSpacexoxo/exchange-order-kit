import { OrderKitError } from './errors.js';
import {
  BinanceSpot,
  BinanceFutures,
  Bybit,
  Okx,
  Bitget,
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
import { D, exactNumber, positive } from './rounding.js';
import { coinbasePerpetual, parseCanonicalSymbol, toExchangeSymbol } from './symbols.js';
import type { ExchangeId, InstrumentRules, SymbolInput, TopOfBook } from './types.js';

function instrument(exchange: ExchangeId, input: SymbolInput) {
  const symbol = parseCanonicalSymbol(input);
  return { exchange, symbol, exchangeSymbol: toExchangeSymbol(exchange, symbol), market: symbol.market };
}
type Instrument = ReturnType<typeof instrument>;
const timeout = { timeout: 10000 };
export function gateSettlement(quote: string) {
  if (quote !== 'USDT') throw new OrderKitError('Only USDT-settled linear Gate contracts are supported');
  return 'usdt' as const;
}
function increment(decimals: number | undefined): number {
  if (decimals === undefined || !Number.isInteger(decimals) || Math.abs(decimals) > 30)
    throw new OrderKitError('Invalid instrument precision');
  return new D(10).pow(-decimals).toNumber();
}
function precisionIncrement(places: string): number {
  if (!/^\d+$/.test(places)) throw new OrderKitError('Invalid instrument precision');
  return increment(Number(places));
}
function required<T>(row: T | undefined): T {
  if (!row) throw new OrderKitError('Instrument missing in public response');
  return row;
}
const number = (v: unknown) => exactNumber(positive(v, 'instrument value'));
function minima(quantity?: string | number, notional?: string | number) {
  return {
    ...(quantity == null || Number(quantity) === 0 ? {} : { minQuantity: number(quantity) }),
    ...(notional == null || Number(notional) === 0 ? {} : { minNotional: number(notional) }),
  };
}
// Binance applies LOT_SIZE and any enabled MARKET_LOT_SIZE to a market order.
function commonStep(step: number, marketStep: number) {
  let a = new D(step),
    b = new D(marketStep);
  while (!b.isZero()) [a, b] = [b, a.mod(b)];
  return new D(step).div(a).mul(marketStep);
}
function checkPair(i: Instrument, base: string, quote: string) {
  if (base.toUpperCase() !== i.symbol.base || quote.toUpperCase() !== i.symbol.quote)
    throw new OrderKitError('Exchange instrument does not match the requested base and quote');
}
async function lookup(i: Instrument) {
  const { exchange, exchangeSymbol: symbol, market } = i;
  const spot = market === 'spot';
  switch (exchange) {
    case 'binance': {
      // Preserve HTTP status on public failures (notably a regional 451).
      const options = { parseExceptions: false };
      const info = spot
        ? await new BinanceSpot(options, timeout).getExchangeInfo({ symbol })
        : await new BinanceFutures(options, timeout).getExchangeInfo();
      const row = required(info.symbols.find((r) => r.symbol === symbol));
      checkPair(i, row.baseAsset, row.quoteAsset);
      if ('contractType' in row && !['PERPETUAL', 'TRADIFI_PERPETUAL'].includes(row.contractType))
        throw new OrderKitError('Expected a perpetual contract');
      const filters = row.filters;
      const price = required(filters.find((f) => f.filterType === 'PRICE_FILTER'));
      const lot = required(filters.find((f) => f.filterType === 'LOT_SIZE'));
      const notional = filters.find((f) => f.filterType === 'NOTIONAL' || f.filterType === 'MIN_NOTIONAL');
      const floor = notional && ('notional' in notional ? notional.notional : notional.minNotional);
      const marketLot = filters.find((f) => f.filterType === 'MARKET_LOT_SIZE');
      const stepSize = number(lot.stepSize);
      const marketStep =
        marketLot && Number(marketLot.stepSize) > 0
          ? commonStep(stepSize, number(marketLot.stepSize))
          : new D(stepSize);
      const marketMin = D.max(lot.minQty, marketLot?.minQty ?? 0);
      const marketExempt =
        notional &&
        (('applyMinToMarket' in notional && !notional.applyMinToMarket) ||
          ('applyToMarket' in notional && !notional.applyToMarket));
      return {
        tickSize: number(price.tickSize),
        stepSize,
        ...minima(lot.minQty, floor),
        ...(!marketStep.eq(stepSize) && { marketStepSize: exactNumber(marketStep) }),
        ...(!marketMin.eq(lot.minQty) && { marketMinQuantity: exactNumber(marketMin) }),
        ...(marketExempt && { marketMinNotional: 0 }),
      };
    }
    case 'bybit': {
      const client = new Bybit({ throwExceptions: true }, timeout);
      if (spot) {
        const { result } = await client.getInstrumentsInfo({ category: 'spot', symbol });
        const r = required(result.list.find((x) => x.symbol === symbol));
        checkPair(i, r.baseCoin, r.quoteCoin);
        // Bybit no longer enforces the deprecated spot minOrderQty.
        return {
          tickSize: number(r.priceFilter.tickSize),
          stepSize: number(r.lotSizeFilter.basePrecision),
          ...minima(r.lotSizeFilter.basePrecision, r.lotSizeFilter.minOrderAmt),
        };
      }
      const { result } = await client.getInstrumentsInfo({ category: 'linear', symbol });
      const r = required(
        result.list.find((x) => x.symbol === symbol && x.contractType === 'LinearPerpetual'),
      );
      checkPair(i, r.baseCoin, r.quoteCoin);
      return {
        tickSize: number(r.priceFilter.tickSize),
        stepSize: number(r.lotSizeFilter.qtyStep),
        ...minima(r.lotSizeFilter.minOrderQty, r.lotSizeFilter.minNotionalValue),
      };
    }
    case 'okx': {
      const rows = await new Okx({}, timeout).getInstruments({
        instType: spot ? 'SPOT' : 'SWAP',
        instId: symbol,
      });
      const r = required(rows.find((x) => x.instId === symbol));
      if (!spot && (r.ctType !== 'linear' || r.ctValCcy !== i.symbol.base || r.settleCcy !== i.symbol.quote))
        throw new OrderKitError('Expected an OKX linear swap with contract value in base units');
      const unit = spot ? new D(1) : positive(r.ctVal, 'contract value');
      return {
        tickSize: number(r.tickSz),
        stepSize: exactNumber(unit.mul(number(r.lotSz))),
        minQuantity: exactNumber(unit.mul(number(r.minSz))),
        ...(!spot && { contractSize: exactNumber(unit) }),
      };
    }
    case 'bitget': {
      const client = new Bitget({}, timeout);
      if (spot) {
        const { data } = await client.getSpotSymbolInfo({ symbol });
        const r = required(data.find((x) => x.symbol === symbol));
        checkPair(i, r.baseCoin, r.quoteCoin);
        const usdtQuote = i.symbol.quote === 'USDT';
        const stepSize = precisionIncrement(r.quantityPrecision);
        return {
          tickSize: precisionIncrement(r.pricePrecision),
          stepSize,
          quoteStepSize: precisionIncrement(r.quotePrecision),
          ...minima(stepSize, usdtQuote ? r.minTradeUSDT : undefined),
          ...(!usdtQuote && Number(r.minTradeUSDT) > 0 && { minNotionalUsd: number(r.minTradeUSDT) }),
        };
      }
      const { data } = await client.getFuturesContractConfig({ symbol, productType: 'USDT-FUTURES' });
      const r = required(data.find((x) => x.symbol === symbol && x.symbolType === 'perpetual'));
      checkPair(i, r.baseCoin, r.quoteCoin);
      return {
        tickSize: exactNumber(new D(precisionIncrement(r.pricePlace)).mul(number(r.priceEndStep))),
        stepSize: number(r.sizeMultiplier),
        ...minima(r.minTradeNum, r.minTradeUSDT),
      };
    }
    case 'gate': {
      const client = new Gate({}, timeout);
      if (spot) {
        const r = await client.getSpotCurrencyPair({ currency_pair: symbol });
        return {
          tickSize: increment(r.precision),
          stepSize: increment(r.amount_precision),
          ...minima(r.min_base_amount, r.min_quote_amount),
        };
      }
      const r = await client.getFuturesContract({ settle: gateSettlement(i.symbol.quote), contract: symbol });
      if (r.type === 'inverse') throw new OrderKitError('Inverse contract');
      const contractSize = number(r.quanto_multiplier);
      const stepSize = new D(contractSize).mul(r.enable_decimal ? required(r.order_size_min) : 1).toNumber();
      return {
        tickSize: number(r.order_price_round),
        stepSize,
        contractSize,
        minQuantity: new D(contractSize).mul(required(r.order_size_min)).toNumber(),
      };
    }
    case 'kucoin': {
      if (spot) {
        const { data: r } = await new KuSpot({}, timeout).getSymbol({ symbol });
        return {
          tickSize: number(r.priceIncrement),
          stepSize: number(r.baseIncrement),
          ...minima(r.baseMinSize, r.minFunds),
        };
      }
      const { data: r } = await new KuFutures({}, timeout).getSymbol({ symbol });
      if (r.isInverse) throw new OrderKitError('Inverse contract');
      return {
        tickSize: number(r.tickSize),
        stepSize: new D(number(r.multiplier)).mul(number(r.lotSize)).toNumber(),
        contractSize: number(r.multiplier),
      };
    }
    case 'coinbase': {
      if (!spot) {
        const r = await new CoinbaseGlobal({}, timeout).getInstrument({
          instrument_name: coinbasePerpetual(i.symbol.base),
        });
        if (r.tick_size_steps && (!Array.isArray(r.tick_size_steps) || r.tick_size_steps.length))
          throw new OrderKitError('Tiered Coinbase ticks are unsupported');
        return {
          tickSize: number(r.tick_size),
          stepSize: number(r.contract_size),
          minQuantity: number(r.min_trade_amount),
        };
      }
      const r = await new Coinbase({}, timeout).getPublicProduct({ product_id: symbol });
      return {
        tickSize: number(r.price_increment || r.quote_increment),
        stepSize: number(r.base_increment),
        ...minima(r.base_min_size, r.quote_min_size),
      };
    }
    case 'kraken': {
      if (spot) {
        const { result } = await new KrakenSpot({}, timeout).getAssetPairs({ pair: symbol });
        const r = required(Object.values(result)[0]);
        return {
          tickSize: r.tick_size ? number(r.tick_size) : increment(r.pair_decimals),
          stepSize: increment(r.lot_decimals),
          ...minima(r.ordermin, r.costmin),
        };
      }
      const { instruments } = await new KrakenFutures({}, timeout).getInstruments();
      const r = required(instruments.find((x) => x.symbol.toUpperCase() === symbol));
      const contractSize = number(r.contractSize);
      return {
        tickSize: number(r.tickSize),
        stepSize: new D(contractSize).mul(increment(r.contractValueTradePrecision)).toNumber(),
        contractSize,
      };
    }
    case 'htx': {
      if (spot) {
        const { data } = await new HtxSpot({}, timeout).getMarketSymbolsSettings({ symbols: symbol });
        const r = required(data.find((x) => x.symbol === symbol));
        return { tickSize: increment(r.pp), stepSize: increment(r.ap), ...minima(undefined, r.minov) };
      }
      const { data } = await new HtxFutures({}, timeout).getLinearSwapContractInfo({ contract_code: symbol });
      const r = required(data.find((x) => x.contract_code === symbol));
      return {
        tickSize: number(r.price_tick),
        stepSize: number(r.contract_size),
        contractSize: number(r.contract_size),
      };
    }
    case 'hyperliquid': {
      const client = new Hyperliquid({}, timeout);
      let decimals: number;
      if (spot) {
        const { tokens, universe } = await client.getSpotMetadata();
        const matches = universe.filter((p) =>
          p.tokens.every(
            (id, idx) =>
              tokens.find((t) => t.index === id)?.name.toUpperCase() === [i.symbol.base, i.symbol.quote][idx],
          ),
        );
        if (matches.length !== 1) throw new OrderKitError('Unknown or ambiguous spot pair');
        decimals = required(tokens.find((t) => t.index === matches[0]!.tokens[0])).szDecimals;
      } else {
        const { universe } = await client.getPerpMetadata();
        decimals = required(universe.find((x) => x.name.toUpperCase() === symbol)).szDecimals;
      }
      return {
        tickSize: increment((spot ? 8 : 6) - decimals),
        stepSize: increment(decimals),
        minNotional: 10,
      };
    }
  }
}
export async function fetchInstrumentRules(
  exchange: ExchangeId,
  symbol: SymbolInput,
): Promise<InstrumentRules> {
  const i = instrument(exchange, symbol);
  const rules = await lookup(i);
  return {
    ...i,
    ...rules,
    priceDecimals: new D(rules.tickSize).dp(),
    quantityDecimals: new D(rules.stepSize).dp(),
  };
}
type Levels = { bids: (readonly unknown[])[]; asks: (readonly unknown[])[] };
function levels(book: Levels) {
  return [book.bids[0]?.[0], book.asks[0]?.[0]] as const;
}
async function prices(i: Instrument): Promise<readonly [unknown, unknown]> {
  const { exchange, exchangeSymbol: symbol, market } = i;
  const spot = market === 'spot';
  switch (exchange) {
    case 'binance': {
      const client = spot
        ? new BinanceSpot({ parseExceptions: false }, timeout)
        : new BinanceFutures({ parseExceptions: false }, timeout);
      return levels(await client.getOrderBook({ symbol, limit: 5 }));
    }
    case 'bybit': {
      const { result } = await new Bybit({ throwExceptions: true }, timeout).getOrderbook({
        category: spot ? 'spot' : 'linear',
        symbol,
        limit: 1,
      });
      return levels({ bids: result.b, asks: result.a });
    }
    case 'okx':
      return levels(required((await new Okx({}, timeout).getOrderBook({ instId: symbol, sz: '1' }))[0]));
    case 'bitget': {
      const client = new Bitget({}, timeout);
      const { data } = spot
        ? await client.getSpotTicker({ symbol })
        : await client.getFuturesTicker({ symbol, productType: 'USDT-FUTURES' });
      const ticker = required(data.find((x) => x.symbol === symbol));
      return [ticker.bidPr, ticker.askPr];
    }
    case 'gate': {
      const client = new Gate({}, timeout);
      if (spot) return levels(await client.getSpotOrderBook({ currency_pair: symbol, limit: 1 }));
      const b = await client.getFuturesOrderBook({
        settle: gateSettlement(i.symbol.quote),
        contract: symbol,
        limit: 1,
      });
      return [b.bids[0]?.p, b.asks[0]?.p];
    }
    case 'kucoin':
      return levels(
        spot
          ? (await new KuSpot({}, timeout).getOrderBookLevel20({ symbol })).data
          : (await new KuFutures({}, timeout).getPartOrderBookLevel2Depth20({ symbol })).data,
      );
    case 'coinbase': {
      if (!spot) {
        const r = await new CoinbaseGlobal({}, timeout).getOrderBook({
          instrument_name: coinbasePerpetual(i.symbol.base),
          depth: 1,
        });
        return [r.best_bid_price, r.best_ask_price];
      }
      const { pricebook } = await new Coinbase({}, timeout).getPublicProductBook({
        product_id: symbol,
        limit: 1,
      });
      return [pricebook.bids[0]?.price, pricebook.asks[0]?.price];
    }
    case 'kraken':
      if (spot) {
        const { result } = await new KrakenSpot({}, timeout).getOrderBook({ pair: symbol, count: 1 });
        return levels(required(Object.values(result)[0]));
      }
      {
        const { orderBook } = await new KrakenFutures({}, timeout).getOrderbook({ symbol });
        return [
          Math.max(...orderBook.bids.map(([price]) => price)),
          Math.min(...orderBook.asks.map(([price]) => price)),
        ];
      }
    case 'htx':
      return levels(
        spot
          ? (await new HtxSpot({}, timeout).getMarketDepth({ symbol, type: 'step0' })).tick
          : (
              await new HtxFutures({}, timeout).getLinearSwapMarketDepth({
                contract_code: symbol,
                type: 'step0',
              })
            ).tick,
      );
    case 'hyperliquid': {
      const b = await new Hyperliquid({}, timeout).getOrderBook({ coin: symbol });
      return [b.levels[0][0]?.px, b.levels[1][0]?.px];
    }
  }
}
export async function fetchTopOfBook(exchange: ExchangeId, symbol: SymbolInput): Promise<TopOfBook> {
  const i = instrument(exchange, symbol);
  const [bidValue, askValue] = await prices(i);
  const bid = positive(bidValue, 'bid'),
    ask = positive(askValue, 'ask');
  if (bid.gt(ask)) throw new OrderKitError('Crossed order book');
  const mid = ask.plus(bid).div(2);
  return {
    ...i,
    bid: exactNumber(bid),
    ask: exactNumber(ask),
    mid: mid.toNumber(),
    spreadBps: ask.minus(bid).div(mid).mul(10000).toNumber(),
    timestamp: Date.now(),
  };
}
