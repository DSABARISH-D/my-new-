# Bug Report — Sabarish Fast Food

**Date:** 2026-11-29

## BUG-001: Horizontal Overflow on `/login` at 320px Mobile Viewport
- **Priority:** High
- **Status:** **FIXED & VERIFIED**
- **Reproduction Steps:**
  1. Open `/login` in Chromium at viewport `320×720`.
  2. Measure `document.documentElement.scrollWidth` vs `window.innerWidth`.
- **Expected Behavior:** `scrollWidth <= 320`; all inputs and buttons fit inside the 320px viewport.
- **Actual Behavior (Before Fix):** `scrollWidth` was `334px` (14px overflow); `.auth-box`, inputs, and Sign In button clipped past the right viewport edge.
- **Root Cause:** `.auth-form-column` and `.login-form` in `src/app/globals.css` used `display: grid` without `grid-template-columns: minmax(0, 1fr)` / `min-width: 0`, allowing intrinsic input widths to expand the grid track beyond 320px.
- **Fix Applied:** Added `grid-template-columns: minmax(0, 1fr); width: 100%; min-width: 0` to `.auth-form-column`, `min-width: 0` to `.auth-box`, and `grid-template-columns: minmax(0, 1fr)` to `.login-form` in `src/app/globals.css`.
- **Verification:** Re-tested in Chromium at `320×720` (`scrollWidth: 320`, `bad: []`) and passed `AUTH-001d` + `RESP-320`.

## BUG-002: Previous-Day Date Selection Trap on Sales & Expenses Pages (`SALES-002` / `EXP-009`)
- **Priority:** High
- **Status:** **FIXED (Code Verified; E2E Blocked Pending Isolated DB)**
- **Reproduction Steps:**
  1. Open `/sales` or `/expenses`.
  2. Change the top-right `Business date` `<input type="date">` to `2026-11-26` without clicking the `Apply` button.
  3. Enter sales/expense amounts and click Save.
- **Expected Behavior:** Selecting a date updates the active business date to `2026-11-26` so the entry saves with `business_date = 2026-11-26`.
- **Actual Behavior (Before Fix):** `DatePicker` in `src/components/modules/shared.tsx` did not submit on `onChange`, leaving the URL/page on today's date and saving the record under today's date unless the user clicked `Apply`.
- **Fix Applied:** Added `onChange` auto-submit (`if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) e.currentTarget.form?.requestSubmit()`) to `DatePicker` in `src/components/modules/shared.tsx`, while retaining the `Apply` button.

## BUG-003: Staff Creation Uses Email Invitation Instead of Direct Password Creation (`STAFF-001` / `STAFF-002`)
- **Priority:** High (Requirement Gap)
- **Status:** **IMPLEMENTED LOCALLY (Production migration and browser flow unverified)**
- **Expected Behavior (Per QA Spec):** Staff management supports direct staff creation without sending invitation emails, with fields: Full Name, Phone Number, Email Address, Role, Initial Password, Confirm Password.
- **Fix Applied:** Staff Management uses server-side `auth.admin.createUser`, owner authorization, role restrictions, rate limiting, a separate email-verification email, and required temporary-password change. The workflow does not send an invitation email.
- **Remaining Verification:** The required server-only secret and isolated E2E fixture variables are unavailable locally. Do not claim live email delivery or production provisioning is verified.

## BUG-004: `tests/db.test.ts` Failure (`permission denied for table users`)
- **Priority:** Medium
- **Status:** **FIXED**
- **Details:** The isolated test now creates fixtures with the proper database role and covers administrator-provisioned membership linking. The current unit/database test result is recorded in `TEST_RESULTS.md`.

## Accounting Model Verification (`DASH-001`)
- **Confirmed Root Cause:** The original Sales form had no independent Sales Cash Expenses field. The dashboard “Cash-Paid Expenses” card used the paid-cash portion of Expense-page transactions, while actual closing cash was stored separately in `cash_reconciliations.actual_amount`. A closing cash count is never an expense.
- **Fix Prepared:** `daily_sales.sales_cash_expenses` stores the date-scoped manual Sales-page value. The custom Full Sales formula is `cash + UPI + sales_cash_expenses`; accounting gross sales remain `cash + UPI`. Categorized Recorded Expenses are not copied into the new field. Reconciliation subtracts recorded paid-cash expenses and the separately entered Sales Cash Expenses, while preserving the actual count.
- **Migration:** `supabase/migrations/20261129091100_sales_cash_expenses.sql` adds the field with a zero default and updates the protected save RPC. It has not been applied to the live Supabase project; approval is required before applying it.
- **Verification:** Isolated component/database tests cover the ₹4,700 + ₹1,160 + ₹700 example, ₹1,200 recorded Chicken expense, ₹2,800 expected/actual cash, retry idempotency, and locked-day rejection. Authenticated browser checks are blocked until isolated E2E fixtures are configured.
