export const exchanges = [
  'gate',
  'kucoin',
  'coinbase',
  'kraken',
  'htx',
  'hyperliquid',
  'binance',
  'bybit',
  'okx',
  'bitget',
] as const;
export type ExchangeId = (typeof exchanges)[number];
export type MarketType = 'spot' | 'perp';
export interface CanonicalSymbol {
  base: string;
  quote: string;
  market: MarketType;
}
export type SymbolInput = string | CanonicalSymbol;
export type Numeric = number | string;
export interface UnifiedOrderRequest {
  exchange: ExchangeId;
  symbol: SymbolInput;
  market: MarketType;
  side: 'buy' | 'sell';
  type: 'limit' | 'market';
  quantity: Numeric;
  price?: Numeric;
  timeInForce?: 'GTC' | 'IOC' | 'FOK' | 'POST_ONLY';
  reduceOnly?: boolean;
  clientOrderId?: string;
}
export interface InstrumentRules {
  exchange: ExchangeId;
  symbol: CanonicalSymbol;
  exchangeSymbol: string;
  market: MarketType;
  tickSize: number;
  stepSize: number;
  minQuantity?: number;
  minNotional?: number;
  /** Increment for a spot market buy expressed in quote currency. */
  quoteStepSize?: number;
  /** Overrides for exchanges with separate market-order filters. */
  marketStepSize?: number;
  marketMinQuantity?: number;
  marketMinNotional?: number;
  /** USD floor when the venue reports a dollar minimum for a non-dollar pair. */
  minNotionalUsd?: number;
  priceDecimals?: number;
  quantityDecimals?: number;
  /** Base units represented by one linear futures contract. */
  contractSize?: number;
}
export interface TopOfBook {
  exchange: ExchangeId;
  symbol: CanonicalSymbol;
  exchangeSymbol: string;
  market: MarketType;
  bid: number;
  ask: number;
  mid: number;
  spreadBps: number;
  /** Local observation time, Unix milliseconds. */
  timestamp: number;
}
export interface SafetyLimits {
  maxNotionalUsd: number;
  maxOpenOrders: number;
  allowLive: boolean;
}

type Route<E, M, P, C, K, T> = {
  exchange: E;
  market: M;
  sdkPackage: P;
  clientClass: C;
  method: K;
  payload: T;
  warnings: string[];
};
export type MappedSdkOrder =
  | Route<'binance', 'spot', 'binance', 'MainClient', 'submitNewOrder', import('binance').NewSpotOrderParams>
  | Route<
      'binance',
      'perp',
      'binance',
      'USDMClient',
      'submitNewOrder',
      import('binance').NewFuturesOrderParams
    >
  | Route<
      'bybit',
      'spot',
      'bybit-api',
      'RestClientV5',
      'submitOrder',
      import('bybit-api').OrderParamsV5 & { category: 'spot' }
    >
  | Route<
      'bybit',
      'perp',
      'bybit-api',
      'RestClientV5',
      'submitOrder',
      import('bybit-api').OrderParamsV5 & { category: 'linear' }
    >
  | Route<
      'okx',
      'spot',
      'okx-api',
      'RestClient',
      'submitOrder',
      import('okx-api').OrderRequest & { tdMode: 'cash' }
    >
  | Route<
      'okx',
      'perp',
      'okx-api',
      'RestClient',
      'submitOrder',
      import('okx-api').OrderRequest & { tdMode: 'cross' }
    >
  | Route<
      'bitget',
      'spot',
      'bitget-api',
      'RestClientV2',
      'spotSubmitOrder',
      import('bitget-api').SpotOrderRequestV2
    >
  | Route<
      'bitget',
      'perp',
      'bitget-api',
      'RestClientV2',
      'futuresSubmitOrder',
      import('bitget-api').FuturesPlaceOrderRequestV2
    >
  | Route<
      'gate',
      'spot',
      'gateio-api',
      'RestClient',
      'submitSpotOrder',
      import('gateio-api').SubmitSpotOrderReq
    >
  | Route<
      'gate',
      'perp',
      'gateio-api',
      'RestClient',
      'submitFuturesOrder',
      import('gateio-api').SubmitFuturesOrderReq
    >
  | Route<
      'kucoin',
      'spot',
      'kucoin-api',
      'SpotClient',
      'submitHFOrder',
      import('kucoin-api').SubmitHFOrderRequest
    >
  | Route<'kucoin', 'perp', 'kucoin-api', 'FuturesClient', 'submitOrder', import('kucoin-api').Order>
  | Route<
      'coinbase',
      'perp',
      'coinbase-api',
      'CBAdvancedTradeGlobalClient',
      'submitBuy' | 'submitSell',
      import('coinbase-api').AdvTradeGlobalPlaceOrderRequest
    >
  | Route<
      'coinbase',
      'spot',
      'coinbase-api',
      'CBAdvancedTradeClient',
      'submitOrder',
      import('coinbase-api').SubmitAdvTradeOrderRequest
    >
  | Route<
      'kraken',
      'spot',
      '@siebly/kraken-api',
      'SpotClient',
      'submitOrder',
      import('@siebly/kraken-api').SpotSubmitOrderParams
    >
  | Route<
      'kraken',
      'perp',
      '@siebly/kraken-api',
      'DerivativesClient',
      'submitOrder',
      import('@siebly/kraken-api').FuturesSendOrderParams
    >
  | Route<
      'htx',
      'spot',
      '@siebly/htx-api',
      'SpotClient',
      'submitOrder',
      import('@siebly/htx-api').SpotV1OrderPlaceReq
    >
  | Route<
      'htx',
      'perp',
      '@siebly/htx-api',
      'FuturesClient',
      'submitLinearSwapIsolatedOrder',
      import('@siebly/htx-api').FuturesSubmitOrderReq
    >
  | Route<
      'hyperliquid',
      MarketType,
      '@siebly/hyperliquid-api',
      'RestClient',
      'submitLimitOrder',
      import('@siebly/hyperliquid-api').SubmitLimitOrderRequest
    >
  | Route<
      'hyperliquid',
      MarketType,
      '@siebly/hyperliquid-api',
      'RestClient',
      'submitMarketOrder',
      import('@siebly/hyperliquid-api').SubmitMarketOrderRequest
    >;
