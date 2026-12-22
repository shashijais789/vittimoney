// data-provider.js — Provider interface + LocalProvider
// The UI only calls DataProvider.*. Swapping to a cloud backend later means
// implementing CloudProvider with the same interface and calling
// DataProvider.setProvider(new CloudProvider(...)).

const CALCULATOR_RUN_TOOLS = new Set([
  'fire-number', 'income-tax', 'sip-goal', 'home-loan', 'other-loan', 'ppf'
]);

const DataProvider = {
  _impl: null,
  setProvider(impl) { this._impl = impl; },
  _check() { if (!this._impl) throw new Error('No data provider set.'); },

  // Auth
  getSession() { this._check(); return this._impl.getSession(); },
  listProfiles() { this._check(); return this._impl.listProfiles(); },
  createProfile(name, pass) { this._check(); return this._impl.createProfile(name, pass); },
  finishProfileCreation(profile, key) { this._check(); return this._impl.finishProfileCreation(profile, key); },
  unlock(profile, pass) { this._check(); return this._impl.unlock(profile, pass); },
  unlockWithRecovery(profile, phrase) { this._check(); return this._impl.unlockWithRecovery(profile, phrase); },
  lock() { this._check(); return this._impl.lock(); },
  isLoggedIn() { this._check(); return this._impl.isLoggedIn(); },
  deleteProfile(id, pass) { this._check(); return this._impl.deleteProfile(id, pass); },

  // Accounts
  listAccounts() { this._check(); return this._impl.listAccounts(); },
  saveAccount(a) { this._check(); return this._impl.saveAccount(a); },
  deleteAccount(id) { this._check(); return this._impl.deleteAccount(id); },

  // Transactions
  listTransactions(f) { this._check(); return this._impl.listTransactions(f); },
  saveTransaction(t) { this._check(); return this._impl.saveTransaction(t); },
  deleteTransaction(id) { this._check(); return this._impl.deleteTransaction(id); },

  // Loans
  listLoans() { this._check(); return this._impl.listLoans(); },
  saveLoan(l) { this._check(); return this._impl.saveLoan(l); },
  deleteLoan(id) { this._check(); return this._impl.deleteLoan(id); },

  // Goals
  listGoals() { this._check(); return this._impl.listGoals(); },
  saveGoal(g) { this._check(); return this._impl.saveGoal(g); },
  deleteGoal(id) { this._check(); return this._impl.deleteGoal(id); },

  // Calculator runs
  listRuns(filter) { this._check(); return this._impl.listRuns(filter); },
  getRun(id) { this._check(); return this._impl.getRun(id); },
  saveRun(run) { this._check(); return this._impl.saveRun(run); },
  deleteRun(id) { this._check(); return this._impl.deleteRun(id); },

  // Planned investments
  listSips() { this._check(); return this._impl.listSips(); },
  saveSip(sip) { this._check(); return this._impl.saveSip(sip); },
  deleteSip(id) { this._check(); return this._impl.deleteSip(id); },

  // Budgets
  getBudget(month) { this._check(); return this._impl.getBudget(month); },
  saveBudget(budget) { this._check(); return this._impl.saveBudget(budget); },
  deleteBudget(id) { this._check(); return this._impl.deleteBudget(id); },

  // Holdings
  listHoldings() { this._check(); return this._impl.listHoldings(); },
  saveHolding(h) { this._check(); return this._impl.saveHolding(h); },
  deleteHolding(id) { this._check(); return this._impl.deleteHolding(id); },

  // Imported documents and statement-import batches
  listDocuments(filter) { this._check(); return this._impl.listDocuments(filter); },
  saveDocument(doc) { this._check(); return this._impl.saveDocument(doc); },
  approveDocument(id) { this._check(); return this._impl.approveDocument(id); },
  deleteDocument(id) { this._check(); return this._impl.deleteDocument(id); },
  listImportBatches(filter) { this._check(); return this._impl.listImportBatches(filter); },
  saveImportBatch(batch) { this._check(); return this._impl.saveImportBatch(batch); },
  commitImportBatch(batch) { this._check(); return this._impl.commitImportBatch(batch); },
  rollbackImportBatch(id, opts) { this._check(); return this._impl.rollbackImportBatch(id, opts); },
  deleteImportBatch(id) { this._check(); return this._impl.deleteImportBatch(id); },

  // Monthly snapshots
  listSnapshots(filter) { this._check(); return this._impl.listSnapshots(filter); },
  listBaselineSnapshots() { this._check(); return this._impl.listBaselineSnapshots(); },
  listNetWorthHistory() { this._check(); return this._impl.listNetWorthHistory(); },
  getLatestSnapshot() { this._check(); return this._impl.getLatestSnapshot(); },
  saveSnapshot(s) { this._check(); return this._impl.saveSnapshot(s); },
  saveNetWorthSnapshot(s) { this._check(); return this._impl.saveNetWorthSnapshot(s); },
  deleteSnapshot(id) { this._check(); return this._impl.deleteSnapshot(id); },

  // Categorisation rules
  listCategoryRules() { this._check(); return this._impl.listCategoryRules(); },
  saveCategoryRule(r) { this._check(); return this._impl.saveCategoryRule(r); },
  deleteCategoryRule(id) { this._check(); return this._impl.deleteCategoryRule(id); },

  // Custom report views
  listReports() { this._check(); return this._impl.listReports(); },
  saveReport(view) { this._check(); return this._impl.saveReport(view); },
  deleteReport(id) { this._check(); return this._impl.deleteReport(id); },

  // Export / Import
  exportAll() { this._check(); return this._impl.exportAll(); },
  importAll(blob) { this._check(); return this._impl.importAll(blob); },
  exportEncryptedBackup() { this._check(); return this._impl.exportEncryptedBackup(); },
  decodeEncryptedBackup(json, secret) { this._check(); return this._impl.decodeEncryptedBackup(json, secret); },
  importEncryptedBackup(json, secret) { this._check(); return this._impl.importEncryptedBackup(json, secret); },
};

