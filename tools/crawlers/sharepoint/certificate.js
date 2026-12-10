// The SharePoint app's certificate for live discovery (discover.js): PEM text or a
// base64 PFX → the private key and the certificate's SHA-1 thumbprint, and the
// signed client assertion (RFC 7523) Entra ID accepts in place of a secret.
//
// Mirrors Import-SpoCertificate / New-SpoClientAssertion in
// SharePointCrawler.Functions.ps1. Node has no PKCS#12 reader, so a small one is
// below: it opens the PFX files Windows, .NET and OpenSSL write — PBES2
// (PBKDF2 + AES/3DES) and the PKCS#12 3DES scheme. RC2 (old exports) is refused
// with a hint, since OpenSSL 3 no longer has it by default.
import crypto from 'node:crypto';

const OID = {
  data: '1.2.840.113549.1.7.1',
  encryptedData: '1.2.840.113549.1.7.6',
  keyBag: '1.2.840.113549.1.12.10.1.1',
  shroudedKeyBag: '1.2.840.113549.1.12.10.1.2',
  certBag: '1.2.840.113549.1.12.10.1.3',
  pbes2: '1.2.840.113549.1.5.13',
  pbkdf2: '1.2.840.113549.1.5.12',
  pbeSha1TripleDes: '1.2.840.113549.1.12.1.3',
};
const PRF = { '1.2.840.113549.2.7': 'sha1', '1.2.840.113549.2.9': 'sha256', '1.2.840.113549.2.10': 'sha384', '1.2.840.113549.2.11': 'sha512' };
const CIPHER = {
  '2.16.840.1.101.3.4.1.2': ['aes-128-cbc', 16],
  '2.16.840.1.101.3.4.1.22': ['aes-192-cbc', 24],
  '2.16.840.1.101.3.4.1.42': ['aes-256-cbc', 32],
  '1.2.840.113549.3.7': ['des-ede3-cbc', 24],
};

// ─── DER ────────────────────────────────────────────────────────────────────
// One TLV at offset `pos` of `buf` → { tag, body, raw (the whole TLV), size }.
export function readTlv(buf, pos = 0) {
  if (pos + 2 > buf.length) throw new Error('truncated DER');
  const tag = buf[pos];
  let len = buf[pos + 1];
  let p = pos + 2;
  if (len === 0x80) throw new Error('indefinite-length (BER) PFX files are not supported');
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p++];
  }
  if (p + len > buf.length) throw new Error('truncated DER');
  return { tag, body: buf.subarray(p, p + len), raw: buf.subarray(pos, p + len), size: p + len - pos };
}

export function children(body) {
  const out = [];
  for (let p = 0; p < body.length;) {
    const t = readTlv(body, p);
    out.push(t);
    p += t.size;
  }
  return out;
}

export function decodeOid(body) {
  const parts = [Math.floor(body[0] / 40), body[0] % 40];
  let v = 0;
  for (let i = 1; i < body.length; i++) {
    v = v * 128 + (body[i] & 0x7f);
    if (!(body[i] & 0x80)) { parts.push(v); v = 0; }
  }
  return parts.join('.');
}

const toInt = (body) => body.reduce((n, b) => n * 256 + b, 0);
// An OCTET STRING, primitive or constructed (a chunked one is joined).
const octets = (t) => (t.tag === 0x24 || t.tag === 0xa0 ? Buffer.concat(children(t.body).map(octets)) : Buffer.from(t.body));

