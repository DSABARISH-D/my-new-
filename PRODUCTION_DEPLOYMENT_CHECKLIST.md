# Production deployment checklist

Do not deploy, modify production secrets, or apply live migrations as part of this checklist without explicit approval.

## Environment and hosting

- [ ] Confirm the Vercel project, production domain and deployment branch.
- [ ] Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `APP_URL` for the correct environment.
- [ ] Configure `SUPABASE_SECRET_KEY` only as a server-side Vercel environment variable; verify presence without printing or copying its value into logs.
- [ ] Ensure no privileged key is exposed through a `NEXT_PUBLIC_` variable, source file, build output or client bundle.
- [ ] Confirm production and preview redirect URLs in Supabase Auth; keep preview and production environments appropriately isolated.
- [ ] Verify HTTPS and the `/api/health` response from the deployed origin.

## Database and storage

- [ ] Compare the live migration history with every SQL file in `supabase/migrations`.
- [ ] Back up production data and verify the recovery procedure before any approved migration.
- [ ] Confirm RLS and role behavior for owner, manager, staff and viewer, including blocked cross-business reads/writes.
- [ ] Confirm public Auth signup is disabled, staff-verification/recovery templates and redirect URLs are correct, and staff creation is server-only and owner-authorized.
- [ ] Confirm the `receipts` bucket is private, size/MIME constraints match the app, and policies only permit intended member access.
- [ ] Review advisor output and query plans for the highest-volume reads before changing indexes.
- [ ] Do not seed, reset, delete or overwrite live financial records for smoke testing.

## Build, release and smoke tests

- [ ] Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` on the release commit.
- [ ] Run Playwright financial tests against isolated local/staging fixtures; do not point test cleanup at production.
- [ ] In staging, verify login, recovery, direct staff creation, email verification, required initial password change, membership deactivation, sales/expense writes, locking/reopening, reports, exports and receipts.
- [ ] Check desktop and narrow mobile widths, keyboard navigation, loading/error states and offline shell behavior.
- [ ] Confirm logs/monitoring capture actionable failures without tokens, passwords, emails or financial payloads.
- [ ] Deploy only after approval; verify health, login and authorized reads immediately afterward, with a rollback plan.

## PWA and future APK

- [ ] Verify the production manifest, icon URLs, HTTPS service worker and install prompts.
- [ ] Treat offline mode as shell fallback only; do not promise offline financial entry.
- [ ] Android APK packaging is a later task. If selected, evaluate a Trusted Web Activity after the production origin and Digital Asset Links are verified; no APK/AAB is currently built.