class LocalProvider {
  constructor(store, auth, crypto) {
    this.store = store;
    this.auth = auth;
    this.crypto = crypto;
  }

  getSession() { return this.auth.currentProfile; }
  listProfiles() { return this.auth.listProfiles(); }
  createProfile(name, pass) { return this.auth.createProfile(name, pass); }
  finishProfileCreation(profile, key) { return this.auth.finishProfileCreation(profile, key); }
  unlock(profile, pass) { return this.auth.unlock(profile, pass); }
  unlockWithRecovery(profile, phrase) { return this.auth.unlockWithRecovery(profile, phrase); }
  lock() { this.auth.lock(); }
  isLoggedIn() { return this.auth.isLoggedIn(); }
  deleteProfile(id, pass) { return this.auth.deleteProfile(id, pass); }

  async _encrypt(record) {
    const key = this.auth.currentKey;
    const { iv, ct } = await this.crypto.encrypt(key, JSON.stringify(record));
    return { id: record.id, profileId: record.profileId, iv, ct };
  }

  async _decrypt(stored) {
    const key = this.auth.currentKey;
    const json = await this.crypto.decrypt(key, { iv: stored.iv, ct: stored.ct });
    const record = JSON.parse(json);
    record.id = stored.id;
    record.profileId = stored.profileId;
    return record;
  }

  // IndexedDB keys are global across profiles. Every id-keyed write or delete
  // must go through this check before touching the row: a known id from
  // another profile must never be decrypted, overwritten or removed. The
  // error is intentionally generic — it is API misuse, not user-facing text.
  async _assertOwner(storeName, id) {
    if (!id) return null;
    const stored = await this.store.get(storeName, id);
    if (stored && stored.profileId !== this.auth.currentProfileId) {
      throw new Error('Record does not belong to the current profile.');
    }
    return stored;
  }

  // Missing ids stay no-ops so "delete something already gone" still works.
  async _deleteOwned(storeName, id) {
    if (!id) return;
    await this._assertOwner(storeName, id);
    return this.store.delete(storeName, id);
  }

  async listAccounts() {
    const stored = await this.store.getAll('accounts', 'profileId', this.auth.currentProfileId);
    return Promise.all(stored.map(s => this._decrypt(s)));
  }

  async saveAccount(account) {
    await this._assertOwner('accounts', account.id);
    if (!account.id) account.id = this.crypto.generateId();
    account.profileId = this.auth.currentProfileId;
    const now = new Date().toISOString();
    if (!account.createdAt) account.createdAt = now;
    account.updatedAt = now;
    const stored = await this._encrypt(account);
    await this.store.put('accounts', stored);
    return account;
  }

  async deleteAccount(id) {
    // A null id is a no-op, not a request to delete transactions whose
    // accountId happens to be null.
    if (!id) return;
    await this._deleteOwned('accounts', id);
    // Transactions are stored fully encrypted (only id + profileId are indexed),
    // so they have to be decrypted and filtered in memory — querying the
    // accountId index would always come back empty and orphan them.
    const stored = await this.store.getAll('transactions', 'profileId', this.auth.currentProfileId);
    for (const s of stored) {
      const txn = await this._decrypt(s);
      if (txn.accountId === id) await this.store.delete('transactions', s.id);
    }
  }

