# Project status

## Scope and safeguards

This is a repository-level review of the current working tree, which already contains extensive uncommitted application, test and migration changes. Those changes were preserved. No production deployment, secret change, live query, or live migration was performed.

## Verified

- Next.js 16.4.6 / React 19 / TypeScript / npm project; Supabase is the database, Auth and private receipt-storage provider.
- TypeScript, ESLint, unit/database tests, and the optimized production build pass (see [test results](./TEST_RESULTS.md) for the latest run).
- The database test suite applies all checked-in migrations to isolated PGlite and covers tenant isolation, role restrictions, idempotent writes, version checks, day locks, cash reconciliation and receipt-storage RLS.
- The dashboard presents six date-scoped cards. Accounting gross sales remain cash plus UPI; custom Full Sales adds only the separately stored Sales Cash Expenses field. Recorded Expense-page totals remain independent, and cash reconciliation subtracts both distinct outflow sources. Component and isolated database tests cover the ₹4,700 + ₹1,160 + ₹700 example, cash count preservation, date filters, idempotency and day locking.
- The current full E2E run did not return final output; the shared browser page later reported `ERR_CONNECTION_REFUSED`. Earlier browser results are documented separately and are not current verification of this financial change. Authenticated financial checks still require isolated Supabase/PostgreSQL fixtures.
- The app implements server-side session/membership checks, role-gated operations, sales/expense entry, data-sheet pagination, reports/exports, private receipt handling, and a PWA shell. These are source-code findings, not proof of live Supabase behavior.
- Staff Management now creates accounts directly through the server-only Auth Admin API, assigns only manager/staff/viewer roles, sends a separate verification email, and requires a password change before app access. PGlite tests cover provisioned membership linking, owner-role rejection, and the staff-creation rate limit.
- Two issues found by local checks were corrected: the recovery-event claim type guard and trailing whitespace in successful form-status text.
- On the selected owner business date, Dashboard and Expenses showed no saved expenses and Settings showed no active expense categories; the expense form correctly blocks saving and points owners to Settings. No live financial record was inserted.
- The Data Sheet endpoint returned `PGRST202` for `tracker_transaction_page`. The page now identifies the existing migration required and provides a retry preserving date/filter parameters. That migration has not been applied to the live project.

## Partially verified

| Area | Current evidence | Remaining verification |
| --- | --- | --- |
| Authentication and staff | Server-side direct provisioning, authorization, profile verification state, password-change gating, and isolated database tests are implemented. | The browser account-creation flow and email delivery require local Supabase fixtures; no live account, email, or production session was tested. |
| Sales and expenses | Sales Cash Expenses has an additive migration, a separate per-date save field, custom dashboard/chart totals, and reconciliation tests; expense records remain categorized independently. | Authenticated browser workflow needs isolated local E2E fixtures. The migration is not applied to production. |
| Reports and exports | Routes implement CSV/PDF generation and role checks. | No authenticated browser export against live/staging records was run. |
| Receipt uploads | Byte/type/size validation and storage policies exist in code/migrations. | Actual bucket configuration, signed downloads and production policies were not queried. |
| Database performance | Query/index patterns were inspected in migrations and app code. | No production advisor output, `EXPLAIN (ANALYZE, BUFFERS)`, or India-to-Japan latency measurement was available. |
| Deployment | Production build passes; Next.js defaults are used without a checked-in Vercel config file. | Vercel project settings, domains, deployment env and release health are not accessible from this audit. |

## Blockers and risks

- `SUPABASE_SECRET_KEY` is not configured in the local environment, so privileged staff account creation cannot be exercised end-to-end here. Check the Vercel environment by presence only; do not print or commit the value.
- The checked-in migration state is tested in PGlite, but whether every migration is applied to the intended Supabase project remains unverified.
- Some actor/reference foreign-key columns do not have an evident matching index in the migration source. Confirm the current advisor findings and workload with query plans before proposing index changes.
- Production authentication, staff verification-email delivery, RLS/storage configuration, financial browser flows, and deployment readiness remain unverified.
- Offline mode serves the app shell only; offline financial writes are not supported.

## Prioritized next steps

1. Configure and verify the server-only Supabase secret and Auth redirect allowlist in the intended environment without exposing the secret.
2. Apply the staff provisioning migration only after approval, then run account creation and financial E2E against dedicated isolated fixtures.
3. Review current Supabase advisor output and representative query plans before any index migration.
4. Capture authenticated desktop/mobile Web Vitals and request timings with representative data before making further performance changes.
5. Complete the [production deployment checklist](./PRODUCTION_DEPLOYMENT_CHECKLIST.md) before release.

