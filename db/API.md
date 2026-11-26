# VittiMoney sync API contract (v1)

The static site never embeds secrets. A small API deployed beside Postgres is the
only component that holds a database connection. The browser sends a short-lived
OIDC access token (Supabase Auth or equivalent) and only opaque ciphertext.

## Base URL

Configured per build as `window.VM_REMOTE_API` (e.g. `https://api.vittimoney.com`).
When unset, `RemoteProvider` is inert and `LocalProvider` remains authoritative.
The production CSP must include the origin in `connect-src` before enabling it.

## Authentication

```
Authorization: Bearer <access_token>
```

The API verifies the token, derives `owner_uid`, and rejects any request whose
`profile_id` is not owned by that subject. No service-role key is ever sent to
the browser.

## Endpoints

### `GET /v1/health`
`200 { "ok": true, "version": 1 }`

### `GET /v1/sync?since=<ISO-8601>&sinceId=<uuid>&limit=500&profileId=<uuid>`
Returns changes after the keyset cursor `(since, sinceId)` for the authenticated
user's own profile. Both parameters are optional on the first request; omitting
them starts at the beginning of the timeline. The API verifies profile ownership
and never returns another user's records.

The cursor is a two-field value because rows can share an `updatedAt`: the API
orders by `updated_at, id` and selects rows where
`updated_at > since OR (updated_at = since AND id > sinceId)`. Clients must send
**both** returned fields on the next page or rows on the boundary timestamp will
be skipped.

```json
{
  "cursor": { "updatedAt": "ISO-8601", "id": "uuid" },
  "changes": [
    { "store": "accounts", "id": "uuid", "profileId": "uuid",
      "iv": "base64", "ct": "base64", "keyVersion": 1,
      "updatedAt": "ISO-8601", "deleted": false }
  ],
  "hasMore": false
}
```

### `PUT /v1/records/:store`
Body is one encrypted record (same fields as above, without `deleted`).
Returns `200` with the stored record, including canonical `updatedAt`.

### `GET /v1/profile`
Returns the authenticated user's encrypted profile record. `404` when none exists.

### `DELETE /v1/records/:store/:id?profileId=<uuid>`
Soft-delete with tombstone; returns `204`. `profileId` is verified against the
bearer token before the write. Clients keep the tombstone until the sync cursor
has advanced past it.

### `POST /v1/profiles`
Creates the profile row and its owner mapping. The profile payload itself is
encrypted; only `id`, `ownerUid`, key version, and timestamps are queryable.
A second profile for the same owner returns `409 { "error": { "code": "conflict",
... } }` from the `profiles_owner_uid_uidx` unique index.

There is no server-side verification endpoint. Verification is a client-side
check against the encrypted verifier stored inside the profile payload: the API
never receives a passphrase or a passphrase-derived verifier, so a
`verify_token_hash` column could never be written and has been removed from the
schema rather than left as a dead, always-failing endpoint.

## CORS

`https://vittimoney.com` is the only default allowed origin. `http://localhost:3000`
and `http://127.0.0.1:3000` are added only when `NODE_ENV !== 'production'`.
Setting `ALLOWED_ORIGINS` replaces the default list entirely (comma-separated,
exact-origin matches). No wildcard origins and no credentialed requests.

## Database privileges

The static site has no database credentials. `vittimoney_api` is a `NOLOGIN`
role with per-table grants limited to the profiles and record tables above. No
`authenticated` or other client role receives blanket CRUD grants, and analytics
rollups (draft `db/analytics.sql`) are never granted to an API or client role.
Operators exposing tables through Supabase PostgREST must enable RLS and grant
privileges explicitly per table.

## Conflict rules

1. Last-write-wins on `(updated_at, id)`.
2. The API never decrypts; it cannot merge plaintext. On conflict it returns the
   stored version so the client can decrypt and reconcile in memory.
3. Any write with a non-base64 `iv`/`ct`, an unknown store, or a mismatched
   `profileId` is rejected with `400` and zero writes.

## Errors

```json
{ "error": { "code": "unauthorized|forbidden|invalid_record|conflict|rate_limited",
             "message": "human readable, never contains ciphertext" } }
```

## Non-goals for v1

- No plaintext search, no server-side calculations, no email/SMS, no analytics.
- No remote key escrow unless a separately consented feature is designed.
