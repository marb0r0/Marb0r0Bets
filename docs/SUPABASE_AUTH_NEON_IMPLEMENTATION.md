# Supabase Auth + Neon: implementation foundation

## Decision

- Supabase Auth is the identity provider (email/password, email verification, password reset and session lifecycle).
- Neon remains the source of truth for application data.
- The backend verifies Supabase access tokens with Supabase Auth (server-side) before using the immutable `sub` UUID.
- The browser must never choose the database user ID, role, or plan.
- No Supabase service-role key or Neon connection string may be shipped to the browser.

## Neon schema

Apply `db/migrations/20261231_supabase_user_accounts.sql` to Neon after taking a database backup.

It creates:
- `marborobets_users`: profile metadata keyed by Supabase UUID.
- `marborobets_user_workspace`: one private workspace per account.
- `marborobets_entitlements`: server-controlled FREE/PRO entitlement.

The migration intentionally leaves `marborobets_workspace` and its legacy `primary` row untouched. That data is shared and must not be silently copied to the first registrant.

## Required server integration

1. Add a server-only Supabase token verifier. Accept bearer tokens only from the Authorization header; validate them with the Supabase Auth user endpoint or the supported JWT verification mechanism. Reject missing, expired, malformed and unverified users.
2. Add a request context containing only the verified `sub`, email and verified email status. Never derive identity from request JSON, query parameters, local storage or a client-supplied role.
3. Add a Neon repository whose SQL always scopes reads and writes by the verified `supabase_user_id`.
4. Migrate each private endpoint (state, bankroll, alerts, saved selections and user preferences) to that repository. Do not expose the legacy shared workspace through new account routes.
5. Keep shared public sports feeds and model outputs separate from private user data.
6. Make admin authorization a separate server-side allowlist/claim policy; do not infer admin from email supplied by the browser.
7. Add integration tests proving user A cannot read, overwrite or delete user B's workspace, including forged user IDs in request bodies.
8. Add browser sign-up, sign-in, email verification, password reset and sign-out using the Supabase publishable/anon key only. Keep the existing app shell and migrate the old access gate only after the backend routes are protected.
9. Add account deletion/export workflows and retention policy before public launch.

## Environment variables

Server:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY` (publishable/anon key; safe for server-side verification)
- `SUPABASE_JWT_ISSUER` (optional explicit issuer if using local JWT verification)
- `SUPABASE_JWKS_URL` (only if implementing JWKS verification)

Browser build:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Existing `DATABASE_URL` remains server-only. Never add real values to Git.

## Supabase project configuration

- Enable email/password sign-in.
- Require email confirmation before granting account access.
- Configure production and preview redirect URLs explicitly.
- Configure password recovery redirect URL.
- Set appropriate SMTP/email delivery and rate limits.
- Do not enable public sign-up until the production redirect and email flows are tested.

## Release gates

- No migration of the shared `primary` workspace without explicit owner-approved mapping.
- No rollout until all private API handlers are user-scoped and isolation tests pass.
- No payments or PRO upgrades until payment provider approval and commercial data licensing are confirmed.
- Existing legacy shared-password login must be disabled only after the new account flow is verified end-to-end.
