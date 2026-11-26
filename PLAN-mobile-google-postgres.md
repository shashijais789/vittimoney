# PLAN — Mobile app, Google signup, and Postgres sync

> Status: **implementation plan + integration foundation**. Phase A (encrypted
> Postgres contract, reference API, inert browser adapter and tests) is in this
> repo. Live remote sync and Google OAuth are deliberately feature-flagged: they
> need a project URL, keys, redirect allow-list, and a privacy-positioning
> decision from the owner before anything is enabled in production. Local-first
> behaviour must not change until then.

## 0 — Non-negotiable constraints (from `AGENTS.md` and current code)

1. **Zero-build static site on GitHub Pages.** No framework, no bundler, no secrets in the repo.
2. **Local-first and encrypted at rest.** Today: versioned PBKDF2-HMAC-SHA256 (600k for new profiles, 100k legacy) → AES-GCM 256; records are `{ id, profileId, iv, ct }`; only `id` and `profileId` are queryable.
3. **Strict CSP**, no inline scripts. Remote endpoints require an explicit `connect-src` addition; until then all providers must be same-origin or inert.
4. **No external tracking/analytics.** Sync telemetry, if any, is metadata-only and consented, device-first.
5. **INR default**, relative links, brand "VittiMoney", accessibility 100.
6. `DataProvider` is the only UI-facing data API. Swapping providers must be `setProvider(new RemoteProvider(...))`.

## 1 — Threat model and the key rule

Google signup answers **"who is the user?"**. It does **not** answer **"who can decrypt the data?"**.

- Google/Supabase Auth only authenticates an identity and issues a short-lived access token.
- The AES-GCM data key is derived in the browser from a user-held secret (passphrase/recovery phrase). It is never sent to Google, Postgres, or this repo.
- Therefore: a Google login without the passphrase can see only encrypted blobs and cannot read money data. This is a feature, not a bug; the UI must explain it clearly.
- Session keys stay in `sessionStorage` and are cleared per tab/browser session.
- Server-side: store only `id`, `profile_id`, `iv`, `ct`, timestamps, and a key-version. No plaintext amounts, names, notes, categories, or file names.

## 2 — Phase A: Postgres foundation (can be built now, no credentials)

Deliverables in this repo:

- `db/schema.sql` — tables mirroring every encrypted store. Privileges are least-privilege for a dedicated `vittimoney_api` role; there is deliberately no blanket `authenticated` grant, and analytics tables are not exposed to client roles. Supabase RLS is out of scope for this portable schema.
- `server/api.js` and `server/validation.js` — a small reference REST API (`GET /v1/profile`, `GET /v1/sync`, `PUT /v1/records/:store`, `DELETE /v1/records/:store/:id`, `POST /v1/profiles`) using `pg` with `DATABASE_URL` from the environment. Deploy beside Postgres, never on GitHub Pages. The old `/v1/profiles/:id/verify` endpoint was removed because no server-side verification flow exists; verification stays local at profile unlock.
- `db/API.md` — the browser ↔ API contract: bearer token, owner/profile scoping, opaque ciphertext only, conflict rules and error shapes.
- `assets/js/remote-provider.js` — browser adapter implementing the `DataProvider` surface over the REST contract. Inert until explicitly constructed with `baseUrl`, `tokenProvider` and `local`; no production page loads it.
- `server/validation.test.js` and `tests/remote-provider.test.js` — contract tests using a pure validator and an in-memory fake API; no live DB or network is required.

### Table shape (all stores)

```
id          uuid primary key
profile_id  uuid not null
owner_uid   uuid not null  -- auth.users.id (Supabase) or API subject
iv          text not null  -- base64
ct          text not null  -- base64 ciphertext, includes AEAD tag
key_version smallint not null default 1
created_at  timestamptz not null default now()
updated_at  timestamptz not null default now()
```

Every store gets the same shape; a single `records` table partitioned by `store` is also acceptable, but separate tables make privileges and retention simpler. Index: `(owner_uid, profile_id, updated_at, id)` for keyset pagination and unique `(profile_id, id)`.

### Sync protocol

