// remote-provider.js — opt-in encrypted sync adapter for LocalProvider.
// Inert by default: no fetch happens until a RemoteProvider is constructed and
// sync() is called explicitly. LocalProvider stays authoritative — this adapter
// only moves opaque ciphertext, never plaintext and never analytics records.

'use strict';

// Exactly the client stores mirrored in Postgres (db/schema.sql). Analytics
// stores (analyticsConsent/analyticsEvents) are deliberately absent, and so is
// categoryRules: categorisation rules stay encrypted and local-only, so neither
// push nor pull ever touches that store.
const REMOTE_STORES = Object.freeze([
  'accounts', 'transactions', 'loans', 'goals', 'settings',
  'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
  'snapshots'
]);
const REMOTE_STORE_SET = new Set(REMOTE_STORES);

// Public delete* methods enqueue a server tombstone after the local delete
// succeeds. Import batches live in `documents`; deleting a profile is an auth
// operation, not a record delete, so it is simply delegated. Categorisation
// rules are local-only, so deleteCategoryRule is a plain delegate too and never
// enqueues a tombstone.
const DELETE_STORES = Object.freeze({
  deleteAccount: 'accounts',
  deleteTransaction: 'transactions',
  deleteLoan: 'loans',
  deleteGoal: 'goals',
  deleteRun: 'calculatorRuns',
  deleteSip: 'sips',
  deleteBudget: 'budgets',
  deleteHolding: 'holdings',
  deleteDocument: 'documents',
  deleteImportBatch: 'documents',
  deleteSnapshot: 'snapshots'
});

// IndexedDB holds iv/ct as numeric byte arrays (see crypto.js); the REST API
// requires base64. Conversion is pure byte wiring — nothing is decrypted here.
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = (function () {
  const map = Object.create(null);
  for (let i = 0; i < B64_ALPHABET.length; i++) map[B64_ALPHABET.charAt(i)] = i;
  return map;
})();

function isBase64(value) {
  return typeof value === 'string' && value.length > 0 && value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET.charAt(b1 >> 2);
    out += B64_ALPHABET.charAt(((b1 & 3) << 4) | (b2 >> 4));
    out += i + 1 < bytes.length ? B64_ALPHABET.charAt(((b2 & 15) << 2) | (b3 >> 6)) : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET.charAt(b3 & 63) : '=';
  }
  return out;
}

function base64ToBytes(value, field) {
  if (!isBase64(value)) {
    throw new Error('RemoteProvider: ' + field + ' is not valid base64.');
  }
  const body = value.replace(/=+$/, '');
  if (body.length % 4 === 1) throw new Error('RemoteProvider: ' + field + ' is not valid base64.');
  const out = [];
  for (let i = 0; i < body.length; i += 4) {
    const c1 = B64_INDEX[body.charAt(i)];
    const c2 = i + 1 < body.length ? B64_INDEX[body.charAt(i + 1)] : 0;
    const c3 = i + 2 < body.length ? B64_INDEX[body.charAt(i + 2)] : 0;
    const c4 = i + 3 < body.length ? B64_INDEX[body.charAt(i + 3)] : 0;
    out.push((c1 << 2) | (c2 >> 4));
    if (i + 2 < body.length) out.push(((c2 & 15) << 4) | (c3 >> 2));
    if (i + 3 < body.length) out.push(((c3 & 3) << 6) | c4);
  }
  return out;
}

function toByteArray(value, field) {
  let bytes;
  if (Array.isArray(value)) {
    bytes = value.slice();
  } else if (ArrayBuffer.isView(value)) {
    // Uint8Array and friends (Array.prototype.slice keeps numeric elements).
    // DataView has no length property, so read it through its underlying buffer.
    bytes = Object.prototype.toString.call(value) === '[object DataView]'
      ? Array.prototype.slice.call(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
      : Array.prototype.slice.call(value);
  } else if (value instanceof ArrayBuffer ||
             (typeof SharedArrayBuffer !== 'undefined' && value instanceof SharedArrayBuffer)) {
    bytes = Array.prototype.slice.call(new Uint8Array(value));
  } else {
    throw new Error('RemoteProvider: ' + field + ' must be base64 or a byte array.');
  }
  for (let i = 0; i < bytes.length; i++) {
    const byte = Number(bytes[i]);
    if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
      throw new Error('RemoteProvider: ' + field + ' contains an invalid byte.');
    }
    bytes[i] = byte;
  }
  return bytes;
}

// Push: already-base64 values pass through unchanged; local byte arrays encode.
function toWireField(value, field) {
  return isBase64(value) ? value : bytesToBase64(toByteArray(value, field));
}

