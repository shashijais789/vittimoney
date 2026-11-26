// store.js — IndexedDB wrapper for VittiMoney
// All records are stored encrypted (see crypto.js). This module only handles
// the IndexedDB mechanics; encryption/decryption happens in data-provider.js.

const DB_NAME = 'vittimoney';
const DB_VERSION = 3;
const STORES = [
  'profiles', 'accounts', 'transactions', 'loans', 'goals', 'settings',
  'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
  'snapshots', 'categoryRules', 'reports',
  'analyticsConsent', 'analyticsEvents'
];

const Store = {
  db: null,

  async open() {
    if (this.db) return this.db;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) {
            const keyPath = name === 'settings' ? 'profileId' : 'id';
            const store = db.createObjectStore(name, { keyPath });
            const isAnalytics = name === 'analyticsConsent' || name === 'analyticsEvents';
            if (name !== 'profiles' && name !== 'settings' && !isAnalytics) {
              store.createIndex('profileId', 'profileId', { unique: false });
            }
            // Note: records in these stores are fully encrypted, so only the
            // plaintext id/profileId fields are actually indexable. The extra
            // indexes below stay empty by design — filter after decrypting.
            if (name === 'transactions') {
              store.createIndex('accountId', 'accountId', { unique: false });
              store.createIndex('date', 'date', { unique: false });
              store.createIndex('category', 'category', { unique: false });
            }
            if (name === 'accounts') {
              store.createIndex('type', 'type', { unique: false });
            }
          }
        }
      };
      req.onsuccess = (e) => {
        this.db = e.target.result;
        // Let a newer tab upgrade the schema instead of blocking forever.
        this.db.onversionchange = () => { this.db.close(); this.db = null; };
        resolve(this.db);
      };
      req.onerror = (e) => reject(e.target.error);
      req.onblocked = () => reject(new Error('Database is open in another tab. Close other VittiMoney tabs and reload.'));
    });
  },

  async get(storeName, key) {
    const tx = this.db.transaction(storeName, 'readonly');
    return new Promise((resolve, reject) => {
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },

  async getAll(storeName, indexName, value) {
    const tx = this.db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const source = indexName ? store.index(indexName) : store;
    return new Promise((resolve, reject) => {
      const req = indexName ? source.getAll(value) : source.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  },

  async put(storeName, record) {
    const tx = this.db.transaction(storeName, 'readwrite');
    return new Promise((resolve, reject) => {
      let settled = false;
      let result;
      const reason = (error) => error ? (error.message || String(error)) : 'unknown error';
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(new Error(`IndexedDB put into ${storeName} failed: ${reason(error)}`));
      };
      const req = tx.objectStore(storeName).put(record);
      // Request success precedes transaction commit; only oncomplete proves the write persisted.
      req.onsuccess = () => { result = req.result; };
      req.onerror = () => fail(req.error);
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error || new Error('transaction aborted'));
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
    });
  },

  async delete(storeName, key) {
    const tx = this.db.transaction(storeName, 'readwrite');
    return new Promise((resolve, reject) => {
      let settled = false;
      let result;
      const reason = (error) => error ? (error.message || String(error)) : 'unknown error';
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(new Error(`IndexedDB delete from ${storeName} failed: ${reason(error)}`));
      };
      const req = tx.objectStore(storeName).delete(key);
      // Request success precedes transaction commit; only oncomplete proves the write persisted.
      req.onsuccess = () => { result = req.result; };
      req.onerror = () => fail(req.error);
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error || new Error('transaction aborted'));
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
    });
  },

  async clear(storeName) {
    const tx = this.db.transaction(storeName, 'readwrite');
    return new Promise((resolve, reject) => {
      let settled = false;
      let result;
      const reason = (error) => error ? (error.message || String(error)) : 'unknown error';
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(new Error(`IndexedDB clear of ${storeName} failed: ${reason(error)}`));
      };
      const req = tx.objectStore(storeName).clear();
      // Request success precedes transaction commit; only oncomplete proves the write persisted.
      req.onsuccess = () => { result = req.result; };
      req.onerror = () => fail(req.error);
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error || new Error('transaction aborted'));
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
    });
  },

  async count(storeName, indexName, value) {
    const tx = this.db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const source = indexName ? store.index(indexName) : store;
    return new Promise((resolve, reject) => {
      const req = indexName ? source.count(value) : source.count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
};

if (typeof window !== 'undefined') window.Store = Store;