// data-provider.js — Provider interface + LocalProvider
// The UI only calls DataProvider.*. Swapping to a cloud backend later means
// implementing CloudProvider with the same interface and calling
// DataProvider.setProvider(new CloudProvider(...)).

const DataProvider = {
  _impl: null,
  setProvider(impl) { this._impl = impl; },
  _check() { if (!this._impl) throw new Error('No data provider set.'); },

  // Auth
  getSession() { this._check(); return this._impl.getSession(); },
  listProfiles() { this._check(); return this._impl.listProfiles(); },
  createProfile(name, pass) { this._check(); return this._impl.createProfile(name, pass); },
  unlock(profile, pass) { this._check(); return this._impl.unlock(profile, pass); },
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

  // Export / Import
  exportAll() { this._check(); return this._impl.exportAll(); },
  importAll(blob) { this._check(); return this._impl.importAll(blob); },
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
  unlock(profile, pass) { return this.auth.unlock(profile, pass); }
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

  async listAccounts() {
    const stored = await this.store.getAll('accounts', 'profileId', this.auth.currentProfileId);
    return Promise.all(stored.map(s => this._decrypt(s)));
  }

  async saveAccount(account) {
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
    await this.store.delete('accounts', id);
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
    await this.store.delete('transactions', id);
  }

  async listLoans() {
    const stored = await this.store.getAll('loans', 'profileId', this.auth.currentProfileId);
    return Promise.all(stored.map(s => this._decrypt(s)));
  }

  async saveLoan(loan) {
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
    await this.store.delete('loans', id);
  }

  async listGoals() {
    const stored = await this.store.getAll('goals', 'profileId', this.auth.currentProfileId);
    return Promise.all(stored.map(s => this._decrypt(s)));
  }

  async saveGoal(goal) {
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
    await this.store.delete('goals', id);
  }

  async exportAll() {
    const profile = this.auth.currentProfile;
    const accounts = await this.listAccounts();
    const transactions = await this.listTransactions();
    const loans = await this.listLoans();
    const goals = await this.listGoals();
    return JSON.stringify({
      profile: { id: profile.id, name: profile.name },
      accounts, transactions, loans, goals,
      exportedAt: new Date().toISOString(),
    }, null, 2);
  }

  async importAll(json) {
    let data;
    try { data = JSON.parse(json); } catch (e) { throw new Error('Invalid JSON file.'); }
    if (!data || typeof data !== 'object') throw new Error('Invalid data format.');
    for (const key of ['accounts', 'transactions', 'loans', 'goals']) {
      if (data[key] != null && !Array.isArray(data[key])) throw new Error(`"${key}" must be an array.`);
    }
    let count = 0;
    for (const a of (data.accounts || [])) { if (a && a.name) { await this.saveAccount(a); count++; } }
    for (const t of (data.transactions || [])) { if (t && t.amount != null && t.accountId) { await this.saveTransaction(t); count++; } }
    for (const l of (data.loans || [])) { if (l && l.principal != null) { await this.saveLoan(l); count++; } }
    for (const g of (data.goals || [])) { if (g && g.name) { await this.saveGoal(g); count++; } }
    return count;
  }
}

if (typeof window !== 'undefined') {
  window.DataProvider = DataProvider;
  window.LocalProvider = LocalProvider;
}