  async listTransactions(filter) {
    filter = filter || {};
    const stored = await this.store.getAll('transactions', 'profileId', this.auth.currentProfileId);
    let records = await Promise.all(stored.map(s => this._decrypt(s)));
    if (filter.accountId) records = records.filter(t => t.accountId === filter.accountId);
    if (filter.category) records = records.filter(t => t.category === filter.category);
    if (filter.type) records = records.filter(t => t.type === filter.type);
    if (filter.from) records = records.filter(t => t.date >= filter.from);
    if (filter.to) records = records.filter(t => t.date <= filter.to);
    records.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return records;
  }

  async saveTransaction(txn) {
    await this._assertOwner('transactions', txn.id);
    if (!txn.id) txn.id = this.crypto.generateId();
    txn.profileId = this.auth.currentProfileId;
    const now = new Date().toISOString();
    if (!txn.createdAt) txn.createdAt = now;
    txn.updatedAt = now;
    const stored = await this._encrypt(txn);
    await this.store.put('transactions', stored);
    return txn;
  }

  async deleteTransaction(id) {
    await this._deleteOwned('transactions', id);
  }

  async listLoans() {
    const stored = await this.store.getAll('loans', 'profileId', this.auth.currentProfileId);
    return Promise.all(stored.map(s => this._decrypt(s)));
  }

  async saveLoan(loan) {
    await this._assertOwner('loans', loan.id);
    if (!loan.id) loan.id = this.crypto.generateId();
    loan.profileId = this.auth.currentProfileId;
    const now = new Date().toISOString();
    if (!loan.createdAt) loan.createdAt = now;
    loan.updatedAt = now;
    const stored = await this._encrypt(loan);
    await this.store.put('loans', stored);
    return loan;
  }

  async deleteLoan(id) {
    await this._deleteOwned('loans', id);
  }

  async listGoals() {
    const stored = await this.store.getAll('goals', 'profileId', this.auth.currentProfileId);
    return Promise.all(stored.map(s => this._decrypt(s)));
  }

  async saveGoal(goal) {
    await this._assertOwner('goals', goal.id);
    if (!goal.id) goal.id = this.crypto.generateId();
    goal.profileId = this.auth.currentProfileId;
    const now = new Date().toISOString();
    if (!goal.createdAt) goal.createdAt = now;
    goal.updatedAt = now;
    const stored = await this._encrypt(goal);
    await this.store.put('goals', stored);
    return goal;
  }

  async deleteGoal(id) {
    await this._deleteOwned('goals', id);
  }

  async _saveIn(storeName, record) {
    await this._assertOwner(storeName, record.id);
    if (!record.id) record.id = this.crypto.generateId();
    record.profileId = this.auth.currentProfileId;
    const now = new Date().toISOString();
    if (!record.createdAt) record.createdAt = now;
    record.updatedAt = now;
    await this.store.put(storeName, await this._encrypt(record));
    return record;
  }

  async _listFrom(storeName, filter) {
    filter = filter || {};
    const stored = await this.store.getAll(storeName, 'profileId', this.auth.currentProfileId);
    let records = await Promise.all(stored.map((s) => this._decrypt(s)));
    for (const [key, value] of Object.entries(filter)) {
      records = records.filter((r) => r[key] === value);
    }
    records.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    return records;
  }

  // Calculator runs
  listRuns(filter) { return this._listFrom('calculatorRuns', filter); }
  async getRun(id) {
    const stored = await this.store.get('calculatorRuns', id);
    if (!stored || stored.profileId !== this.auth.currentProfileId) return null;
    return this._decrypt(stored);
  }
  saveRun(run) { return this._saveIn('calculatorRuns', run); }
  deleteRun(id) { return this._deleteOwned('calculatorRuns', id); }

  // Planned investments
  listSips() { return this._listFrom('sips'); }
  saveSip(sip) { return this._saveIn('sips', sip); }
  deleteSip(id) { return this._deleteOwned('sips', id); }

  // Budgets
  async getBudget(month) {
    const budgets = await this._listFrom('budgets', { month });
    return budgets[0] || null;
  }
  saveBudget(budget) { return this._saveIn('budgets', budget); }
  deleteBudget(id) { return this._deleteOwned('budgets', id); }

  // Holdings
  listHoldings() { return this._listFrom('holdings'); }
  saveHolding(h) { return this._saveIn('holdings', h); }
  deleteHolding(id) { return this._deleteOwned('holdings', id); }

