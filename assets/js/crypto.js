// crypto.js — Web Crypto helpers for VittiMoney
// Uses PBKDF2 (key derivation) + AES-GCM (encryption). All operations are
// on-device; nothing leaves the browser.

const VMCrypto = {
  async deriveKey(passphrase, salt) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: new Uint8Array(salt), iterations: 100000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      true, // extractable for sessionStorage (MVP); use false + keystore on mobile
      ['encrypt', 'decrypt']
    );
  },

  async encrypt(key, plaintext) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
    return { iv: Array.from(iv), ct: Array.from(new Uint8Array(ct)) };
  },

  async decrypt(key, payload) {
    const dec = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(payload.iv) },
      key,
      new Uint8Array(payload.ct)
    );
    return new TextDecoder().decode(dec);
  },

  generateSalt() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)));
  },

  generateId() {
    return crypto.randomUUID();
  },

  async exportKey(key) {
    const raw = await crypto.subtle.exportKey('raw', key);
    return Array.from(new Uint8Array(raw));
  },

  async importKey(bytes) {
    return crypto.subtle.importKey('raw', new Uint8Array(bytes), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  },
};

if (typeof window !== 'undefined') window.VMCrypto = VMCrypto;