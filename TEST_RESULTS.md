# Test results

Checks were run against the current working tree, including pre-existing uncommitted changes.

| Command | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass — no warnings |
| `npm test` | Pass — 8 test files, 35 tests |
| `npm run build` | Pass — optimized Next.js 16.4.6 production build |
| `npm run test:e2e` | Started; final result was not available at the time this report was updated |

## Details and limitations

- The PGlite suite applies the checked-in migrations to an isolated database. It covers owner authorization, password reauthentication, provisioned staff membership linking, owner-role rejection, rate limiting, tenant isolation and financial write behavior.
- Staff form validation tests cover normalized contact details, strong passwords, password confirmation and prevention of owner-role creation.
- A later check of the shared browser page at `http://127.0.0.1:3217/login` showed `ERR_CONNECTION_REFUSED`; the local app server was not available for a current browser-flow verification.
- Financial and authenticated account-provisioning browser workflows require dedicated loopback Supabase/PostgreSQL fixtures. The fixture environment variables are not configured, so no live account or financial record was created.
- No live Supabase auth, verification email delivery, receipt storage, production export, deployment, or production performance test was run.