  // Imported documents
  listDocuments(filter) { return this._listFrom('documents', filter); }
  saveDocument(doc) { return this._saveIn('documents', doc); }
  async approveDocument(id) {
    // Reuse the ownership check's get: an id from another profile must fail
    // here, before any decrypt with the current key can re-encrypt its row.
    const stored = await this._assertOwner('documents', id);
    if (!stored) throw new Error('Document not found.');
    const doc = await this._decrypt(stored);
    doc.status = 'approved';
    doc.updatedAt = new Date().toISOString();
    await this.store.put('documents', await this._encrypt(doc));
    return doc;
  }
  deleteDocument(id) { return this._deleteOwned('documents', id); }

  // Statement import batches live in the encrypted `documents` store. Only id
  // and profileId are indexable; batch/status/type filters are exact matches
  // after decryption. No parser runs here and no DOM events are dispatched.
  _batchSavers() {
    return {
      accounts: (record) => this.saveAccount(record),
      transactions: (record) => this.saveTransaction(record),
      loans: (record) => this.saveLoan(record),
      holdings: (record) => this.saveHolding(record)
    };
  }

  _batchDeleters() {
    return {
      // Undoing an import removes only the account row it created. The public
      // deleteAccount() cascade is for an explicit user delete: using it here
      // would silently erase transactions the user added after the import.
      accounts: (id) => this._deleteOwned('accounts', id),
      transactions: (id) => this.deleteTransaction(id),
      loans: (id) => this.deleteLoan(id),
      holdings: (id) => this.deleteHolding(id)
    };
  }

  async _listForStore(store) {
    if (store === 'accounts') return this.listAccounts();
    if (store === 'transactions') return this.listTransactions();
    if (store === 'loans') return this.listLoans();
    if (store === 'holdings') return this.listHoldings();
    return this._listFrom(store);
  }

  async _findInStore(store, id) {
    const records = await this._listForStore(store);
    return records.find((r) => r.id === id) || null;
  }

  listImportBatches(filter) {
    return this._listFrom('documents', Object.assign({ kind: 'statement-import' }, filter || {}));
  }

  saveImportBatch(batch) {
    return this._saveIn('documents', Object.assign({ kind: 'statement-import' }, batch || {}));
  }

  async commitImportBatch(batch) {
    if (!batch || !Array.isArray(batch.targets) || !batch.targets.length) {
      throw new Error('No rows selected for import.');
    }
    const savers = this._batchSavers();
    const written = { accounts: [], transactions: [], loans: [], holdings: [] };
    const prior = {};
    const balanceBefore = [];
    const balanceSeen = new Set();
    const batchId = batch.batchId || this.crypto.generateId();

    try {
      for (const target of batch.targets) {
        if (!savers[target.store]) throw new Error('Unsupported import target: ' + target.store);
        let record = Object.assign({}, target.record || {});
        record.batchId = batchId;
        if (target.sourceKind || batch.sourceKind) record.sourceKind = target.sourceKind || batch.sourceKind;
        if (target.statementKey) record.statementKey = target.statementKey;
        if (target.store === 'transactions' && target.statementKey && !record.reference) {
          record.reference = target.statementKey;
        }

        if (target.mode === 'upsert') {
          const existing = await this._findInStore(target.store, target.statementKey
            ? undefined : (target.id || record.id)) || (target.statementKey
              ? (await this._listForStore(target.store)).find((r) => r.statementKey === target.statementKey) || null
              : null);
          if (existing) {
            prior[target.store] = prior[target.store] || {};
            prior[target.store][existing.id] = existing;
            if (target.store === 'accounts' && !balanceSeen.has(existing.id)) {
              balanceBefore.push({ accountId: existing.id, balance: existing.balance || 0 });
              balanceSeen.add(existing.id);
            }
            record.id = existing.id;
            record.createdAt = existing.createdAt;
          }
        } else if (target.store === 'accounts' && target.id) {
          const account = await this._findInStore('accounts', target.id);
          if (!account) throw new Error('The target account no longer exists.');
          if (!balanceSeen.has(account.id)) {
            balanceBefore.push({ accountId: account.id, balance: account.balance || 0 });
            balanceSeen.add(account.id);
          }
          record = Object.assign({}, account, record, { id: account.id, balance: target.balance });
        }

        const saved = await savers[target.store](record);
        written[target.store].push({
          id: saved.id,
          updatedAt: saved.updatedAt,
          action: target.mode === 'upsert' ? 'upsert' : (target.action === 'update' ? 'update' : 'create')
        });
      }

      const documentRecord = Object.assign({}, batch, {
        kind: 'statement-import',
        batchId,
        status: 'approved',
        writtenIds: written,
        balanceBefore,
        priorRecords: prior,
        approvedAt: new Date().toISOString()
      });
      const savedBatch = await this._saveIn('documents', documentRecord);
      return { batch: savedBatch, writtenIds: written };
    } catch (error) {
      try {
        await this._rollbackWritten(written, balanceBefore, prior);
      } catch (rollbackError) {
        const failure = new Error(
          'Import failed (' + (error.message || 'unknown error') +
          ') and could not be fully undone: ' + (rollbackError.message || 'unknown rollback error') +
          '. Some records may have been saved; review your data before retrying.'
        );
        failure.importError = error;
        failure.rollbackError = rollbackError;
        throw failure;
      }
      throw error;
    }
  }

