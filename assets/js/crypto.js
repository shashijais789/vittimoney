// crypto.js — Web Crypto helpers for VittiMoney
// Uses PBKDF2 (key derivation) + AES-GCM (encryption). All operations are
// on-device; nothing leaves the browser.

// Bundled 256-word list for local recovery phrases. One word = one random
// byte, so 24 words carry 192 bits of entropy. No network request is made.
const VM_RECOVERY_WORDS = [
  'able', 'acid', 'across', 'action', 'actor', 'acute', 'adapt', 'admit',
  'adopt', 'adult', 'advice', 'afraid', 'again', 'agent', 'agree', 'ahead',
  'alarm', 'album', 'alert', 'alien', 'align', 'alive', 'alley', 'allow',
  'almost', 'alone', 'amber', 'among', 'amount', 'anchor', 'ancient', 'anger',
  'angle', 'angry', 'animal', 'ankle', 'annual', 'answer', 'apple', 'apply',
  'arena', 'argue', 'arise', 'armor', 'arrow', 'artist', 'ascend', 'aside',
  'asset', 'assist', 'assume', 'atlas', 'atom', 'attract', 'author', 'autumn',
  'avatar', 'avoid', 'awake', 'aware', 'away', 'axiom', 'badge', 'baker',
  'balance', 'ballot', 'bamboo', 'banner', 'barrel', 'basic', 'basket', 'battle',
  'beacon', 'beauty', 'become', 'before', 'begin', 'behave', 'behind', 'belief',
  'belt', 'bench', 'benefit', 'berry', 'better', 'beyond', 'bicycle', 'bird',
  'birth', 'black', 'blade', 'blanket', 'blast', 'blend', 'bless', 'blind',
  'block', 'bloom', 'board', 'boat', 'body', 'boil', 'bolt', 'bonus',
  'border', 'bottle', 'bottom', 'bounce', 'branch', 'brass', 'brave', 'bread',
  'breeze', 'brick', 'bridge', 'bright', 'bring', 'broad', 'broken', 'bronze',
  'broom', 'brother', 'brush', 'bubble', 'budget', 'buffet', 'build', 'bulb',
  'bulk', 'bullet', 'bundle', 'bunker', 'burden', 'butter', 'cable', 'cactus',
  'camel', 'camera', 'camp', 'candle', 'canvas', 'canyon', 'capital', 'captain',
  'carbon', 'care', 'cargo', 'carpet', 'carrot', 'carton', 'case', 'cash',
  'casino', 'castle', 'casual', 'cat', 'cattle', 'caught', 'cause', 'caution',
  'ceiling', 'celery', 'cellar', 'cement', 'census', 'century', 'cereal', 'chain',
  'chair', 'chalk', 'champion', 'change', 'chapter', 'charge', 'charity', 'charm',
  'chase', 'chat', 'cheap', 'check', 'cheese', 'cherry', 'chess', 'chest',
  'chief', 'child', 'chill', 'china', 'choice', 'chorus', 'chosen', 'chrome',
  'cinema', 'circle', 'citizen', 'city', 'civil', 'claim', 'clash', 'classic',
  'clean', 'clear', 'clerk', 'clever', 'client', 'cliff', 'climb', 'clock',
  'cloud', 'clover', 'cluster', 'coach', 'coast', 'coconut', 'coffee', 'coin',
  'collar', 'colony', 'color', 'column', 'combine', 'comfort', 'comic', 'coral',
  'corner', 'cosmos', 'cotton', 'couch', 'country', 'couple', 'course', 'cousin',
  'cover', 'crack', 'craft', 'crane', 'crash', 'crater', 'crayon', 'cream',
  'creek', 'crew', 'cricket', 'crown', 'crystal', 'curve', 'cycle', 'daily',
  'dance', 'danger', 'darling', 'dash', 'dawn', 'deal', 'debate', 'decade',
];
const VM_RECOVERY_SET = new Set(VM_RECOVERY_WORDS);
const VM_KDF_HASHES = new Set(['SHA-256']);

// KDF parameters are versioned so older profiles keep unlocking with their
// original settings. Only these validated fields are ever passed to WebCrypto;
// a malformed or hostile stored object can never set an unbounded iteration
// count or an unsupported hash.
function vmValidKdfParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  const { version, iterations, hash } = params;
  if (!Number.isInteger(version) || version < 1 || version > 1000) return null;
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 5000000) return null;
  if (!VM_KDF_HASHES.has(hash)) return null;
  return { version, iterations, hash };
}

const VMCrypto = {
  legacyKdfParams() {
    return { version: 1, iterations: 100000, hash: 'SHA-256' };
  },

  currentKdfParams() {
    return { version: 2, iterations: 600000, hash: 'SHA-256' };
  },

  _normaliseKdfParams(params) {
    if (params == null) return this.legacyKdfParams();
    const valid = vmValidKdfParams(params);
    if (!valid) throw new Error('Invalid KDF parameters.');
    return valid;
  },

  async deriveKey(passphrase, salt, params) {
    const kdf = this._normaliseKdfParams(params);
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: new Uint8Array(salt), iterations: kdf.iterations, hash: kdf.hash },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      true, // extractable for sessionStorage (MVP); use false + keystore on mobile
      ['encrypt', 'decrypt']
    );
  },

  // Normalisation is shared by generation, validation and derivation so a
  // phrase copied with different casing or spacing still derives the same key.
  normalisePhrase(phrase) {
    return String(phrase == null ? '' : phrase).trim().toLowerCase().replace(/\s+/g, ' ');
  },

  recoveryWords(phrase) {
    const normalised = this.normalisePhrase(phrase);
    return normalised ? normalised.split(' ') : [];
  },

  isValidRecoveryPhrase(phrase) {
    const words = this.recoveryWords(phrase);
    return words.length === 24 && words.every((word) => VM_RECOVERY_SET.has(word));
  },

  generateRecoveryPhrase() {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    return Array.from(bytes, (byte) => VM_RECOVERY_WORDS[byte]).join(' ');
  },

  async deriveRecoveryKey(phrase, salt, params) {
    if (!this.isValidRecoveryPhrase(phrase)) {
      throw new Error('Recovery phrase must be 24 valid words.');
    }
    return this.deriveKey(this.normalisePhrase(phrase), new Uint8Array(salt), params);
  },

  _aesParams(payload, additionalData) {
    if (additionalData == null) return payload;
    if (typeof additionalData !== 'string') throw new Error('Additional data must be a string.');
    return Object.assign({}, payload, {
      additionalData: new TextEncoder().encode(additionalData),
    });
  },

  async encrypt(key, plaintext, additionalData) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const params = this._aesParams({ name: 'AES-GCM', iv }, additionalData);
    const ct = await crypto.subtle.encrypt(params, key, enc.encode(plaintext));
    return { iv: Array.from(iv), ct: Array.from(new Uint8Array(ct)) };
  },

  async decrypt(key, payload, additionalData) {
    const params = this._aesParams({ name: 'AES-GCM', iv: new Uint8Array(payload.iv) }, additionalData);
    const dec = await crypto.subtle.decrypt(
      params,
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