// ─── PKCS#12 decryption ─────────────────────────────────────────────────────
// RFC 7292 appendix B key derivation (SHA-1), used by the PKCS#12 3DES scheme.
export function pkcs12Kdf(password, salt, iterations, id, size) {
  const v = 64;
  const fill = (b) => { const n = b.length ? v * Math.ceil(b.length / v) : 0; const o = Buffer.alloc(n); for (let i = 0; i < n; i++) o[i] = b[i % b.length]; return o; };
  const pw = Buffer.from(`${password}\0`, 'utf16le').swap16();
  const I = Buffer.concat([fill(salt), fill(pw)]);
  const D = Buffer.alloc(v, id);
  const out = [];
  for (let got = 0; got < size; got += 20) {
    let A = crypto.createHash('sha1').update(D).update(I).digest();
    for (let i = 1; i < iterations; i++) A = crypto.createHash('sha1').update(A).digest();
    out.push(A);
    const B = fill(A);
    for (let j = 0; j < I.length; j += v) {
      let carry = 1;
      for (let k = v - 1; k >= 0; k--) { const s = I[j + k] + B[k] + carry; I[j + k] = s & 0xff; carry = s >> 8; }
    }
  }
  return Buffer.concat(out).subarray(0, size);
}

function pbes2Params(params) {
  const [kdf, enc] = children(params.body);
  const [kdfOid, kdfParams] = children(kdf.body);
  if (decodeOid(kdfOid.body) !== OID.pbkdf2) throw new Error('unsupported PBES2 key derivation');
  const [salt, iter, ...rest] = children(kdfParams.body);
  const prfSeq = rest.find((t) => t.tag === 0x30);
  const digest = prfSeq ? PRF[decodeOid(children(prfSeq.body)[0].body)] : 'sha1';
  const [encOid, iv] = children(enc.body);
  const cipher = CIPHER[decodeOid(encOid.body)];
  if (!digest || !cipher) throw new Error('unsupported PBES2 cipher');
  return { salt: Buffer.from(salt.body), iterations: toInt(iter.body), digest, cipher, iv: Buffer.from(iv.body) };
}

// Decrypt data protected by a password-based AlgorithmIdentifier.
export function pbeDecrypt(algorithm, data, password) {
  const [oidT, params] = children(algorithm.body);
  const oid = decodeOid(oidT.body);
  let name; let key; let iv;
  if (oid === OID.pbes2) {
    const p = pbes2Params(params);
    [name] = p.cipher;
    key = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), p.salt, p.iterations, p.cipher[1], p.digest);
    ({ iv } = p);
  } else if (oid === OID.pbeSha1TripleDes) {
    const [salt, iter] = children(params.body);
    name = 'des-ede3-cbc';
    key = pkcs12Kdf(password, salt.body, toInt(iter.body), 1, 24);
    iv = pkcs12Kdf(password, salt.body, toInt(iter.body), 2, 8);
  } else {
    throw new Error('the PFX uses an old encryption (RC2) that is no longer supported: export it again with AES, or paste the certificate as PEM');
  }
  try {
    const d = crypto.createDecipheriv(name, key, iv);
    return Buffer.concat([d.update(data), d.final()]);
  } catch {
    throw new Error('the certificate password is wrong');
  }
}

// ─── PFX ────────────────────────────────────────────────────────────────────
function readBag(bag, password, out) {
  const [oidT, value] = children(bag.body);
  const type = decodeOid(oidT.body);
  const inner = children(value.body)[0];
  if (type === OID.keyBag) out.keys.push(Buffer.from(inner.raw));
  if (type === OID.shroudedKeyBag) {
    const [alg, enc] = children(inner.body);
    out.keys.push(pbeDecrypt(alg, octets(enc), password));
  }
  if (type === OID.certBag) out.certs.push(octets(children(children(inner.body)[1].body)[0]));
}

function safeContents(contentInfo, password) {
  const [oidT, wrapped] = children(contentInfo.body);
  const type = decodeOid(oidT.body);
  const content = children(wrapped.body)[0];
  if (type === OID.data) return octets(content);
  if (type === OID.encryptedData) {
    const [, eci] = children(content.body);
    const [, alg, enc] = children(eci.body);
    return pbeDecrypt(alg, octets(enc), password);
  }
  throw new Error('unsupported PFX content');
}

