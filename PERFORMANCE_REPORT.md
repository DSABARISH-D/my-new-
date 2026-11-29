# Performance Report — Sabarish Fast Food

**Date:** 2026-11-29  
**Measurement Environment:** Local `next dev --webpack` on `http://localhost:3000` (Playwright Chromium `1.65.1`) + code/query-path inspection.

## Live Browser Baseline Measurements (`/login`)

| Metric | Desktop (1440×900) | Mobile (320×720) |
|---|---:|---:|
| Navigation to `load` event | 1,391 ms | 1,672 ms |
| Console errors | 0 | 0 |
| Failed network requests | 0 | 0 |
| Hero image (`/images/wok.webp`) | Loaded (`705×882`) | Loaded (`705×882`) |

> Note: Authenticated route timings (`/dashboard`, `/expenses`, `/data-sheet`, `/reports`) could not be measured in Chromium because no isolated test account was available.

## Architectural Performance Audit (Confirmed in Code)

1. **Request Deduplication:** `sessionContext`, `requireContext`, `loadCategories`, `loadLedger`, and `loadStaff` in `src/lib/data.ts` are wrapped in React `cache()`, preventing duplicate auth/membership queries within a single RSC render.
2. **Parallel Queries:** `sessionContext()` runs `business_memberships`, `profiles`, and `user_preferences` concurrently via `Promise.all()`. `loadLedger()` fetches only the tables required by each route's `LedgerScope` (e.g., `expenses` scope only fetches `expenses`, `closings`, `categories`).
3. **Pagination:** `loadTransactionPage()` uses the `tracker_transaction_page` Postgres RPC returning 15 rows per page with server-computed totals. `Expenses` table paginates at 15 rows client-side for the selected day.
4. **Code Splitting:** `Trends` (`src/components/dashboard/trends.tsx`), `TrendChart`, and `CategoryChart` (`recharts`) are dynamically imported with `{ ssr: false }`.
5. **Security & Cache Headers:** `src/proxy.ts` sets `Cache-Control: private, no-store` on all workspace routes; `next.config.ts` sets `poweredByHeader: false` and `Cache-Control: no-cache` on `/sw.js`.

## Follow-Up Recommendations

- Measure authenticated LCP, INP, CLS, and Supabase TTFB on `/expenses` and `/data-sheet` once an isolated staging/test Supabase environment is connected.
- Ensure `supabase/migrations/20261124054356_transaction_page.sql` is applied on the target Supabase project (the app gracefully renders `DataSheetUnavailable` if `PGRST202` is returned).
