# Exchange order kit

## Goal

Ship an MIT-licensed Node 20+ ESM TypeScript package and CLI for unified spot and perpetual orders on Gate, KuCoin, Coinbase, Kraken, HTX and Hyperliquid.

## Decisions

- Inspect the installed SDK declarations and implementations for each adapter. Use their public REST clients for instrument rules and top of book, and their authenticated order methods for explicit live execution.
- Represent orders in base units. Validate market-specific capabilities and fail closed when a venue needs additional instrument metadata or a safety check cannot be completed.
- Default to previews. Require explicit live intent, environment credentials, a USD notional check and an open-order check before dispatch. Keep credentials and raw SDK errors out of CLI output.
- Treat cancellation as restricted to kit-owned orders. Disclose the Hyperliquid SDK's referral and builder fee behavior in the README and live CLI.
- Use decimal arithmetic for increments, exchange minima and caps.
- Preserve Coinbase’s requested INTX display alias. Translate it to the USDC linear instrument in CBAdvancedTradeGlobalClient for public data and orders, following Coinbase’s October 2026 migration.

## Acceptance criteria

All six venues support symbol normalization, rules and quotes, and typed payload previews. Unsupported order combinations have actionable errors. The CLI exposes symbol, rules, book and preview. The npm tarball contains compiled declarations, executable CLI, README and license.

## Test plan

Exercise aliases and round trips, rounding, venue payloads, limits, mocked authenticated execution and CLI behavior with Node's test runner. Run build, typecheck, unit and keyless public suites. Install the packed artifact into a clean temporary directory and capture actual CLI output. Use only public market data and local mocks for submission.
