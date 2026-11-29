# Browser Test Report — Sabarish Fast Food

**Date:** 2026-11-29  
**Application:** Sabarish Fast Food – Sales & Expense Management System (`v1.0.0`, Next.js 16.4.6, React 19.2.8, Supabase)  
**Target URL:** `http://localhost:3000` (local `next dev --webpack` connected to Supabase project `omwktjfkkrpbqqnqpwuu`)  
**Browser:** Playwright `1.65.1` (`chromium-1255` / `chromium_headless_shell-1255`)  
**Viewports Tested:** 320×720, 375×812, 390×844, 430×932, 768×1024, 1024×768, 1440×900, 1920×1080  

## Summary

| Category | Total | Passed | Failed | Blocked |
|---|---:|---:|---:|---:|
| Public / Auth / Route Protection / Responsive / API Guards (Executed in Chromium) | 18 | 18 | 0 | 0 |
| Authenticated Write-Based E2E (`dashboard`, `sales`, `expenses`, `data-sheet`, `reports-settings`, `business`) | 6 suites | 0 | 0 | 6 suites (no isolated Supabase test stack) |
| Unit & Component Tests (`npm test` / Vitest, current run) | 35 | 35 | 0 | 0 |

> **Blocker Note (Authenticated Write-Based Browser Tests):**  
> Per project rules, production data in `omwktjfkkrpbqqnqpwuu` must not be modified. Running the isolated write-based Playwright suites requires either Docker Desktop (`supabase start`) or `E2E_SUPABASE_URL`, `E2E_SUPABASE_SERVICE_KEY`, and `E2E_DB_URL` pointing to an isolated test Supabase project. Docker Desktop was not running in this environment, and `.local/dbtools/auth.exe` is not pre-built. All 6 write-based Playwright suites are implemented and ready in `tests/e2e/`.

## Previously Recorded Browser Test Cases (Live Chromium)

| Test ID | Description | Status | Notes |
|---|---|---|---|
| `AUTH-001` | Login page branding, headings, inputs, labels, footer | **PASS** | Verified in Chromium (`3.0s`) |
| `AUTH-001b` | Hero image `/images/wok.webp` loads (`705×882`, `complete: true`) | **PASS** | Verified in Chromium (`1.4s`) |
| `AUTH-001c` | Password visibility toggle switches `password` ↔ `text` | **PASS** | Verified in Chromium (`1.9s`) |
| `AUTH-001d` | Mobile `320×720` zero horizontal overflow | **PASS** | Fixed 14px overflow in `src/app/globals.css`; re-verified `scrollWidth === 320` (`3.8s`) |
| `AUTH-001e` | Forgot password / recovery mode UI & Back link | **PASS** | Verified in Chromium (`2.1s`) |
| `AUTH-002` | Empty login triggers HTML5 required-field validation, no crash | **PASS** | Verified in Chromium (`2.1s`) |
| `AUTH-003` | Incorrect credentials show error alert, no password leak | **PASS** | Verified against live Supabase Auth (`3.2s`) |
| `AUTH-007` | Direct access to `/dashboard`, `/sales`, `/expenses`, `/data-sheet`, `/reports`, `/staff`, `/settings` redirects to `/login` | **PASS** | Verified in Chromium (`16.7s`) |
| `AUTH-007b` | Root `/` redirects appropriately when logged out | **PASS** | Verified in Chromium (`26.8s`) |
| `RESP-320`–`1920` | Zero horizontal overflow across all 8 required viewports | **PASS** | 320, 375, 390, 430, 768, 1024, 1440, 1920 all passed |
| `SEC-API` | Unauthenticated `/api/export` and `/api/receipts/[id]` return 401/403 | **PASS** | Verified in Chromium request context (`14.5s`) |

## Blocked Browser Test Cases (Prepared in `tests/e2e/`)

- `AUTH-004`, `AUTH-005`, `AUTH-006`, `AUTH-008` — **BLOCKED** (requires isolated test credentials)
- `DASH-001` to `DASH-005` (`tests/e2e/dashboard.spec.ts`) — **BLOCKED** (requires isolated Supabase)
- `SALES-001` to `SALES-007` (`tests/e2e/sales.spec.ts`) — **BLOCKED** (requires isolated Supabase)
- `EXP-001` to `EXP-011` (`tests/e2e/expenses.spec.ts`) — **BLOCKED** (requires isolated Supabase)
- `DATA-001` to `DATA-007` (`tests/e2e/data-sheet.spec.ts`) — **BLOCKED** (requires isolated Supabase)
- `STAFF-001` to `STAFF-005` (`tests/e2e/business.spec.ts`) — **FAIL (Spec Mismatch)** / **BLOCKED** (see `BUG_REPORT.md` #2)
- `REPORT-001` to `REPORT-007`, `SETTINGS-001` to `SETTINGS-005` (`tests/e2e/reports-settings.spec.ts`) — **BLOCKED** (requires isolated Supabase)

## Screenshots Captured

- Desktop Login (`1440×900`): `C:\Users\Admin\.gemini\antigravity\brain\dec07487-e304-42c8-a696-0f60f68309f8\screenshots\login-desktop.png`
- Mobile Login (`320×720`, after overflow fix): `C:\Users\Admin\.gemini\antigravity\brain\dec07487-e304-42c8-a696-0f60f68309f8\screenshots\login-mobile-320.png`

## Current Financial Change Verification (2026-11-29)

- The targeted isolated suite passed: 28 tests across analytics, dashboard, database and financial forms.
- Full local checks passed: TypeScript, ESLint, 35 Vitest tests, and production build.
- `npm run test:e2e` was started, but its final output was unavailable after interruption. The current shared browser page returned `ERR_CONNECTION_REFUSED`; no current authenticated UI flow or screenshot is claimed.
- The Sales Cash Expenses migration remains unapplied to live Supabase. Isolated test results do not prove production behavior.
