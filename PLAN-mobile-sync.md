# VittiMoney — Mobile & Sync Decision

> Decision date: 2026-11-26. Owner constraints: user financial data stays on the
> user's device in encrypted IndexedDB; Neon is for anonymous analytics later,
> never financial records; Google signup is deferred.

## 1. The core reality

IndexedDB is scoped to **origin + browser profile + device**. There is no shared
"cloud IndexedDB". The same static app can run in a laptop browser, a phone
browser (PWA) and a future native WebView, but each context has its own store.

Therefore "sync" always means one of:

1. moving an encrypted snapshot between stores,
2. exchanging encrypted records peer-to-peer, or
3. uploading encrypted records to a cloud relay.

Only option 3 gives automatic multi-device sync, and it creates a cloud copy —
which conflicts with the current device-only decision. So it stays parked.

## 2. Current state and the immediate bridge

`DataProvider.exportAll()` originally produced **plaintext JSON**. The P0 trust
work replaces that with a passphrase-encrypted backup:

- `VMCrypto` derives a key from the passphrase with versioned PBKDF2-HMAC-SHA256: 600k for new profiles, 100k legacy profiles/backups.
- The backup contains `{ format, version, kdf, salt, verify, recoveryVerify, recoveryKeyWrap, iv, ct }`; envelope metadata is authenticated as AES-GCM additional data.
- The recovery phrase can also unlock the backup through a wrapped copy of the
  data key, so the passphrase and the recovery phrase are both valid secrets.
- `importEncryptedBackup(json, secret)` verifies before writing; a wrong secret
  writes nothing. Imported records are re-encrypted under destination-profile
  ownership and ID-remapped, so another profile is never destroyed.

This is **snapshot/restore**, not live sync. It is honest, zero-cloud and safe
to put in Drive/iCloud or hand to a phone. The plaintext export/import remains
for backward compatibility but is clearly labelled in the UI.

## 3. Recommended rollout

### Phase 1 — PWA only (now)
- The existing installable PWA runs the same encrypted store on the phone.
- Each device is independent. No sync problem to solve.
- No SMS parsing, no OS keystore, no biometrics yet.
- Encrypted backup file is the portability bridge.

### Phase 2 — Native shell later (separate project)
- Capacitor wraps the same static pages; no rewrite of the finance logic.
- The OS keystore wraps the local data key; biometric unlock unwraps it.
- WebView IndexedDB stays separate from browser IndexedDB. Do not attempt to share it.
- Add encrypted file import/export and, only if needed, same-Wi-Fi LAN exchange.

### Phase 3 — Optional peer-to-peer exchange (only with explicit approval)
- Phone and laptop exchange ciphertext over HTTPS on the same LAN.
- Conflict resolution: `updated_at` + record `id`, newest wins; tombstones for deletes.
- Transport sees only ciphertext; the key never crosses the network.

### Parked — Cloud relay of encrypted blobs
- The `RemoteProvider` foundation exists but is intentionally disabled.
- Must not be enabled unless the owner reverses the "no cloud financial data"
  decision. Neon remains analytics-only and must never receive financial records.

## 4. What not to do

- Do not build a "cloud IndexedDB" or replicate plaintext records anywhere.
- Do not use Google sign-in as the data key; identity is not decryption.
- Do not send recovery phrases, passphrases or decrypted records to any service.
- Do not let premium entitlement become a PII account; prefer opaque signed
  licence tokens or store/IAP receipts.

## 5. Acceptance criteria for any future sync feature

1. A network trace contains only ciphertext, no plaintext record fields.
2. A wrong secret or tampered backup writes zero records.
3. Importing into a second profile never deletes or overwrites the first.
4. Conflict resolution keeps the newer `updated_at` and preserves tombstones.
5. The feature is opt-in, clearly explained, and does not require email or Google.
6. E2E tests cover restore, wrong secret and cross-profile isolation.

See also: `PLAN-product-strategy.md`, `PLAN-mobile-google-postgres.md`,
`TODO.md`, `assets/js/data-provider.js`, `assets/js/crypto.js`.