// Pull: base64 decodes to the numeric arrays LocalProvider._decrypt expects.
function fromWireField(value, field) {
  return isBase64(value) ? base64ToBytes(value, field) : toByteArray(value, field);
}

function keyVersionOf(value) {
  const version = value == null ? 1 : Number(value);
  if (!Number.isInteger(version) || version < 1 || version > 255) {
    throw new Error('RemoteProvider: keyVersion must be between 1 and 255.');
  }
  return version;
}

function sameBytes(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
    a.every((v, i) => v === b[i]);
}

function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' +
      hex.slice(16, 20) + '-' + hex.slice(20);
  }
  throw new Error('RemoteProvider: Web Crypto API is unavailable; cannot generate a secure ID.');
}

// Sync cursors are the keyset pair (updatedAt, id). A timestamp alone would
// skip rows that share the boundary timestamp.
const CURSOR_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseCursor(value) {
  if (!value || typeof value !== 'object' ||
      typeof value.updatedAt !== 'string' || Number.isNaN(Date.parse(value.updatedAt)) ||
      typeof value.id !== 'string' || !CURSOR_ID_RE.test(value.id)) {
    throw new Error('RemoteProvider: invalid sync cursor.');
  }
  return { updatedAt: value.updatedAt, id: value.id };
}

function cursorGreater(a, b) {
  if (!b) return true;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
  return a.id > b.id;
}

class RemoteProvider {
  constructor(options) {
    const opts = options || {};
    this.local = opts.local || null;
    this.baseUrl = opts.baseUrl || '';
    this.tokenProvider = opts.tokenProvider || null;
    this.fetchImpl = opts.fetchImpl || (typeof fetch === 'undefined' ? null : fetch);
    this._tombstones = [];
    this._cursor = null;
    this._syncPromise = null;
    this._status = {
      syncing: false,
      lastSyncAt: null,
      lastError: null,
      pushed: 0,
      pulled: 0
    };
  }

  status() {
    return Object.assign({}, this._status, {
      enabled: !!this.baseUrl && !!this.tokenProvider && !!this.local,
      cursor: this._cursor,
      pendingDeletes: this._tombstones.length
    });
  }

  // One sync at a time; a second caller gets the in-flight promise.
  sync() {
    if (this._syncPromise) return this._syncPromise;
    const self = this;
    this._status.syncing = true;
    this._status.lastError = null;
    this._syncPromise = this._doSync().then(
      function (result) {
        self._status.syncing = false;
        self._status.lastSyncAt = new Date().toISOString();
        self._status.pushed = result.pushed;
        self._status.pulled = result.pulled;
        self._syncPromise = null;
        return result;
      },
      function (error) {
        self._status.syncing = false;
        // Record a message only — never ciphertext or tokens.
        self._status.lastError = error && error.message ? error.message : String(error);
        self._syncPromise = null;
        throw error;
      }
    );
    return this._syncPromise;
  }

  async _doSync() {
    if (!this.local || typeof this.local.isLoggedIn !== 'function') {
      throw new Error('RemoteProvider: a local provider is required.');
    }
    if (!this.baseUrl) throw new Error('RemoteProvider: baseUrl is not configured; sync is disabled.');
    if (!this.tokenProvider) throw new Error('RemoteProvider: tokenProvider is not configured; sync is disabled.');
    if (!this.fetchImpl) throw new Error('RemoteProvider: no fetch implementation is available.');
    if (!(await this.local.isLoggedIn())) {
      throw new Error('RemoteProvider: local profile is locked; nothing was synced.');
    }
    const profileId = await this._profileId();
    if (!profileId) throw new Error('RemoteProvider: no current profile; nothing was synced.');
    const token = await this._token();
    // Read one timestamp for this run so rows without metadata still get a
    // stable value for this sync rather than one per PUT.
    const pushed = await this._push(profileId, token, new Date().toISOString());
    await this._flushDeletes(token, profileId);
    const pull = await this._pull(profileId, token);
    return { pushed: pushed, pulled: pull.applied, cursor: pull.cursor };
  }

  async _profileId() {
    if (this.local.auth && this.local.auth.currentProfileId) return this.local.auth.currentProfileId;
    if (typeof this.local.getSession === 'function') {
      const session = await this.local.getSession();
      return (session && (session.id || session.profileId)) || null;
    }
    return null;
  }

  async _token() {
    let token;
    try {
      token = typeof this.tokenProvider === 'function'
        ? this.tokenProvider()
        : this.tokenProvider.getToken();
      token = await token;
    } catch (error) {
      throw new Error('RemoteProvider: could not obtain an access token; nothing was synced.');
    }
    if (typeof token !== 'string' || !token) {
      throw new Error('RemoteProvider: no access token; nothing was synced.');
    }
    return token;
  }