/** A PFX (DER) → { keys: [PrivateKeyInfo DER], certs: [certificate DER] }. */
export function readPfx(der, password = '') {
  const [, authSafe] = children(readTlv(der).body);
  const [oidT, wrapped] = children(authSafe.body);
  if (decodeOid(oidT.body) !== OID.data) throw new Error('the PFX is signed, not password-protected; export it with a password');
  const out = { keys: [], certs: [] };
  for (const ci of children(readTlv(octets(children(wrapped.body)[0])).body)) {
    for (const bag of children(readTlv(safeContents(ci, password)).body)) readBag(bag, password, out);
  }
  return out;
}

// ─── Certificate + key ──────────────────────────────────────────────────────
// The certificate's SHA-1 thumbprint (what Windows and Entra ID show, and what x5t carries):
// an identifier the protocol fixes, not a signature or a password hash.
function thumbprintOf(der) {
  try { return Buffer.from(new crypto.X509Certificate(der).fingerprint.replace(/:/g, ''), 'hex'); } catch { throw new Error('the certificate could not be read'); }
}

const spki = (key) => crypto.createPublicKey(key).export({ type: 'spki', format: 'der' });

// The certificate that belongs to the key (a PEM or PFX may carry its chain too).
function pickCertificate(certs, key) {
  if (certs.length === 1) return certs[0];
  const want = spki(key);
  return certs.find((c) => {
    try { return new crypto.X509Certificate(c).publicKey.export({ type: 'spki', format: 'der' }).equals(want); } catch { return false; }
  }) || certs[0];
}

function pemBlocks(text, label) {
  const re = new RegExp(`-----BEGIN ${label}-----([\\s\\S]+?)-----END ${label}-----`, 'g');
  return [...text.matchAll(re)].map((m) => Buffer.from(m[1].replace(/\s+/g, ''), 'base64'));
}

/**
 * The vaulted certificate (PEM with its key, or base64 PFX) → { key: KeyObject, thumbprint: Buffer (SHA-1) }.
 * Throws a message fit for the wizard.
 */
export function loadCertificate(text, password = '') {
  const t = String(text || '').trim();
  if (!t) throw new Error('no certificate');
  let key; let certs;
  if (t.includes('-----BEGIN')) {
    const keyPem = t.match(/-----BEGIN (?:RSA |ENCRYPTED )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA |ENCRYPTED )?PRIVATE KEY-----/);
    certs = pemBlocks(t, 'CERTIFICATE');
    if (!keyPem || !certs.length) throw new Error('the PEM text must hold both the CERTIFICATE and its PRIVATE KEY');
    try { key = crypto.createPrivateKey({ key: keyPem[0], passphrase: password || undefined }); } catch { throw new Error('the private key could not be read (wrong password?)'); }
  } else {
    const pfx = readPfx(Buffer.from(t.replace(/\s+/g, ''), 'base64'), password);
    if (!pfx.keys.length) throw new Error('the PFX holds no private key');
    if (!pfx.certs.length) throw new Error('the PFX holds no certificate');
    key = crypto.createPrivateKey({ key: pfx.keys[0], format: 'der', type: 'pkcs8' });
    ({ certs } = pfx);
  }
  return { key, thumbprint: thumbprintOf(pickCertificate(certs, key)) };
}

const b64url = (b) => Buffer.from(b).toString('base64url');

/** RS256 client assertion for the token endpoint — the same claims as New-SpoClientAssertion. */
export function clientAssertion({ key, thumbprint }, clientId, tokenEndpoint, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const header = { alg: 'RS256', typ: 'JWT', x5t: b64url(thumbprint) };
  const claims = { aud: tokenEndpoint, iss: clientId, sub: clientId, jti: crypto.randomUUID(), nbf: iat, iat, exp: iat + 600 };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  return `${unsigned}.${b64url(crypto.sign('sha256', Buffer.from(unsigned), key))}`;
}