  async _rollbackWritten(written, balanceBefore, prior) {
    const savers = this._batchSavers();
    const deleters = this._batchDeleters();
    for (const [store, entries] of Object.entries(written || {})) {
      for (const entry of entries) {
        const restored = prior && prior[store] && prior[store][entry.id];
        if (restored) {
          await savers[store](Object.assign({}, restored));
        } else if (entry.action !== 'update' && deleters[store]) {
          await deleters[store](entry.id);
        }
      }
    }
    for (const item of (balanceBefore || [])) {
      const account = await this._findInStore('accounts', item.accountId);
      if (account) {
        account.balance = item.balance;
        await this.saveAccount(account);
      }
    }
  }

  async rollbackImportBatch(batchId, opts) {
    const batches = await this.listImportBatches({ batchId });
    const batch = batches[0];
    if (!batch) throw new Error('Import batch not found.');
    if (batch.status === 'rolled-back') throw new Error('This import has already been undone.');

    if (!(opts && opts.force)) {
      for (const [store, entries] of Object.entries(batch.writtenIds || {})) {
        for (const entry of entries) {
          const record = await this._findInStore(store, entry.id);
          if (record && record.updatedAt !== entry.updatedAt) {
            throw new Error('This import was edited since it was saved. Review those records manually before undoing.');
          }
        }
      }
    }

    await this._rollbackWritten(batch.writtenIds, batch.balanceBefore || [], batch.priorRecords || {});
    batch.status = 'rolled-back';
    batch.rolledBackAt = new Date().toISOString();
    return this._saveIn('documents', batch);
  }

  deleteImportBatch(id) { return this._deleteOwned('documents', id); }

