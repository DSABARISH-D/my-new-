# Sabarish Fast Food

Mobile-first sales and expense management built with Next.js 16, React 19, Supabase PostgreSQL/Auth/Storage, Tailwind CSS, Recharts and PDF-lib.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local`.
3. Configure the Supabase URL and publishable key.
4. Configure `SUPABASE_SECRET_KEY` only in a trusted server environment. It is required for owner-authorized server-side staff account creation and must never use a `NEXT_PUBLIC_` prefix.
5. Set `APP_URL` to the application origin.
6. Apply all SQL migrations in `supabase/migrations` in filename order to the intended Supabase environment. Do not apply migrations to production without approval and a recovery plan.
7. Start the app with `npm run dev`.

Never commit `.env.local` or any service-role/secret key. `.env.example` contains empty Supabase credentials and a localhost `APP_URL` for local setup.

## Staff account setup

Owners create staff accounts directly from Staff Management. Account creation uses the server-only Supabase Auth Admin API, assigns a non-owner business role, and sends a separate email-verification link (not an invitation). New accounts remain blocked until the email is verified and the temporary password is changed. Configure the Auth redirect allowlist for `/auth/confirm?purpose=staff-setup` and set `APP_URL` to the correct environment origin.

The staff provisioning migration must be applied to the intended Supabase environment before enabling this workflow. Do not apply it to production without explicit approval and a recovery plan.

## Financial definitions

Accounting gross sales remain `Cash Sales + UPI Sales`. Dashboard **Full Sales** is a separate custom display total: `Cash Sales + UPI Sales + Sales Cash Expenses`. The Sales Cash Expenses value is stored on the daily sales row, not copied from categorized Expense-page entries and not used as accounting revenue. Cash reconciliation subtracts that distinct outflow in addition to recorded paid-cash expenses; enter only outflows that are not already recorded as paid on the Expense page.

The `sales_cash_expenses` migration must be applied before deploying code that reads or writes the new field. Existing rows default to zero. Do not apply this or any other migration to production without approval.

## Checks

- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run build`
- `npm run test:e2e`

The database tests execute the SQL migrations in an isolated PGlite database. Financial browser tests require dedicated loopback Supabase/PostgreSQL fixtures; they are skipped when the E2E fixture variables are not configured.

## PWA and Android packaging

The site includes a web manifest, install icons and an offline shell. Offline transaction entry/synchronization is not implemented. Keep the website as the primary mobile app; Android packaging can be evaluated later with a Trusted Web Activity (for example, Bubblewrap) after the HTTPS production origin, manifest and Digital Asset Links are ready. No APK is currently produced.

## Project reports

- [Project status](./PROJECT_STATUS.md)
- [Performance report](./PERFORMANCE_REPORT.md)
- [Security audit](./SECURITY_AUDIT.md)
- [Test results](./TEST_RESULTS.md)
- [Production deployment checklist](./PRODUCTION_DEPLOYMENT_CHECKLIST.md)
