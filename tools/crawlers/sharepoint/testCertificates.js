// Test helpers (not used at runtime): a throwaway RSA key with a self-signed
// certificate, as PEM or wrapped in a PFX the way Windows / OpenSSL write one.
// Built here, at test time, so no private key is ever committed.
import crypto from 'node:crypto';
import { pkcs12Kdf } from './certificate.js';

function derLen(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
export const der = (tag, ...parts) => {
  const body = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
  return Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
};
const seq = (...p) => der(0x30, ...p);
const ctx0 = (...p) => der(0xa0, ...p);
const octet = (b) => der(0x04, b);
const int = (n) => der(0x02, Buffer.from([n]));
const NULL = Buffer.from([0x05, 0x00]);
export function oid(s) {
  const [a, b, ...rest] = s.split('.').map(Number);
  const bytes = [40 * a + b];
  for (const n of rest) {
    const chunk = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) chunk.unshift(0x80 | (v & 0x7f));
    bytes.push(...chunk);
  }
  return der(0x06, Buffer.from(bytes));
}

/** A fresh RSA key and a self-signed certificate for it → { key, certDer, certPem, keyPem }. */
export function makeCertificate(cn = 'discover-test') {
  const { privateKey: key, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sigAlg = seq(oid('1.2.840.113549.1.1.11'), NULL);
  const name = seq(der(0x31, seq(oid('2.5.4.3'), der(0x0c, cn))));
  const tbs = seq(der(0xa0, int(2)), int(1), sigAlg, name, seq(der(0x17, '250101000000Z'), der(0x17, '351231000000Z')), name,
    publicKey.export({ type: 'spki', format: 'der' }));
  const certDer = seq(tbs, sigAlg, der(0x03, Buffer.from([0]), crypto.sign('sha256', tbs, key)));
  const certPem = `-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END CERTIFICATE-----`;
  return { key, certDer, certPem, keyPem: key.export({ type: 'pkcs8', format: 'pem' }) };
}

function encrypt(scheme, plain, password) {
  const salt = crypto.randomBytes(8);
  if (scheme === 'aes') {
    const iv = crypto.randomBytes(16);
    const k = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, 100, 32, 'sha256');
    const c = crypto.createCipheriv('aes-256-cbc', k, iv);
    const alg = seq(oid('1.2.840.113549.1.5.13'), seq(
      seq(oid('1.2.840.113549.1.5.12'), seq(octet(salt), int(100), seq(oid('1.2.840.113549.2.9'), NULL))),
      seq(oid('2.16.840.1.101.3.4.1.42'), octet(iv))));
    return { alg, data: Buffer.concat([c.update(plain), c.final()]) };
  }
  if (scheme === '3des') {
    const c = crypto.createCipheriv('des-ede3-cbc', pkcs12Kdf(password, salt, 50, 1, 24), pkcs12Kdf(password, salt, 50, 2, 8));
    return { alg: seq(oid('1.2.840.113549.1.12.1.3'), seq(octet(salt), int(50))), data: Buffer.concat([c.update(plain), c.final()]) };
  }
  // RC2-40: not readable any more; only the algorithm matters to the reader.
  return { alg: seq(oid('1.2.840.113549.1.12.1.6'), seq(octet(salt), int(50))), data: Buffer.alloc(16) };
}

/** A base64 PFX: scheme 'aes' (PBES2), '3des' (PKCS#12), 'rc2' or 'none' (unencrypted bags). */
export function makePfx({ key, certs, password = 'pw', scheme = 'aes' }) {
  const pkcs8 = key.export({ type: 'pkcs8', format: 'der' });
  let keyBag;
  if (scheme === 'none') keyBag = seq(oid('1.2.840.113549.1.12.10.1.1'), ctx0(pkcs8));
  else {
    const e = encrypt(scheme, pkcs8, password);
    keyBag = seq(oid('1.2.840.113549.1.12.10.1.2'), ctx0(seq(e.alg, octet(e.data))));
  }
  const certBags = seq(...certs.map((c) => seq(oid('1.2.840.113549.1.12.10.1.3'), ctx0(seq(oid('1.2.840.113549.1.9.22.1'), ctx0(octet(c)))))));
  let certCi;
  if (scheme === 'none') certCi = seq(oid('1.2.840.113549.1.7.1'), ctx0(octet(certBags)));
  else {
    const e = encrypt(scheme, certBags, password);
    certCi = seq(oid('1.2.840.113549.1.7.6'), ctx0(seq(int(0), seq(oid('1.2.840.113549.1.7.1'), e.alg, der(0x80, e.data)))));
  }
  const keyCi = seq(oid('1.2.840.113549.1.7.1'), ctx0(octet(seq(keyBag))));
  return seq(int(3), seq(oid('1.2.840.113549.1.7.1'), ctx0(octet(seq(certCi, keyCi))))).toString('base64');
}
