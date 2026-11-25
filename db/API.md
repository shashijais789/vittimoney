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

### `GET /v1/sync?since=<cursor>&limit=500&profileId=<uuid>`
Returns changes since an opaque cursor for the authenticated user's own profile.
The API verifies profile ownership and never returns another user's records.

```json
{
  "cursor": "opaque-string",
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
encrypted; only `id`, `ownerUid`, verification metadata, and timestamps are
queryable.

### `POST /v1/profiles/:id/verify`
Checks the server-side verification token during Google sign-in. The token is
derived from the passphrase-derived key, not the passphrase itself.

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
