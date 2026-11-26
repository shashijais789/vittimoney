// auth.js — Profile & session management for VittiMoney
// Profiles are stored in IndexedDB (encrypted). The session key is kept in
// sessionStorage so a page reload doesn't require re-entering the passphrase,
// but a new tab or clicking "Lock" clears it.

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

  // Profiles created before KDF versioning have no `kdf` field and must keep
  // opening with the original 100k iterations.
  _kdfParams(profile) {
    return (profile && profile.kdf) ? profile.kdf : VMCrypto.legacyKdfParams();
  },

  // A marker-less profile may have been written with the original params or
  // with the current ones (the marker was lost later). Once a secret has
  // proved which derivation is correct, persist that marker before any session
  // is created, so recovery phrases and encrypted backups use the same params.
  async _persistKdfParams(profile, kdf) {
    if (!profile || !profile.id || !kdf) return;
    const repaired = Object.assign({}, profile, {
      kdf: { version: kdf.version, iterations: kdf.iterations, hash: kdf.hash },
    });
    await Store.put('profiles', repaired);
    // Keep the in-memory record identical to what was stored: exportEncryptedBackup()
    // reads the KDF marker from Auth.currentProfile.
    profile.kdf = repaired.kdf;
  },

  // Nothing is written and no session is created here. login.js must show the
  // phrase and require confirmation before the profile becomes real.
  async createProfile(name, passphrase) {
    if (!name || !passphrase || passphrase.length < 8) {
      throw new Error('Passphrase must be at least 8 characters.');
    }
    const kdf = VMCrypto.currentKdfParams();
    const salt = VMCrypto.generateSalt();
    // Derivation uses the passphrase exactly as typed; whitespace is not
    // stripped from this secret.
    const key = await VMCrypto.deriveKey(passphrase, salt, kdf);
    const verify = await VMCrypto.encrypt(key, 'vittimoney-verify');

    // The recovery phrase is generated locally and shown to the user once by
    // login.js. Only a token derived from it is stored — never the words.
    const recoveryPhrase = VMCrypto.generateRecoveryPhrase();
    const recoveryKey = await VMCrypto.deriveRecoveryKey(recoveryPhrase, salt, kdf);
    const recoveryVerify = await VMCrypto.encrypt(recoveryKey, 'vittimoney-recovery-verify');
    // Wrapping the data key under the recovery key lets an encrypted backup
    // be opened by either secret without ever storing the phrase itself.
    const recoveryKeyWrap = await VMCrypto.encrypt(
      recoveryKey, JSON.stringify(await VMCrypto.exportKey(key))
    );

    const profile = {
      id: VMCrypto.generateId(),
      name: name.trim(),
      salt,
      kdf,
      verify,
      recoveryVerify,
      recoveryKeyWrap,
      createdAt: new Date().toISOString(),
    };
    return { profile, recoveryPhrase, pendingKey: key };
  },

  // Called only after the user confirms they saved the recovery phrase.
  async finishProfileCreation(profile, key) {
    if (!profile || !profile.id || !key) {
      throw new Error('Profile creation could not be completed.');
    }
    await Store.put('profiles', profile);
    await this._unlock(profile, key);
    return true;
  },

  async unlock(profile, passphrase) {
    const { key, kdf } = await this._deriveAndVerify(profile, passphrase);
    // _deriveAndVerify throws on a wrong passphrase, so this write only ever
    // happens after successful verification and before the session is set.
    if (!profile.kdf) await this._persistKdfParams(profile, kdf);
    await this._unlock(profile, key);
    return true;
  },

  // Direct recovery-phrase unlock. Every check runs before Auth state or
  // sessionStorage is touched, so a wrong or tampered phrase leaves no trace.
  async unlockWithRecovery(profile, phrase) {
    if (!profile || !profile.id) throw new Error('Profile not found.');
    const salt = new Uint8Array(profile.salt);
    const candidates = [this._kdfParams(profile)];
    // A lost marker means the tokens may have been written with either the
    // legacy or the current params. Let recoveryVerify decide which one won;
    // the wrapped data key was made with those same params.
    if (!profile.kdf) {
      const current = VMCrypto.currentKdfParams();
      if (current.version !== candidates[0].version) candidates.push(current);
    }

    let recoveryKey = null;
    let winningKdf = null;
    for (const candidate of candidates) {
      let derived = null;
      try {
        derived = await VMCrypto.deriveRecoveryKey(phrase, salt, candidate);
        if ((await VMCrypto.decrypt(derived, profile.recoveryVerify)) !==
            'vittimoney-recovery-verify') {
          continue;
        }
      } catch (e) {
        continue;
      }
      recoveryKey = derived;
      winningKdf = candidate;
      break;
    }
    if (!recoveryKey) throw new Error('Incorrect recovery phrase.');

    let dataKey;
    try {
      // recoveryKey was derived with winningKdf, exactly as at creation time,
      // so it is the only key that can open recoveryKeyWrap here.
      const wrapped = await VMCrypto.decrypt(recoveryKey, profile.recoveryKeyWrap);
      const bytes = JSON.parse(wrapped);
      if (!Array.isArray(bytes) || bytes.length !== 32 ||
          !bytes.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
        throw new Error('bad wrapped key');
      }
      dataKey = await VMCrypto.importKey(bytes);
      if ((await VMCrypto.decrypt(dataKey, profile.verify)) !== 'vittimoney-verify') {
        throw new Error('bad data key');
      }
    } catch (e) {
      throw new Error('Incorrect recovery phrase.');
    }

    // All verification succeeded: repair the marker before establishing the
    // session so passphrase unlock, backups and future recovery agree on it.
    if (!profile.kdf) await this._persistKdfParams(profile, winningKdf);
    await this._unlock(profile, dataKey);
    return true;
  },

  // Wrong keys make AES-GCM throw an opaque OperationError, so verify here and
  // always surface the same readable message. All passphrase paths (unlock,
  // delete) use the stored KDF version, defaulting to legacy for old profiles.
  // Return the winning params with the key so unlock can repair a lost marker.
  async _deriveAndVerify(profile, passphrase) {
    const params = this._kdfParams(profile);
    const candidates = [params];
    // Profiles without a kdf marker normally use legacy params. Some older
    // copies lost that marker while their data was still derived with the
    // current params, so try those too — only after the verification token
    // proves the derivation is correct.
    if (!profile || !profile.kdf) {
      const current = VMCrypto.currentKdfParams();
      if (current.version !== params.version) candidates.push(current);
    }
    for (const candidate of candidates) {
      const key = await VMCrypto.deriveKey(
        passphrase, new Uint8Array(profile.salt), candidate
      );
      let ok = false;
      try {
        ok = (await VMCrypto.decrypt(key, profile.verify)) === 'vittimoney-verify';
      } catch (e) {
        ok = false;
      }
      if (ok) return { key, kdf: candidate };
    }
    throw new Error('Incorrect passphrase.');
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
      'documents', 'snapshots', 'categoryRules', 'reports'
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