  // Monthly snapshots. A baseline drives the FIRE plan; net-worth records are
  // a separate history used only by the dashboard trend. Both stay encrypted
  // in the same store, distinguished by the plaintext-in-record `kind` field.
  listSnapshots(filter) { return this._listFrom('snapshots', filter); }
  async listBaselineSnapshots() {
    const all = await this.listSnapshots();
    return all.filter((s) => !s.kind || s.kind === 'baseline');
  }
  async listNetWorthHistory() {
    const all = await this.listSnapshots({ kind: 'networth' });
    return all.sort((a, b) => String(a.month || '').localeCompare(String(b.month || ''))
      || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }
  async getLatestSnapshot() {
    const snapshots = await this.listBaselineSnapshots();
    return snapshots[0] || null;
  }
  saveSnapshot(s) { return this._saveIn('snapshots', s); }
  saveNetWorthSnapshot(s) {
    return this._saveIn('snapshots', Object.assign({}, s, { kind: 'networth' }));
  }
  deleteSnapshot(id) { return this._deleteOwned('snapshots', id); }

  // Categorisation rules
  listCategoryRules() { return this._listFrom('categoryRules'); }
  saveCategoryRule(r) { return this._saveIn('categoryRules', r); }
  deleteCategoryRule(id) { return this._deleteOwned('categoryRules', id); }

  // Custom report views. The whole view (including its plain filter object)
  // stays encrypted; only id and profileId are stored in the clear.
  listReports() { return this._listFrom('reports'); }
  saveReport(view) { return this._saveIn('reports', view); }
  deleteReport(id) { return this._deleteOwned('reports', id); }

  async exportAll() {
    const profile = this.auth.currentProfile;
    const [
      accounts, transactions, loans, goals,
      calculatorRuns, sips, budgets, holdings,
      documents, snapshots, categoryRules, reports
    ] = await Promise.all([
      this.listAccounts(), this.listTransactions(), this.listLoans(), this.listGoals(),
      this.listRuns(), this.listSips(), this._listFrom('budgets'),
      this.listHoldings(), this.listDocuments(), this.listSnapshots(),
      this.listCategoryRules(), this.listReports()
    ]);
    // Anonymous insights are intentionally not exported: they are not linked
    // to a profile and are managed separately with Analytics.clear().
    return JSON.stringify({
      schemaVersion: 2,
      profile: { id: profile.id, name: profile.name },
      accounts, transactions, loans, goals,
      calculatorRuns, sips, budgets, holdings,
      documents, snapshots, categoryRules, reports,
      exportedAt: new Date().toISOString(),
    }, null, 2);
  }

  // Encrypted backup. The plaintext payload is exactly the same shape as
  // exportAll(); only the outer envelope is AES-GCM ciphertext. The salt is
  // the profile's own salt, so the same passphrase (or the recovery phrase)
  // can open the backup. Every envelope field is bound as AES-GCM additional
  // data, so flipping any one of them makes the ciphertext fail to authenticate.
  _backupMetadata(backup) {
    // Key order is part of the AAD: both sides build this object identically.
    return {
      format: backup.format,
      version: backup.version,
      kdf: backup.kdf,
      salt: backup.salt,
      verify: backup.verify,
      recoveryVerify: backup.recoveryVerify,
      recoveryKeyWrap: backup.recoveryKeyWrap,
    };
  }

  _backupKdfParams(kdf) {
    // Backups written before KDF versioning carry no marker and used 100k.
    // The marker is still AAD-bound when present, so stripping it from a new
    // backup changes the AAD and cannot bypass authentication.
    if (kdf == null) return VMCrypto.legacyKdfParams();
    if (typeof kdf !== 'object' || Array.isArray(kdf) ||
        !Number.isInteger(kdf.version) || kdf.version < 1 ||
        !Number.isInteger(kdf.iterations) || kdf.iterations < 100000 ||
        kdf.hash !== 'SHA-256') {
      throw new Error('Encrypted backup could not be decrypted: invalid KDF parameters.');
    }
    return { version: kdf.version, iterations: kdf.iterations, hash: kdf.hash };
  }

  async exportEncryptedBackup() {
    const profile = this.auth.currentProfile;
    if (!profile || !this.auth.currentKey) {
      throw new Error('Unlock a profile before exporting a backup.');
    }
    const metadata = this._backupMetadata({
      format: 'vittimoney-encrypted-backup',
      version: 1,
      kdf: profile.kdf || VMCrypto.legacyKdfParams(),
      salt: profile.salt,
      verify: profile.verify,
      recoveryVerify: profile.recoveryVerify,
      recoveryKeyWrap: profile.recoveryKeyWrap,
    });
    const payload = await this.exportAll();
    const { iv, ct } = await this.crypto.encrypt(
      this.auth.currentKey, payload, JSON.stringify(metadata)
    );
    return JSON.stringify(Object.assign({}, metadata, { iv, ct }), null, 2);
  }

  _isBytes(value) {
    return Array.isArray(value) && value.length > 0 &&
      value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
  }

  async _tokenMatches(key, token, expected) {
    if (!token || !this._isBytes(token.iv) || !this._isBytes(token.ct)) return false;
    try {
      return (await this.crypto.decrypt(key, token)) === expected;
    } catch (e) {
      return false;
    }
  }

  // Decode an encrypted backup to its plaintext payload without touching any
  // profile or store. Only the envelope and the supplied secret are used, so
  // this also works while no profile is unlocked (backup preview).
  async decodeEncryptedBackup(json, secret) {
    let backup;
    try { backup = JSON.parse(json); } catch (e) { throw new Error('Invalid encrypted backup file.'); }
    if (!backup || typeof backup !== 'object' || Array.isArray(backup) ||
        backup.format !== 'vittimoney-encrypted-backup' || backup.version !== 1) {
      throw new Error('Not a VittiMoney encrypted backup.');
    }
    if (!this._isBytes(backup.salt) || backup.salt.length !== 16 ||
        !this._isBytes(backup.iv) || !this._isBytes(backup.ct) ||
        !backup.verify) {
      throw new Error('Encrypted backup is incomplete or malformed.');
    }
    // Rebuild the exporter's AAD from the parsed envelope. Any tampered field
    // changes this string, and AES-GCM refuses to decrypt the payload. Very old
    // backups were written before AAD existed; they have no kdf marker and are
    // retried without AAD only after the authenticated form fails.
    const aadCandidates = [JSON.stringify(this._backupMetadata(backup))];
    if (backup.kdf == null) aadCandidates.push(null);
    const kdf = this._backupKdfParams(backup.kdf);
    const salt = new Uint8Array(backup.salt);

    // Derivation uses the passphrase exactly as typed. Try the raw secret
    // first, then the trimmed value only if it differs, then the recovery
    // phrase (normalised inside deriveRecoveryKey). Verification tokens are
    // checked before decryption, so a wrong secret cannot reveal plaintext.
    const raw = secret == null ? '' : String(secret);
    const trimmed = raw.trim();
    const candidates = [];
    for (const candidate of [raw, trimmed]) {
      if (candidate && !candidates.includes(candidate)) candidates.push(candidate);
    }
    if (!candidates.length) throw new Error('Enter your passphrase or recovery phrase.');

    let key = null;
    let viaRecovery = false;
    for (const candidate of candidates) {
      try {
        const derived = await this.crypto.deriveKey(candidate, salt, kdf);
        if (await this._tokenMatches(derived, backup.verify, 'vittimoney-verify')) {
          key = derived;
          break;
        }
      } catch (e) {
        key = null;
      }
    }
    if (!key && backup.recoveryVerify) {
      try {
        const derived = await this.crypto.deriveRecoveryKey(raw, salt, kdf);
        if (await this._tokenMatches(derived, backup.recoveryVerify, 'vittimoney-recovery-verify')) {
          key = derived;
          viaRecovery = true;
        }
      } catch (e) {
        key = null;
      }
    }
    if (!key) throw new Error('Incorrect passphrase or recovery phrase.');

    if (viaRecovery) {
      // The payload is encrypted with the profile's passphrase-derived key.
      // The recovery phrase opens the wrapped copy of that key stored at
      // creation time, so both secrets can decrypt the same ciphertext.
      if (!backup.recoveryKeyWrap || !this._isBytes(backup.recoveryKeyWrap.iv) ||
          !this._isBytes(backup.recoveryKeyWrap.ct)) {
        throw new Error('Encrypted backup could not be decrypted: no recovery key.');
      }
      try {
        const wrapped = await this.crypto.decrypt(key, backup.recoveryKeyWrap);
        const bytes = JSON.parse(wrapped);
        if (!Array.isArray(bytes) || bytes.length !== 32) throw new Error('bad key');
        key = await this.crypto.importKey(bytes);
      } catch (e) {
        throw new Error('Encrypted backup could not be decrypted: recovery key could not be unwrapped.');
      }
    }

    let payload = null;
    for (const aad of aadCandidates) {
      try {
        payload = await this.crypto.decrypt(key, { iv: backup.iv, ct: backup.ct }, aad);
        break;
      } catch (e) {
        payload = null;
      }
    }
    if (payload == null) throw new Error('Encrypted backup could not be decrypted.');

    let data;
    try { data = JSON.parse(payload); } catch (e) { throw new Error('Invalid JSON file.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid data format.');

    // Same shape importAll accepts, checked before any caller can import it.
    // Older backups may omit stores; normalise those to empty arrays.
    const arrayKeys = [
      'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns',
      'sips', 'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules',
      'reports'
    ];
    for (const key of arrayKeys) {
      if (data[key] != null && !Array.isArray(data[key])) {
        throw new Error(`"${key}" must be an array.`);
      }
    }
    if (!Object.prototype.hasOwnProperty.call(data, 'schemaVersion')) {
      throw new Error('Invalid data format.');
    }
    for (const key of arrayKeys) {
      if (data[key] == null) data[key] = [];
    }
    return data;
  }

  async importEncryptedBackup(json, secret) {
    const payload = await this.decodeEncryptedBackup(json, secret);
    // importAll already allocates fresh ids and remaps references, so an
    // imported backup can never overwrite another profile's records.
    return this.importAll(JSON.stringify(payload));
  }

  _freshId(used) {
    let id;
    do { id = this.crypto.generateId(); } while (used.has(id));
    used.add(id);
    return id;
  }

  // IndexedDB keys are global across profiles, so an import can never reuse
  // the ids in a backup file. Collect every existing key before allocating new
  // ones, including other profiles' records and settings keys.
  async _usedIds() {
    const used = new Set();
    const stores = [
      'profiles', 'accounts', 'transactions', 'loans', 'goals', 'settings',
      'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
      'snapshots', 'categoryRules', 'reports'
    ];
    for (const name of stores) {
      for (const record of await this.store.getAll(name)) {
        if (record && record.id) used.add(record.id);
        if (name === 'settings' && record && record.profileId) used.add(record.profileId);
      }
    }
    return used;
  }

  // Remap every identifier that points at another imported record. Unknown
  // strings are left alone, so statement fingerprints and free-text references
  // keep their meaning. `profileId` is owned by the destination profile.
  _remapImported(value, idMap, batchMap) {
    if (Array.isArray(value)) return value.map((v) => this._remapImported(v, idMap, batchMap));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [key, child] of Object.entries(value)) {
        if (key === 'priorRecords' && child && typeof child === 'object' && !Array.isArray(child)) {
          out[key] = this._remapPriorRecords(child, idMap, batchMap);
        } else if (typeof child === 'string' && key === 'batchId' && batchMap[child]) {
          out[key] = batchMap[child];
        } else if (typeof child === 'string' && key !== 'profileId' &&
                   (key === 'id' || key.endsWith('Id')) && idMap[child]) {
          out[key] = idMap[child];
        } else {
          out[key] = this._remapImported(child, idMap, batchMap);
        }
      }
      return out;
    }
    return value;
  }

