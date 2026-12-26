// auth.js — Profile & session management for VittiMoney
// Profiles are stored in IndexedDB (encrypted). The session key is kept in
// sessionStorage so a page reload doesn't require re-entering the passphrase,
// but a new tab or clicking "Lock" clears it.

const Auth = {
  currentProfile: null,
  currentKey: null,
  currentProfileId: null,

  // Fixed policy, not a UI setting: idle sessions expire after 30 minutes and
  // are re-checked every minute. The epoch keys are opaque counters, never
  // profile names or other personal data.
  IDLE_MS: 30 * 60 * 1000,
  _activityBound: false,
  _activityTimer: null,
  _guardRedirecting: false,
  _fallbackEpoch: null,

  async init() {
    await Store.open();
    // Check policy before importing the stored key: a stale or cross-tab
    // invalidated session must never be trusted, even briefly.
    if (this._checkSessionGuard()) return;
    const saved = this._getSessionItem('vm_session');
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
        this._touchActivity();
        this._bindActivityWatchers();
      } catch (e) {
        this._clearSession();
        this._redirectToLogin();
      }
    }
  },

  // Sign-in is paused while the product is rebuilt. Signed-in pages open a
  // local demo profile with sample data instead of sending people to a login
  // page that no longer exists. Set to false when sign-in returns.
  DEMO_MODE: true,
  _DEMO_KEY: 'vm_demo',

  // Opens (or reuses) the demo profile. Its key is random, not derived from a
  // passphrase, and is kept in localStorage so the demo survives a new tab.
  // That is acceptable only because the demo holds sample data; the banner
  // asks people not to enter real finances. Returns { fresh } so the caller
  // seeds sample data once.
  async startDemo() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(this._DEMO_KEY) || 'null'); } catch (e) { saved = null; }
    let profile = null;
    let key = null;
    if (saved && typeof saved.profileId === 'string' && Array.isArray(saved.keyBytes) && saved.keyBytes.length === 32) {
      profile = await Store.get('profiles', saved.profileId);
      if (profile && profile.demo === true) {
        try {
          const candidate = await VMCrypto.importKey(saved.keyBytes);
          if ((await VMCrypto.decrypt(candidate, profile.verify)) === 'vittimoney-verify') key = candidate;
        } catch (e) {
          key = null;
        }
      }
    }
    let fresh = false;
    if (!key) {
      const keyBytes = Array.from(crypto.getRandomValues(new Uint8Array(32)));
      key = await VMCrypto.importKey(keyBytes);
      profile = {
        id: VMCrypto.generateId(),
        name: 'Demo',
        demo: true,
        verify: await VMCrypto.encrypt(key, 'vittimoney-verify'),
        createdAt: new Date().toISOString(),
      };
      await Store.put('profiles', profile);
      try {
        localStorage.setItem(this._DEMO_KEY, JSON.stringify({ profileId: profile.id, keyBytes }));
      } catch (e) { /* storage unavailable: the demo lasts for this page only */ }
      fresh = true;
    }
    await this._unlock(profile, key);
    this._bindActivityWatchers();
    return { fresh };
  },

  isDemo() {
    return !!(this.currentProfile && this.currentProfile.demo === true);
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
    this._setSessionItem('vm_session', JSON.stringify({
      profileId: profile.id,
      keyBytes,
    }));
    this._setSessionItem('vm_session_epoch', this._currentEpoch());
    this._touchActivity();
  },

  lock() {
    this._clearSession();
    // Invalidate every other tab sharing this origin: their session epoch no
    // longer matches and their next guard check redirects them to login.
    this._bumpLockEpoch();
  },

  _getSessionItem(key) {
    try {
      return sessionStorage.getItem(key);
    } catch (e) {
      return null;
    }
  },

  _setSessionItem(key, value) {
    try {
      sessionStorage.setItem(key, String(value));
    } catch (e) { /* storage unavailable; in-memory state still applies */ }
  },

  _removeSessionItem(key) {
    try {
      sessionStorage.removeItem(key);
    } catch (e) { /* storage unavailable; in-memory state still applies */ }
  },

  _clearSession() {
    this.currentProfile = null;
    this.currentKey = null;
    this.currentProfileId = null;
    this._removeSessionItem('vm_session');
    this._removeSessionItem('vm_session_epoch');
    this._removeSessionItem('vm_last_activity');
  },

  _currentEpoch() {
    try {
      const raw = localStorage.getItem('vm_lock_epoch');
      if (raw !== null && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) return raw;
      const fresh = String(Date.now());
      localStorage.setItem('vm_lock_epoch', fresh);
      return fresh;
    } catch (e) {
      if (!this._fallbackEpoch) this._fallbackEpoch = String(Date.now());
      return this._fallbackEpoch;
    }
  },

  _bumpLockEpoch() {
    const current = Number(this._currentEpoch());
    const next = String(Number.isSafeInteger(current)
      ? Math.max(Date.now(), current + 1)
      : Date.now());
    try {
      localStorage.setItem('vm_lock_epoch', next);
    } catch (e) {
      this._fallbackEpoch = next;
    }
  },

  _touchActivity() {
    if (this._getSessionItem('vm_session')) {
      this._setSessionItem('vm_last_activity', Date.now());
    }
  },

  // Shared by init() and every later guard hook. Idempotent: once a redirect
  // is scheduled, repeated events must not schedule another one.
  _checkSessionGuard() {
    if (this._guardRedirecting) return false;
    if (!this._getSessionItem('vm_session')) return false;

    let invalid = false;
    const last = Number(this._getSessionItem('vm_last_activity'));
    if (!Number.isFinite(last) || last <= 0) {
      // Sessions saved before idle tracking have no timestamp yet.
      this._setSessionItem('vm_last_activity', Date.now());
    } else if (Date.now() - last > this.IDLE_MS) {
      invalid = true;
    }

    const epoch = this._getSessionItem('vm_session_epoch');
    const current = this._currentEpoch();
    if (epoch === null || epoch === '') {
      // Sessions saved before cross-tab locking inherit the current epoch.
      this._setSessionItem('vm_session_epoch', current);
    } else if (epoch !== current) {
      invalid = true;
    }

    if (invalid) {
      this._clearSession();
      this._redirectToLogin();
      return true;
    }
    return false;
  },

  _bindActivityWatchers() {
    if (this._activityBound) return;
    this._activityBound = true;
    const activity = () => {
      // A real interaction refreshes the idle timer before the next periodic
      // guard; the 60-second check still expires a genuinely idle session.
      this._touchActivity();
      this._checkSessionGuard();
    };
    document.addEventListener('pointerdown', activity, true);
    document.addEventListener('keydown', activity, true);
    window.addEventListener('focus', activity);
    document.addEventListener('visibilitychange', () => this._checkSessionGuard());
    this._activityTimer = window.setInterval(() => this._checkSessionGuard(), 60 * 1000);
  },

  // The only place that navigates on an invalid session. Public pages (no
  // data-requires-auth=true) are never redirected by Auth.
  _redirectToLogin() {
    if (this._guardRedirecting) return false;
    const requiresAuth = (document.body && document.body.dataset.requiresAuth === 'true') ||
      (document.documentElement && document.documentElement.dataset.requiresAuth === 'true');
    if (!requiresAuth || !window.VMRedirect || !window.VM_BASE) return false;
    this._guardRedirecting = true;
    if (this._activityTimer) {
      window.clearInterval(this._activityTimer);
      this._activityTimer = null;
    }
    let target = window.location.pathname + window.location.search + window.location.hash;
    if (typeof window.VMStripShareToken === 'function') target = window.VMStripShareToken(target);
    window.location.replace(window.VMRedirect(
      window.VM_BASE + 'login/index.html?redirect=' + encodeURIComponent(target)
    ));
    return true;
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