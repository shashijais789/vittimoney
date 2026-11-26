# Postgres integration

This folder contains the **foundation** for optional encrypted cloud sync. It is
not enabled on any page yet; local IndexedDB remains the only production store
until a Supabase/Neon project and the privacy decision are in place.

Files:

- `schema.sql` — Postgres 15+ schema, keyset indexes and least-privilege grants for a dedicated `vittimoney_api` role. No blanket client-role grants and no analytics grants.
- `API.md` — browser ↔ API contract (opaque ciphertext only).
- `../server/api.js` — dependency-light reference API (`pg` is the only runtime dependency).
- `../assets/js/remote-provider.js` — inert browser adapter for `DataProvider`.

## Running the reference API locally

```bash
createdb vittimoney
psql "$DATABASE_URL" -f db/schema.sql
npm --prefix server install
DATABASE_URL=postgres://localhost/vittimoney \
AUTH_USERINFO_URL=https://<project>.supabase.co/auth/v1/user \
PORT=8787 \
node server/api.js
```

`AUTH_USERINFO_URL` is mandatory outside development: the API forwards the
browser's bearer token to the auth service and trusts only the returned user id.
No service-role key is ever exposed to the browser.

## Enabling in the browser (only after review)

1. Add the API origin to every page's CSP `connect-src`.
2. Set `window.VM_REMOTE_API` before `data-provider.js` loads (a small local config file is preferred over inline scripts).
3. Call `DataProvider.setProvider(new RemoteProvider({ local: LocalProvider, baseUrl, tokenProvider }))` from an explicit "Enable sync" action; never auto-enable. The adapter requires the locked/unlocked local provider as a fallback and reads the current profile id from it before any request.
4. Keep `LocalProvider` as the fallback; failed sync must never block local use.

## Neon vs Supabase

The schema is plain Postgres and works on both. Supabase additionally provides
Google Auth, RLS with `auth.uid()`, and a hosted REST endpoint; Neon needs the
reference API plus a separate auth provider. See `PLAN-mobile-google-postgres.md`
for the decision matrix and rollout phases.
