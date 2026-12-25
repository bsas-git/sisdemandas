/* =========================================================================
 * SisDemandas — Núcleo de Segurança (sem dependência de DOM)
 * -------------------------------------------------------------------------
 * Módulo UMD: no navegador expõe `window.SisSecurity`; no Node exporta via
 * `module.exports` (usado pela suíte de testes em /tests).
 *
 * Conteúdo:
 *  - SHA-256 sobre bytes (implementação pura, usada como fallback e em testes)
 *  - PBKDF2-HMAC-SHA256 com sal por usuário (WebCrypto quando disponível,
 *    fallback puro para contextos não seguros, ex.: http:// em IP de rede)
 *  - Verificação de senha com suporte ao formato legado (SHA-256 sem sal)
 *    e sinalização de "rehash" para migração transparente no login
 *  - Comparação em tempo constante
 *  - Limitador de tentativas de login com bloqueio progressivo
 *  - Gerador de senha com CSPRNG
 *  - Escape de HTML, célula CSV segura e saneamento de IDs / data URLs
 * ========================================================================= */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SisSecurity = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const HASH_PREFIX = 'pbkdf2';
  const DEFAULT_ITERATIONS = 600000;
  const SALT_BYTES = 16;
  const KEY_BYTES = 32;
  const LEGACY_HEX_RE = /^[0-9a-f]{64}$/;
  const MODERN_RE = /^pbkdf2\$sha256\$(\d{4,7})\$([A-Za-z0-9+/=]{8,})\$([0-9a-f]{64})$/;

  const cryptoObj = (root && root.crypto) || (typeof globalThis !== 'undefined' ? globalThis.crypto : undefined);

  // -----------------------------------------------------------------------
  // Codificação
  // -----------------------------------------------------------------------
  function utf8(str) {
    return new TextEncoder().encode(String(str));
  }

  function toHex(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return out;
  }

  function toBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    if (typeof btoa === 'function') return btoa(bin);
    return Buffer.from(bin, 'binary').toString('base64');
  }

  function fromBase64(b64) {
    const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // -----------------------------------------------------------------------
  // SHA-256 sobre bytes (FIPS 180-4)
  // -----------------------------------------------------------------------
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Uint32Array(64);

  // Processa um bloco de 64 bytes (como 16 palavras) sobre o estado `h` (Int32Array/Array de 8).
  function compress(h, words16) {
    for (let i = 0; i < 16; i++) W[i] = words16[i];
    for (let i = 16; i < 64; i++) {
      const w15 = W[i - 15], w2 = W[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + W[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
  }

  function stateToBytes(h) {
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
      out[i * 4] = h[i] >>> 24; out[i * 4 + 1] = (h[i] >>> 16) & 255;
      out[i * 4 + 2] = (h[i] >>> 8) & 255; out[i * 4 + 3] = h[i] & 255;
    }
    return out;
  }

  function sha256Bytes(bytes, initState, prefixLen) {
    const h = initState ? Array.from(initState) : H0.slice();
    const totalLen = bytes.length + (prefixLen || 0);
    const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const bitLen = totalLen * 8;
    const dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
    dv.setUint32(padded.length - 4, bitLen >>> 0);
    const words = new Uint32Array(16);
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) words[i] = dv.getUint32(off + i * 4);
      compress(h, words);
    }
    return stateToBytes(h);
  }

  function sha256Hex(str) {
    return toHex(sha256Bytes(utf8(str)));
  }

  // -----------------------------------------------------------------------
  // PBKDF2-HMAC-SHA256 (implementação pura com estados HMAC pré-computados)
  // -----------------------------------------------------------------------
  function pbkdf2Pure(passBytes, salt, iterations, dkLen) {
    let key = passBytes;
    if (key.length > 64) key = sha256Bytes(key);
    const block = new Uint8Array(64);
    block.set(key);
    const ipadWords = new Uint32Array(16);
    const opadWords = new Uint32Array(16);
    const bdv = new DataView(block.buffer);
    for (let i = 0; i < 16; i++) {
      const w = bdv.getUint32(i * 4);
      ipadWords[i] = w ^ 0x36363636;
      opadWords[i] = w ^ 0x5c5c5c5c;
    }
    const innerState = H0.slice(); compress(innerState, ipadWords);
    const outerState = H0.slice(); compress(outerState, opadWords);

    // Bloco fixo de 32 bytes + padding para mensagens de 64+32 bytes (HMAC interno/externo)
    const msgWords = new Uint32Array(16);
    msgWords[8] = 0x80000000;
    msgWords[15] = (64 + 32) * 8;

    const hmac32 = (u /* Uint32Array(8) */) => {
      const h1 = innerState.slice();
      for (let i = 0; i < 8; i++) msgWords[i] = u[i];
      compress(h1, msgWords);
      const h2 = outerState.slice();
      for (let i = 0; i < 8; i++) msgWords[i] = h1[i];
      compress(h2, msgWords);
      return h2;
    };

    const blocks = Math.ceil(dkLen / 32);
    const out = new Uint8Array(blocks * 32);
    for (let bi = 1; bi <= blocks; bi++) {
      // U1 = HMAC(P, S || INT(i))
      const s = new Uint8Array(salt.length + 4);
      s.set(salt);
      s[salt.length] = bi >>> 24; s[salt.length + 1] = (bi >>> 16) & 255;
      s[salt.length + 2] = (bi >>> 8) & 255; s[salt.length + 3] = bi & 255;
      const inner = sha256Bytes(s, innerState, 64);
      const u1 = sha256Bytes(inner, outerState, 64);
      const udv = new DataView(u1.buffer);
      let u = new Uint32Array(8);
      for (let i = 0; i < 8; i++) u[i] = udv.getUint32(i * 4);
      const t = Uint32Array.from(u);
      for (let it = 1; it < iterations; it++) {
        const next = hmac32(u);
        for (let i = 0; i < 8; i++) { u[i] = next[i]; t[i] ^= next[i]; }
      }
      out.set(stateToBytes(t), (bi - 1) * 32);
    }
    return out.slice(0, dkLen);
  }

  function hasSubtle() {
    return Boolean(cryptoObj && cryptoObj.subtle && typeof cryptoObj.subtle.importKey === 'function');
  }

  async function pbkdf2(passBytes, salt, iterations, dkLen, options) {
    const forcePure = options && options.forcePure;
    if (!forcePure && hasSubtle()) {
      try {
        const key = await cryptoObj.subtle.importKey('raw', passBytes, 'PBKDF2', false, ['deriveBits']);
        const bits = await cryptoObj.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, dkLen * 8);
        return new Uint8Array(bits);
      } catch (e) {
        // segue para o fallback puro
      }
    }
    return pbkdf2Pure(passBytes, salt, iterations, dkLen);
  }

  // -----------------------------------------------------------------------
  // Aleatoriedade (CSPRNG)
  // -----------------------------------------------------------------------
  function randomBytes(n) {
    if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
      throw new Error('CSPRNG indisponível neste ambiente.');
    }
    const out = new Uint8Array(n);
    cryptoObj.getRandomValues(out);
    return out;
  }

  function randomInt(maxExclusive) {
    // Amostragem por rejeição para evitar viés de módulo
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
    const buf = new Uint32Array(1);
    while (true) {
      cryptoObj.getRandomValues(buf);
      if (buf[0] < limit) return buf[0] % maxExclusive;
    }
  }

  const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#';

  function generatePassword(len) {
    const size = Math.max(12, Number(len) || 14);
    let out = '';
    for (let i = 0; i < size; i++) out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
    return out;
  }

  // -----------------------------------------------------------------------
  // Hash / verificação de senha
  // -----------------------------------------------------------------------
  function constantTimeEqual(a, b) {
    const sa = String(a || '');
    const sb = String(b || '');
    let diff = sa.length ^ sb.length;
    const len = Math.max(sa.length, sb.length);
    for (let i = 0; i < len; i++) {
      diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
    }
    return diff === 0;
  }

  function parseStoredHash(stored) {
    const s = String(stored || '').trim();
    const m = MODERN_RE.exec(s);
    if (m) return { kind: 'pbkdf2', iterations: Number(m[1]), salt: m[2], hash: m[3] };
    const lower = s.toLowerCase();
    if (LEGACY_HEX_RE.test(lower)) return { kind: 'legacy', hash: lower };
    return { kind: 'invalid' };
  }

  function isValidStoredHash(stored) {
    return parseStoredHash(stored).kind !== 'invalid';
  }

  async function hashPassword(plain, options) {
    const iterations = (options && options.iterations) || DEFAULT_ITERATIONS;
    const salt = (options && options.salt) || randomBytes(SALT_BYTES);
    const dk = await pbkdf2(utf8(plain), salt, iterations, KEY_BYTES, options);
    return `${HASH_PREFIX}$sha256$${iterations}$${toBase64(salt)}$${toHex(dk)}`;
  }

  // Hash fictício para equalizar o tempo de resposta quando o login não existe
  let dummyHashPromise = null;
  function getDummyHash() {
    if (!dummyHashPromise) dummyHashPromise = hashPassword('sisdemandas-dummy-' + toHex(randomBytes(16)));
    return dummyHashPromise;
  }

  /**
   * Verifica a senha contra o hash armazenado.
   * Retorna { ok, needsRehash } — needsRehash=true quando o hash é legado
   * (SHA-256 sem sal) ou usa menos iterações que o padrão atual.
   */
  async function verifyPassword(plain, stored, options) {
    const parsed = parseStoredHash(stored);
    if (parsed.kind === 'invalid') {
      // Executa trabalho equivalente para não vazar a condição por tempo
      await verifyPassword(plain, await getDummyHash(), options);
      return { ok: false, needsRehash: false };
    }
    if (parsed.kind === 'legacy') {
      // Executa também um PBKDF2 fictício: contas legadas e inexistentes levam tempo equivalente
      const dummy = parseStoredHash(await getDummyHash());
      await pbkdf2(utf8(plain), fromBase64(dummy.salt), dummy.iterations, KEY_BYTES, options);
      const ok = constantTimeEqual(sha256Hex(String(plain)), parsed.hash);
      return { ok, needsRehash: ok };
    }
    const dk = await pbkdf2(utf8(plain), fromBase64(parsed.salt), parsed.iterations, KEY_BYTES, options);
    const ok = constantTimeEqual(toHex(dk), parsed.hash);
    const minIter = (options && options.iterations) || DEFAULT_ITERATIONS;
    return { ok, needsRehash: ok && parsed.iterations < minIter };
  }

  // -----------------------------------------------------------------------
  // Política de senha
  // -----------------------------------------------------------------------
  const PASSWORD_MIN_LENGTH = 10;
  const WEAK_PASSWORDS = ['123456', '12345678', '123456789', 'senha123', 'password', 'admin123', 'qwerty123', '11111111', '00000000'];

  function validatePasswordPolicy(plain, context) {
    const p = String(plain || '');
    const errors = [];
    if (p.length < PASSWORD_MIN_LENGTH) errors.push(`A senha deve conter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`);
    if (WEAK_PASSWORDS.includes(p.toLowerCase())) errors.push('Senha muito comum. Escolha outra.');
    const login = String((context && context.login) || '').toLowerCase();
    if (login && p.toLowerCase().includes(login)) errors.push('A senha não pode conter o login do usuário.');
    const cpfDigits = String((context && context.cpf) || '').replace(/\D+/g, '');
    if (cpfDigits.length >= 6 && p.replace(/\D+/g, '').includes(cpfDigits)) errors.push('A senha não pode conter o CPF.');
    return { ok: errors.length === 0, errors };
  }

  // -----------------------------------------------------------------------
  // Limitador de tentativas (bloqueio progressivo)
  // -----------------------------------------------------------------------
  function memoryStorage() {
    const m = new Map();
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  }

  function createLoginThrottle(opts) {
    const o = Object.assign({
      storage: null,
      storageKey: 'sisdemandas_login_throttle',
      maxAttempts: 5,
      baseLockMs: 30 * 1000,
      maxLockMs: 15 * 60 * 1000,
      windowMs: 15 * 60 * 1000,
      now: () => Date.now()
    }, opts || {});
    const storage = o.storage || memoryStorage();

    function readAll() {
      try {
        const parsed = JSON.parse(storage.getItem(o.storageKey) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch (e) {
        return {};
      }
    }
    function writeAll(all) {
      try { storage.setItem(o.storageKey, JSON.stringify(all)); } catch (e) { /* armazenamento indisponível */ }
    }
    const norm = key => String(key || '').trim().toLowerCase();

    return {
      check(key) {
        const rec = readAll()[norm(key)];
        const now = o.now();
        if (rec && rec.lockedUntil && rec.lockedUntil > now) {
          return { locked: true, retryInMs: rec.lockedUntil - now };
        }
        return { locked: false, retryInMs: 0 };
      },
      fail(key) {
        const all = readAll();
        const k = norm(key);
        const now = o.now();
        const rec = all[k] && (now - (all[k].lastFailAt || 0)) < o.windowMs ? all[k] : { count: 0, lockLevel: all[k]?.lockLevel || 0 };
        rec.count = (rec.count || 0) + 1;
        rec.lastFailAt = now;
        let lockedNow = false;
        if (rec.count >= o.maxAttempts) {
          const lockMs = Math.min(o.maxLockMs, o.baseLockMs * Math.pow(2, rec.lockLevel || 0));
          rec.lockedUntil = now + lockMs;
          rec.lockLevel = (rec.lockLevel || 0) + 1;
          rec.count = 0;
          lockedNow = true;
        }
        all[k] = rec;
        writeAll(all);
        return { lockedNow, remaining: lockedNow ? 0 : o.maxAttempts - rec.count, retryInMs: lockedNow ? rec.lockedUntil - now : 0 };
      },
      success(key) {
        const all = readAll();
        delete all[norm(key)];
        writeAll(all);
      },
      reset() { writeAll({}); }
    };
  }

  // -----------------------------------------------------------------------
  // Saída segura (HTML / CSV) e saneamento de entrada
  // -----------------------------------------------------------------------
  const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"'`]/g, ch => HTML_ESC[ch]);
  }

  function csvCell(value, sep) {
    const separator = sep || ';';
    let s = value === null || value === undefined ? '' : String(value);
    // Neutraliza injeção de fórmulas (Excel/LibreOffice): =, +, -, @, TAB, CR
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s;
    if (s.includes(separator) || s.includes('"') || /[\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function csvLine(values, sep) {
    return values.map(v => csvCell(v, sep)).join(sep || ';');
  }

  // IDs são interpolados em atributos onclick; só caracteres seguros são aceitos
  function sanitizeId(id) {
    const s = String(id === null || id === undefined ? '' : id);
    return s.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 120);
  }

  function sanitizeImageDataUrl(url) {
    const s = String(url || '');
    return /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '';
  }

  // Digest determinístico (hex maiúsculo) para trilhas de assinatura verificáveis
  function canonicalJson(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
    if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  }

  function signatureDigest(payload) {
    return 'SHA256-' + sha256Hex(canonicalJson(payload)).slice(0, 32).toUpperCase();
  }

  return {
    DEFAULT_ITERATIONS,
    PASSWORD_MIN_LENGTH,
    utf8,
    toHex,
    sha256Bytes,
    sha256Hex,
    pbkdf2,
    pbkdf2Pure,
    hasSubtle,
    randomBytes,
    generatePassword,
    constantTimeEqual,
    parseStoredHash,
    isValidStoredHash,
    hashPassword,
    verifyPassword,
    validatePasswordPolicy,
    createLoginThrottle,
    memoryStorage,
    escapeHtml,
    csvCell,
    csvLine,
    sanitizeId,
    sanitizeImageDataUrl,
    canonicalJson,
    signatureDigest
  };
});