  _url(path) {
    return String(this.baseUrl).replace(/\/+$/, '') + path;
  }

  async _request(method, path, token, body) {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
    const options = { method: method, headers: headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    let response;
    try {
      response = await this.fetchImpl(this._url(path), options);
    } catch (error) {
      const failure = new Error('RemoteProvider: network request failed (' + method + ' ' + path + ').');
      failure.cause = error;
      throw failure;
    }
    if (!response || !response.ok) {
      const status = response ? response.status : 0;
      const failure = new Error('RemoteProvider: ' + method + ' ' + path + ' failed (HTTP ' + status + ').');
      failure.status = status;
      throw failure;
    }
    return response;
  }

  async _localRows(store, profileId) {
    const storeImpl = this.local.store;
    if (!storeImpl || typeof storeImpl.getAll !== 'function') {
      throw new Error('RemoteProvider: local store is unavailable.');
    }
    // `settings` is keyed by profileId and has no profileId index.
    const rows = store === 'settings'
      ? await storeImpl.getAll('settings')
      : await storeImpl.getAll(store, 'profileId', profileId);
    return (rows || []).filter((row) => row && row.profileId === profileId);
  }

  async _push(profileId, token, now) {
    let count = 0;
    for (const store of REMOTE_STORES) {
      for (const row of await this._localRows(store, profileId)) {
        let id = row.id;
        if (!id && store === 'settings') {
          // settings uses profileId as its keyPath, so it may carry no id.
          // Assign and persist one before sending the UUID-only wire shape.
          id = newId();
          row.id = id;
          await this.local.store.put('settings', row);
        }
        if (!id) continue;
        // Only opaque fields leave the browser. updatedAt is metadata from the
        // stored row when present, otherwise this run's timestamp.
        const body = {
          id: id,
          profileId: profileId,
          iv: toWireField(row.iv, 'iv'),
          ct: toWireField(row.ct, 'ct'),
          keyVersion: keyVersionOf(row.keyVersion),
          updatedAt: row.updatedAt || row.createdAt || now
        };
        await this._request('PUT', '/v1/records/' + encodeURIComponent(store), token, body);
        count++;
      }
    }
    return count;
  }

  _enqueue(store, id) {
    if (!store || !id || !REMOTE_STORE_SET.has(store)) return;
    if (this._tombstones.some((t) => t.store === store && t.id === id)) return;
    this._tombstones.push({ store: store, id: id });
  }

  async _flushDeletes(token, profileId) {
    // Leave the queue intact on failure so a later sync can retry the tombstone.
    for (const tombstone of this._tombstones.slice()) {
      const path = '/v1/records/' + encodeURIComponent(tombstone.store) + '/' +
        encodeURIComponent(String(tombstone.id)) + '?profileId=' +
        encodeURIComponent(profileId);
      await this._request('DELETE', path, token);
      this._tombstones = this._tombstones.filter((t) => t !== tombstone);
    }
  }

  async _planChange(change, profileId) {
    if (!change || !REMOTE_STORE_SET.has(change.store)) return null;
    if (change.profileId !== profileId) return null;
    const id = change.id;
    if (typeof id !== 'string' || !id) return null;
    const store = change.store;
    // settings is addressed by profileId in IndexedDB, every other store by id.
    const key = store === 'settings' ? profileId : id;
    const localRow = await this.local.store.get(store, key);
    if (store === 'settings' && localRow && localRow.id && localRow.id !== id) return null;

    // Last-write-wins, but only where local metadata exists: never silently
    // clobber a newer local row just because the server answered first.
    const remoteTime = String(change.updatedAt || '');
    const localTime = String((localRow && (localRow.updatedAt || localRow.createdAt)) || '');
    if (localTime && remoteTime && localTime > remoteTime) return null;

    if (change.deleted) {
      return localRow ? { remove: true, store: store, key: key } : null;
    }
    const row = {
      id: id,
      profileId: profileId,
      iv: fromWireField(change.iv, 'iv'),
      ct: fromWireField(change.ct, 'ct')
    };
    if (remoteTime) row.updatedAt = remoteTime;
    if (change.keyVersion != null) row.keyVersion = keyVersionOf(change.keyVersion);
    if (localRow && localRow.createdAt) row.createdAt = localRow.createdAt;
    // Our own push echoed back by the server needs no local write.
    if (localRow && sameBytes(localRow.iv, row.iv) && sameBytes(localRow.ct, row.ct)) return null;
    return { remove: false, store: store, key: key, row: row };
  }

  async _pull(profileId, token) {
    let since = this._cursor;
    let cursor = since;
    const writes = [];
    for (let page = 0; ; page++) {
      if (page >= 1000) throw new Error('RemoteProvider: too many sync pages; aborting.');
      const parts = [];
      if (since) {
        parts.push('since=' + encodeURIComponent(since.updatedAt));
        parts.push('sinceId=' + encodeURIComponent(since.id));
      }
      parts.push('limit=500', 'profileId=' + encodeURIComponent(profileId));
      const path = '/v1/sync?' + parts.join('&');
      const response = await this._request('GET', path, token);
      const data = await response.json();
      if (!data || !Array.isArray(data.changes)) {
        throw new Error('RemoteProvider: invalid sync response.');
      }
      const next = parseCursor(data.cursor);
      for (const change of data.changes) {
        const planned = await this._planChange(change, profileId);
        if (planned) writes.push(planned);
      }
      if (!data.hasMore) {
        cursor = next;
        break;
      }
      // The keyset must move forward on the (updatedAt, id) tuple, not just
      // on the timestamp, or a page sharing one timestamp loops forever.
      if (!cursorGreater(next, since)) {
        throw new Error('RemoteProvider: sync cursor did not advance.');
      }
      since = next;
      cursor = next;
    }
    // Stage every page first: a later fetch/auth failure must not mutate local
    // data that was already authoritative before sync() started.
    for (const write of writes) {
      if (write.remove) await this.local.store.delete(write.store, write.key);
      else await this.local.store.put(write.store, write.row);
    }
    this._cursor = cursor;
    return { applied: writes.length, cursor: cursor };
  }
}

// Every remaining DataProvider method is a transparent delegate. Names mirror
// assets/js/data-provider.js exactly; delete* methods in DELETE_STORES below
// override these. Auth and backup helpers (finishProfileCreation,
// unlockWithRecovery, export/importEncryptedBackup), custom report views and
// categorisation rules and the decrypt-only backup reader stay local-only:
// they delegate without any fetch, push, pull or tombstone side effects.
const DELEGATED = [
  'getSession', 'listProfiles', 'createProfile', 'finishProfileCreation',
  'unlock', 'unlockWithRecovery', 'lock', 'isLoggedIn', 'deleteProfile',
  'listAccounts', 'saveAccount',
  'listTransactions', 'saveTransaction',
  'listLoans', 'saveLoan',
  'listGoals', 'saveGoal',
  'listRuns', 'getRun', 'saveRun',
  'listSips', 'saveSip',
  'getBudget', 'saveBudget',
  'listHoldings', 'saveHolding',
  'listDocuments', 'saveDocument', 'approveDocument',
  'listImportBatches', 'saveImportBatch', 'commitImportBatch', 'rollbackImportBatch',
  'listSnapshots', 'listBaselineSnapshots', 'listNetWorthHistory', 'getLatestSnapshot',
  'saveSnapshot', 'saveNetWorthSnapshot',
  'listCategoryRules', 'saveCategoryRule', 'deleteCategoryRule',
  'listReports', 'saveReport', 'deleteReport',
  'exportAll', 'importAll', 'exportEncryptedBackup', 'importEncryptedBackup',
  'decodeEncryptedBackup'
];

DELEGATED.forEach(function (name) {
  RemoteProvider.prototype[name] = function () {
    if (!this.local || typeof this.local[name] !== 'function') {
      throw new Error('RemoteProvider: local provider does not implement ' + name + '.');
    }
    return this.local[name].apply(this.local, arguments);
  };
});

Object.keys(DELETE_STORES).forEach(function (method) {
  const store = DELETE_STORES[method];
  RemoteProvider.prototype[method] = async function (id) {
    if (!this.local || typeof this.local[method] !== 'function') {
      throw new Error('RemoteProvider: local provider does not implement ' + method + '.');
    }
    const result = await this.local[method].call(this.local, id);
    // Note: deleteAccount's transaction cascade is decrypted inside the local
    // provider, so those extra rows cannot be enqueued without decrypting here.
    this._enqueue(store, id);
    return result;
  };
});

// Facade-internal helpers are present for interface completeness; swapping
// providers is DataProvider's job, never an instance's.
RemoteProvider.prototype._check = function () { return !!this.local; };
RemoteProvider.prototype.setProvider = function () { return this; };

if (typeof window !== 'undefined') window.RemoteProvider = RemoteProvider;
if (typeof module !== 'undefined' && module.exports) module.exports = RemoteProvider;
