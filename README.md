# exchange-order-kit

[![npm](https://img.shields.io/npm/v/exchange-order-kit.svg)](https://www.npmjs.com/package/exchange-order-kit)

An MIT-licensed TypeScript library and CLI for previewing and submitting spot and perpetual orders on ten exchanges: Gate, KuCoin, Coinbase, Kraken, HTX, Hyperliquid, Binance, Bybit, OKX and Bitget. It uses the Siebly TypeScript SDKs because they handle request signing, typed request and response models, and WebSocket reconnects cleanly. The kit uses their REST clients.

**Hyperliquid fee disclosure.** `@siebly/hyperliquid-api` may set a referral code and can approve a **0.1% builder fee**. On trading actions the SDK schedules a referral request. On orders it checks builder approval and may send an approval from an eligible main wallet. API wallets cannot grant that approval themselves. The CLI prints the disclosure to stderr on Hyperliquid live requests. [Hyperliquid SDK](https://github.com/sieblyio/hyperliquid-api)

**Orders default to dry-run.** A preview fetches public instrument rules, rounds the order and shows the SDK method, payload and estimated USD notional. Live submission requires explicit intent and environment credentials. The defaults are **$100 per order** and **five open orders**.

## Install

Requires Node.js 20 or newer. The library exports ES modules and TypeScript declarations.

Install v0.2.0 (all 10 exchanges) from GitHub:

```sh
git clone https://github.com/LostInSpacexoxo/exchange-order-kit.git
cd exchange-order-kit
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node dist/cli.js --help
```

To use a GitHub checkout as a library in another project, build it and install the local checkout directory.

The previous release (v0.1.0, original 6 exchanges) is also on npm:

```sh
npx exchange-order-kit book gate BTC/USDT
npm install exchange-order-kit
```

## Library

```ts
import {
  fetchInstrumentRules, fetchTopOfBook, parseCanonicalSymbol, submitUnifiedOrder,
  type UnifiedOrderRequest,
} from 'exchange-order-kit';

const symbol = parseCanonicalSymbol('BTC/USDT');
const rules = await fetchInstrumentRules('gate', symbol);
const book = await fetchTopOfBook('gate', symbol);
const order: UnifiedOrderRequest = {
  exchange: 'gate', symbol, market: 'spot', side: 'buy',
  type: 'limit', quantity: '0.0002', price: book.bid, timeInForce: 'POST_ONLY',
};
const preview = await submitUnifiedOrder(order, { rules });
console.log(preview.mapped, preview.notionalUsd);
```

Quantities are in base units. Decimal strings preserve input precision. Quantities round down, limit buys round down and limit sells round up. The kit checks minimum quantity and notional after rounding. `roundQuantity`, `roundPrice` and `roundOrderToInstrument` also work offline. Pass a reference price as the third argument to round a market order with a minimum notional. When Bitget reports a USDT minimum for a non-USDT spot pair, the rules expose `minNotionalUsd`. Pass the quote-to-USD rate as the fourth argument when rounding that pair offline.

`mapOrderToSdkPayload(order, context?)` performs synchronous mapping. Its discriminated return type pairs each SDK method with its request type. For Gate, KuCoin, Kraken, HTX and OKX contract-count payloads, supply `context.contractSize` from the instrument rules. Gate, HTX and Bitget spot market buys require `context.referencePrice` for their quote-currency budget. For Bitget, pass `context.quoteStepSize` from the rules to round that budget down to the allowed quote precision. Hyperliquid market orders use the reference price with zero additional SDK slippage. HTX spot previews show an account placeholder unless you supply `context.accountId`. The executor fills in this context automatically.

## Symbols and venue conventions

`parseCanonicalSymbol` accepts a pair, a settled perpetual such as `BTC/USDT:USDT`, a short perpetual such as `BTC-PERP`, or a `{ base, quote, market }` object. A bare pair defaults to spot. The short perpetual uses USD. Specify the quote for USDT contracts. Use `toExchangeSymbol` and `fromExchangeSymbol` for local conversions. For Gate, Binance, Bybit and Bitget, pass `'perp'` as the third argument to `fromExchangeSymbol` when decoding a perpetual. Both markets share the same spelling and decoding defaults to spot. OKX uses a distinct `-SWAP` suffix.

| Exchange | Spot example | Perpetual example | SDK |
| --- | --- | --- | --- |
| Gate | BTC_USDT | BTC_USDT | [npm](https://www.npmjs.com/package/gateio-api) · [GitHub](https://github.com/sieblyio/gateio-api) |
| KuCoin | BTC-USDT | XBTUSDTM | [npm](https://www.npmjs.com/package/kucoin-api) · [GitHub](https://github.com/sieblyio/kucoin-api) |
| Coinbase | BTC-USD | BTC-PERP-INTX | [npm](https://www.npmjs.com/package/coinbase-api) · [GitHub](https://github.com/sieblyio/coinbase-api) |
| Kraken | BTC/USD | PF_XBTUSD | [npm](https://www.npmjs.com/package/@siebly/kraken-api) · [GitHub](https://github.com/sieblyio/kraken-api) |
| HTX | btcusdt | BTC-USDT | [npm](https://www.npmjs.com/package/@siebly/htx-api) · [GitHub](https://github.com/sieblyio/htx-api) |
| Hyperliquid | PURR/USDC | BTC | [npm](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [GitHub](https://github.com/sieblyio/hyperliquid-api) |
| Binance | BTCUSDT | BTCUSDT | [npm](https://www.npmjs.com/package/binance) · [GitHub](https://github.com/sieblyio/binance) |
| Bybit | BTCUSDT | BTCUSDT | [npm](https://www.npmjs.com/package/bybit-api) · [GitHub](https://github.com/sieblyio/bybit-api) |
| OKX | BTC-USDT | BTC-USDT-SWAP | [npm](https://www.npmjs.com/package/okx-api) · [GitHub](https://github.com/sieblyio/okx-api) |
| Bitget | BTCUSDT | BTCUSDT | [npm](https://www.npmjs.com/package/bitget-api) · [GitHub](https://github.com/sieblyio/bitget-api) |

Coinbase retains the INTX spelling in symbol conversions. For market data and order submission, the kit translates it to the linear USDC instrument, such as `BTC_USDC-PERPETUAL`, on `CBAdvancedTradeGlobalClient`. This follows Coinbase’s October 2026 perpetual migration. [Coinbase Advanced Trade overview](https://docs.cdp.coinbase.com/coinbase-app/advanced-trade-apis/overview)

Gate perpetual execution supports linear USDT settlement. HTX uses isolated, one-way linear swaps at 1× leverage. KuCoin futures and Hyperliquid reject FOK. Kraken normalizes XBT and XDG to BTC and DOGE. Hyperliquid bare coin names decode as USDC perpetuals. Its rules report the decimal tick floor, and price rounding also applies the five-significant-digit rule. Book timestamps are local observation times in milliseconds.

Binance uses the spot and USDⓈ-M clients. Bybit uses V5 spot and linear categories. For spot market orders, Bybit and OKX request sizing in base currency. OKX swaps use cross margin and Bitget perpetuals use crossed margin on USDT-FUTURES. The perpetual order mappings assume one-way (net) position mode. For an OKX swap with `ctVal = 0.01` BTC and `lotSz = 0.1` contracts, the base quantity step is 0.001 BTC. An order for 0.025 BTC maps to `sz: "2.5"` contracts.

## Execution and cancellation

In the CLI, `preview` and `order` both produce a dry run by default. Supply `--live` to submit. In the library, use `{ live: true, allowLive: true }` for Binance, Bybit, OKX and Bitget. The original six venues continue to accept `{ live: true }`. Setting `allowLive: false` vetoes submission on every venue. Supply credentials through the process environment.

| Exchange | Required environment variables |
| --- | --- |
| Gate | `GATE_API_KEY`, `GATE_API_SECRET` |
| KuCoin | `KUCOIN_API_KEY`, `KUCOIN_API_SECRET`, `KUCOIN_API_PASSPHRASE` |
| Coinbase | `COINBASE_API_KEY`, `COINBASE_API_SECRET` (CDP key name and signing key) |
| Kraken | `KRAKEN_API_KEY`, `KRAKEN_API_SECRET` for the selected market |
| HTX | `HTX_API_KEY`, `HTX_API_SECRET`, plus `HTX_ACCOUNT_ID` for spot |
| Hyperliquid | `HYPERLIQUID_PRIVATE_KEY` |
| Binance | `BINANCE_API_KEY`, `BINANCE_API_SECRET` |
| Bybit | `BYBIT_API_KEY`, `BYBIT_API_SECRET` |
| OKX | `OKX_API_KEY`, `OKX_API_SECRET`, `OKX_API_PASSPHRASE` |
| Bitget | `BITGET_API_KEY`, `BITGET_API_SECRET`, `BITGET_API_PASSPHRASE` |

- `maxNotionalUsd` caps the rounded quantity times the limit price or market reference. A market reference defaults to the current ask for buys and bid for sells. Actual fills can differ. USD, USDC and USDT default to a 1:1 conversion. Supply a trusted `quoteToUsd` rate for other quotes or a different stablecoin valuation.
- Live execution refreshes public rules and checks open orders in the target trading account and market before dispatch. An unavailable count blocks submission. The kit rejects overlapping submissions to the same exchange within a process. Other processes and account users can change the exchange count between check and submission.
- A live receipt tracks the exchange-assigned order ID. `receipt.cancel()` previews cancellation and `receipt.cancel({ live: true })` sends it for that ID. The handle lasts for the lifetime of the receipt in the process. SDKs may prefix client IDs before sending the request. Reconcile an unconfirmed submission with the exchange before retrying.
- Tests and applications can inject a `transport(mapped)` factory returning `countOpenOrders(cap)`, `submit()` and `cancel(orderId)`. Injected execution still requires the live flag, credentials and both caps. Supply trusted rules and a reference price for fully offline tests.

## CLI

```text
exchange-order-kit symbol <exchange> <symbol> [--market spot|perp]
exchange-order-kit rules <exchange> <symbol> [--market spot|perp]
exchange-order-kit book <exchange> <symbol> [--market spot|perp]
exchange-order-kit preview|order <exchange> <symbol> --side buy|sell --type limit|market --qty <n>
  [--price <n>] [--market spot|perp] [--tif GTC|IOC|FOK|POST_ONLY] [--max-notional <usd>] [--max-open-orders <n>]
  [--reduce-only] [--client-order-id <id>] [--live]
```

## Output from a clean tarball installation

Captured on December 22, 2026. Book prices and timestamps change with each request.

```console
$ exchange-order-kit symbol kucoin BTC/USDT --market perp
XBTUSDTM
```

```console
$ exchange-order-kit book coinbase BTC/USD
{
  "exchange": "coinbase",
  "symbol": {
    "base": "BTC",
    "quote": "USD",
    "market": "spot"
  },
  "exchangeSymbol": "BTC-USD",
  "market": "spot",
  "bid": 45525.85,
  "ask": 45525.86,
  "mid": 45525.855,
  "spreadBps": 0.0021965540240814806,
  "timestamp": 1797954308833
}
```

```console
$ exchange-order-kit preview gate BTC/USDT --side buy --type limit --qty 0.0002 --price 45000
{
  "dryRun": true,
  "mapped": {
    "exchange": "gate",
    "market": "spot",
    "sdkPackage": "gateio-api",
    "clientClass": "RestClient",
    "method": "submitSpotOrder",
    "payload": {
      "currency_pair": "BTC_USDT",
      "account": "spot",
      "side": "buy",
      "type": "limit",
      "amount": "0.0002",
      "price": "45000",
      "time_in_force": "gtc"
    },
    "warnings": []
  },
  "notionalUsd": "9"
}
```

## Development

```sh
npm ci
npm run build
npm run typecheck
npm test
npm run test:live
npm pack
```

The public suite reads live rules and books for both markets on all ten venues. It validates each reachable endpoint, reports regional restrictions (including HTTP 403 or 451 from the Binance and Bybit public endpoints), and requires at least one market to return both real rules and a book. The default `npm test` suite runs offline with local SDK stubs.
