# Security audit

## Scope

Static review of the current source, checked-in Supabase migrations/configuration and automated tests. The live Supabase project, Vercel settings, production secrets and real user records were not accessed. This is not a production penetration test or a claim that deployment is secure.

## Positive controls observed

- Supabase server helpers are marked `server-only`; the privileged client reads `SUPABASE_SECRET_KEY` from the server environment and does not provide a fallback key.
- Normal requests use the authenticated SSR client. Dashboard access checks active business membership, and sensitive writes are routed through database functions with role and tenant checks.
- Public table writes are revoked in the migration; row-level policies scope reads by active membership. PGlite tests exercise role restrictions and cross-business isolation.
- Database writes include request-ID replay protection, revision checks, date locks and audit rows. Owner-sensitive operations require a recent password-authentication event.
- Receipt uploads validate size and file signatures, use generated immutable paths and a private bucket. Storage policies restrict upload/read to active members and linked receipts.
- Export and receipt routes check the signed-in user and role/membership before returning data. Sensitive responses use private/no-store caching.
- Incident logs use allow-listed fields rather than logging request payloads, emails, tokens or exception bodies.
- Supabase public signup is disabled. Staff accounts are created only after server-side owner authorization using Auth Admin; email verification is a separate step, and temporary-password accounts are gated until password change.

## Findings and required verification

1. **Privileged secret unavailable locally.** `SUPABASE_SECRET_KEY` is not configured in the local environment, so direct staff provisioning cannot be verified end-to-end here. Verify presence in the intended Vercel environment without printing the secret; never add a `NEXT_PUBLIC_` prefix.
2. **Live policies are unverified.** Tests validate the checked-in migrations against PGlite, not the current hosted project's schema, Auth settings, storage bucket or deployed migration history. Compare the live state before release.
3. **Provider-level auth controls need confirmation.** Verify production staff-verification and recovery redirect URLs, email confirmation, password policy, MFA/strong-auth expectations, delivery and provider rate limits in Supabase/Vercel. The app code cannot prove provider configuration.
4. **Rate limiting coverage needs review.** Staff account creation is owner-only and limited per business in the database. Confirm Supabase Auth limits for login, verification and recovery, and consider abuse controls for other sensitive endpoints based on observed traffic.
5. **Security headers are partial.** The Next config sets content-type, framing, referrer and permissions headers. A Content Security Policy is not configured; assess compatibility and add a policy deliberately rather than deploying an untested restrictive header.
6. **Schema/index findings require live evidence.** Review advisor warnings and foreign-key indexes against the live schema before changing migrations. No schema changes were made.
7. **Production file handling remains a release check.** Confirm the deployed receipt bucket is private, file-size/MIME limits match the app and RLS policies have been applied. Do not use the service secret for ordinary storage operations.

## Required release checks

- Confirm server/client environment boundaries and secret presence in Vercel settings without revealing values.
- Verify live migration history, RLS for every role and cross-business denial in staging.
- Test direct staff creation, email verification, required initial password change, password recovery, receipt upload/download and report exports with dedicated staging accounts.
- Review logs for accidental PII/secret exposure and verify the chosen monitoring/alerting path.
- Follow the [production deployment checklist](./PRODUCTION_DEPLOYMENT_CHECKLIST.md).