  // priorRecords is keyed by store and then by the overwritten record's id.
  _remapPriorRecords(prior, idMap, batchMap) {
    const out = {};
    for (const [store, byId] of Object.entries(prior)) {
      if (!byId || typeof byId !== 'object' || Array.isArray(byId)) {
        out[store] = byId;
        continue;
      }
      out[store] = {};
      for (const [oldId, record] of Object.entries(byId)) {
        out[store][idMap[oldId] || oldId] = this._remapImported(record, idMap, batchMap);
      }
    }
    return out;
  }

  async importAll(json) {
    let data;
    try { data = JSON.parse(json); } catch (e) { throw new Error('Invalid JSON file.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid data format.');

    const arrayKeys = [
      'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns',
      'sips', 'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules',
      'reports'
    ];
    for (const key of arrayKeys) {
      if (data[key] != null && !Array.isArray(data[key])) {
        throw new Error(`"${key}" must be an array.`);
      }
    }

    const savers = [
      ['accounts', (x) => x && x.name, (x) => this.saveAccount(x)],
      ['transactions', (x) => x && x.amount != null && x.accountId, (x) => this.saveTransaction(x)],
      ['loans', (x) => x && x.principal != null, (x) => this.saveLoan(x)],
      ['goals', (x) => x && (x.name || x.kind), (x) => this.saveGoal(x)],
      ['calculatorRuns', (x) => x && typeof x.tool === 'string' &&
        CALCULATOR_RUN_TOOLS.has(x.tool), (x) => this.saveRun(x)],
      ['sips', (x) => x && x.amount != null, (x) => this.saveSip(x)],
      ['budgets', (x) => x && x.month, (x) => this.saveBudget(x)],
      ['holdings', (x) => x && x.type && (x.currentValue != null || x.value != null), (x) => this.saveHolding(x)],
      ['documents', (x) => x && x.kind, (x) => this.saveDocument(x)],
      ['snapshots', (x) => x && x.month, (x) => this.saveSnapshot(x)],
      ['categoryRules', (x) => x && x.pattern && x.category, (x) => this.saveCategoryRule(x)],
      ['reports', (x) => x && typeof x.name === 'string' && x.name.trim() !== '' &&
        x.filter && typeof x.filter === 'object' && !Array.isArray(x.filter),
      (x) => this.saveReport(x)]
    ];

    // Validate everything before the first write: a bad record late in the
    // file must not leave earlier rows behind.
    for (const [store, valid] of savers) {
      for (const record of (data[store] || [])) {
        if (!record || typeof record !== 'object' || Array.isArray(record) || !valid(record)) {
          throw new Error(`"${store}" contains an invalid record.`);
        }
      }
    }

    // Fresh ids plus a complete reference remap: importing a backup into a
    // different profile must not overwrite the original profile's rows.
    // Records with no id get one here, before any save, so rollback can always
    // identify exactly what this import wrote.
    const used = await this._usedIds();
    const idMap = Object.create(null);
    const batchMap = Object.create(null);
    for (const [store] of savers) {
      for (const record of (data[store] || [])) {
        if (typeof record.id !== 'string' || !record.id) {
          record.id = this._freshId(used);
        } else if (!idMap[record.id]) {
          idMap[record.id] = this._freshId(used);
        }
        if (typeof record.batchId === 'string' && record.batchId && !batchMap[record.batchId]) {
          batchMap[record.batchId] = this._freshId(used);
        }
      }
    }
    for (const [store] of savers) {
      data[store] = (data[store] || []).map((record) => this._remapImported(record, idMap, batchMap));
    }

    const written = [];
    let count = 0;
    try {
      for (const [store, valid, save] of savers) {
        for (const record of (data[store] || [])) {
          const saved = await save(record);
          written.push({ storeName: store, id: (saved && saved.id) || record.id });
          count++;
        }
      }
    } catch (error) {
      // Undo only rows created by this import, straight from the store. The
      // public cascade-delete helpers can remove unrelated user records.
      const rollbackErrors = [];
      for (const entry of written) {
        try {
          await this.store.delete(entry.storeName, entry.id);
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
      if (rollbackErrors.length) {
        const failure = new Error(
          'Import failed (' + (error.message || 'unknown error') +
          ') and could not be fully rolled back: ' +
          rollbackErrors.map((e) => e.message || 'unknown error').join('; ') +
          '. Some records may remain; review your data before retrying.'
        );
        failure.importError = error;
        failure.rollbackErrors = rollbackErrors;
        throw failure;
      }
      throw error;
    }
    return count;
  }
}

if (typeof window !== 'undefined') {
  window.DataProvider = DataProvider;
  window.LocalProvider = LocalProvider;
}