1. Client sends `since` (last successful sync cursor) and a batch of local mutations.
2. Server applies `put`/`delete` only when `owner_uid` matches the JWT subject; conflicts are resolved by `updated_at` then `id` tie-break, and the losing side is returned for the client to reconcile in memory (never overwrite blindly).
3. Server returns a `cursor` and the remote changes since `since`.
4. Client decrypts after receiving; duplicate IDs are merged by `updated_at`.
5. Failure is non-destructive: local data remains authoritative until a clean sync.

### Provider choice

- **Supabase** if we want Google Auth + RLS + REST/Edge Functions in one product. Fastest path; vendor lock-in is limited because the schema is plain Postgres.
- **Neon** if we want "Postgres only" and will run our own thin API on Fly.io/Cloudflare Workers. More control, more ops work.
- Recommendation: **Supabase Auth + Postgres now**, with the schema/API kept Postgres-portable so a later Neon migration is a config change, not a rewrite.

## 3 — Phase B: Google signup (requires credentials + privacy decision)

1. Create Supabase project; enable Google provider; add `https://vittimoney.com/login/index.html` and `http://localhost:3000/login/index.html` to the redirect allow-list.
2. Use OAuth 2.1 / PKCE with a redirect back to `login/index.html?code=…`; exchange code via the official SDK loaded from `esm.sh`/bundled copy only after CSP is updated. No inline scripts.
3. Extend `auth.js` with `signInWithGoogle()`:
   - verify ID token on the server (or via Supabase SDK), map to `auth_identities`,
   - then prompt for the **existing passphrase** if a profile exists, or generate a recovery phrase for a new profile,
   - derive the data key locally and keep it in `sessionStorage` as today.
4. Login UI: secondary button "Continue with Google" below the passphrase form. Copy must state: "Google signs you in; your passphrase still unlocks the encrypted data."
5. Recovery: 24-word recovery phrase + optional Google-authenticated key escrow **only if** the user explicitly opts in; otherwise Google is sign-in only and losing the passphrase means losing access (existing behaviour).
6. CSP: add `connect-src 'self' https://<project>.supabase.co https://<project>.auth.supabase.co`; add `script-src` only for the pinned SDK origin if a hosted SDK is used. Prefer a vendored local SDK file to keep `script-src 'self'`.
7. Legal: update privacy/terms to describe what Google receives (email, name, picture) and what remains device-only; no analytics.

## 4 — Phase C: Mobile app (separate project, shared contracts)

The web app stays zero-build; the native app is a separate Capacitor (or React Native) project consuming the same REST contract.

1. **Shell**: Capacitor WebView wrapping the existing static pages initially; native plugin bridge for keystore, biometrics, share sheet, and push (only if consented).
2. **Key storage**: Android Keystore / iOS Keychain store the wrapped data key; biometric unlock unwraps it. Never store raw passphrase.
3. **SMS parsing**: Android SMS Retriever/User Consent API and iOS share-sheet extension →parse into the same transaction record shape → encrypt locally → queue for sync.
4. **Offline-first**: IndexedDB on web, SQLite on mobile; same record schema; the sync protocol above reconciles.
5. **Deep links**: `vittimoney://add?type=ppf`, `vittimoney://tools/fire-number?run=<id>` map to the signed-in pages so web and mobile share navigation semantics.
6. **Store release gate**: same axe accessibility checks, INR default, no tracking SDKs, privacy labels match the web privacy page.

## 5 — Rollout and acceptance criteria

| Phase | Done when |
|---|---|
| A | `schema.sql` applies cleanly to a blank Postgres 15+; provider contract tests pass; no production page loads the remote provider by default. |
| B | Google login works in staging with PKCE; wrong/missing passphrase never decrypts data; CSP, privacy and terms updated; accessibility stays 100. |
| C | Mobile shell unlocks with biometrics, parses a sample SMS into an encrypted transaction, syncs both ways, and renders the same dashboard totals. |

## 6 — Explicitly blocked until the owner decides

- Supabase/Neon project URL and anon key (anon key is public by design, but must be configured deliberately).
- Whether cloud sync fits the "nothing leaves the browser" positioning — this is a product decision, not a technical one.
- Google OAuth consent screen and redirect domains.
- Signing identities for mobile store releases.

Until those are supplied, Phase A is implemented as an **inert, testable foundation** and no page switches to it.
