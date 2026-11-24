// auth.js — Profile & session management for VittiMoney
// Profiles are stored in IndexedDB (encrypted). The session key is kept in
// localStorage so a page reload doesn't require re-entering the passphrase,
// but clicking "Lock" clears it.

const Auth = {
  currentProfile: null,
  currentKey: null,
  currentProfileId: null,

  async init() {
    await Store.open();
    const saved = sessionStorage.getItem('vm_session');
    if (saved) {
      try {
        const { profileId, keyBytes } = JSON.parse(saved);
        if (!Array.isArray(keyBytes) || keyBytes.length !== 32) throw new Error('bad session');
        const profile = await Store.get('profiles', profileId);
        if (!profile) throw new Error('bad session');
        const key = await VMCrypto.importKey(keyBytes);
        // A 32-byte value alone is not proof that the session belongs to this
        // profile. Verify the passphrase derivation token before trusting it.
        let valid = false;
        try {
          valid = (await VMCrypto.decrypt(key, profile.verify)) === 'vittimoney-verify';
        } catch (e) {
          valid = false;
        }
        if (!valid) throw new Error('bad session');
        this.currentKey = key;
        this.currentProfile = profile;
        this.currentProfileId = profileId;
      } catch (e) {
        this.currentProfile = null;
        this.currentKey = null;
        this.currentProfileId = null;
        sessionStorage.removeItem('vm_session');
        // app.js also gates protected pages; redirect here as well so a
        // tampered session never leaves a protected page half-rendered.
        const requiresAuth = (document.body && document.body.dataset.requiresAuth === 'true') ||
          (document.documentElement && document.documentElement.dataset.requiresAuth === 'true');
        if (requiresAuth && window.VMRedirect && window.VM_BASE) {
          const target = window.location.pathname + window.location.search + window.location.hash;
          window.location.replace(window.VMRedirect(
            window.VM_BASE + 'login/index.html?redirect=' + encodeURIComponent(target)
          ));
        }
      }
    }
  },

  async listProfiles() {
    return Store.getAll('profiles');
  },

  async createProfile(name, passphrase) {
    if (!name || !passphrase || passphrase.length < 8) {
      throw new Error('Passphrase must be at least 8 characters.');
    }
    const salt = VMCrypto.generateSalt();
    const key = await VMCrypto.deriveKey(passphrase, salt);
    const verify = await VMCrypto.encrypt(key, 'vittimoney-verify');
    const profile = {
      id: VMCrypto.generateId(),
      name: name.trim(),
      salt,
      verify,
      createdAt: new Date().toISOString(),
    };
    await Store.put('profiles', profile);
    await this._unlock(profile, key);
    return profile;
  },

  async unlock(profile, passphrase) {
    const key = await this._deriveAndVerify(profile, passphrase);
    await this._unlock(profile, key);
    return true;
  },

  // Wrong keys make AES-GCM throw an opaque OperationError, so verify here and
  // always surface the same readable message.
  async _deriveAndVerify(profile, passphrase) {
    const key = await VMCrypto.deriveKey(passphrase, new Uint8Array(profile.salt));
    let ok = false;
    try {
      ok = (await VMCrypto.decrypt(key, profile.verify)) === 'vittimoney-verify';
    } catch (e) {
      ok = false;
    }
    if (!ok) throw new Error('Incorrect passphrase.');
    return key;
  },

  async _unlock(profile, key) {
    this.currentProfile = profile;
    this.currentProfileId = profile.id;
    this.currentKey = key;
    const keyBytes = await VMCrypto.exportKey(key);
    sessionStorage.setItem('vm_session', JSON.stringify({
      profileId: profile.id,
      keyBytes,
    }));
  },

  lock() {
    this.currentProfile = null;
    this.currentKey = null;
    this.currentProfileId = null;
    sessionStorage.removeItem('vm_session');
  },

  isLoggedIn() {
    return !!this.currentProfileId && !!this.currentKey;
  },

  async deleteProfile(profileId, passphrase) {
    const profile = await Store.get('profiles', profileId);
    if (!profile) throw new Error('Profile not found.');
    // verify passphrase
    await this._deriveAndVerify(profile, passphrase);

    // Delete every encrypted profile record. Analytics events are intentionally
    // unlinked from profiles, but clearing them here avoids leaving any local
    // behavioural data behind after a profile is deleted.
    const profileStores = [
      'accounts', 'transactions', 'loans', 'goals',
      'calculatorRuns', 'sips', 'budgets', 'holdings',
      'documents', 'snapshots', 'categoryRules'
    ];
    for (const storeName of profileStores) {
      const records = await Store.getAll(storeName, 'profileId', profileId);
      for (const r of records) await Store.delete(storeName, r.id);
    }
    await Store.delete('settings', profileId);
    await Store.delete('profiles', profileId);
    if (window.Analytics && typeof window.Analytics.clear === 'function') {
      await window.Analytics.clear();
    }
    if (this.currentProfileId === profileId) this.lock();
  },
};

if (typeof window !== 'undefined') window.Auth = Auth;