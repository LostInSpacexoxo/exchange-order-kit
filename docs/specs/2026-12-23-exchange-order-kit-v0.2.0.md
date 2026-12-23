# Exchange order kit v0.2.0

## Goal

Add Binance, Bybit, OKX and Bitget spot and linear perpetual routes to the library and CLI while preserving the original six venues and v0.1 API.

## Decisions

- Use the installed SDK request and response types, keyless clients for rules and quotes, and the existing guarded transport for authenticated orders and receipt cancellation.
- Keep kit quantities in base units. Normalize OKX swap increments and minima using the contract value and convert back to contracts for submission. Use USDT-FUTURES for Bitget perpetuals.
- Check concatenated symbols against the base and quote in public metadata before execution. Apply Binance market-specific lot and notional filters and round Bitget spot market-buy budgets down to the quote increment.
- Keep preview as the default for both preview and order CLI commands. Require both `live: true` and `allowLive: true` for the four new library routes. The CLI supplies both with `--live`. Require credentials and both safety checks before dispatch.

## Acceptance criteria

All ten venues support symbol conversion, rules, books and typed order previews. Each new market maps limit and market orders, supported time in force, base sizes and client IDs accurately. Live routes count open orders for their market, fail closed and keep SDK errors and credentials out of output.

## Test plan

Use local SDK stubs for normalization, rounding, exact payloads, live preflight, submission, cancellation and CLI behavior. Extend the opt-in public suite to both markets on ten venues, allowing documented regional denials. Run typecheck, build, offline tests and git diff --check. Leave public API checks to the reviewer per the production-access constraint.
