"use strict";
/**
 * Encrypted backup file format (v1).
 *
 *   "DSCBK1\n" | salt (16) | iv (12) | AES-256-GCM( gzip( NDJSON ) ) | tag (16)
 *
 * Key = HKDF-SHA256(secret, salt, "descall-db-backup-v1"), where `secret` is the
 * project's service role key: only someone who can already read the whole
 * database can open a backup, so the file can sit somewhere public (the repo's
 * workflow artifacts) without exposing anything. A rotated key needs the old
 * key to open older files.
 *
 * NDJSON lines: {"k":"meta",...} first, then {"k":"row","t":<table>,"r":<row>},
 * then {"k":"end","tables":{name:count},"rows":n}.
 */
const crypto = require("node:crypto");
const zlib = require("node:zlib");

const MAGIC = Buffer.from("DSCBK1\n", "utf8");
const INFO = Buffer.from("descall-db-backup-v1", "utf8");

function deriveKey(secret, salt) {
  if (!secret || String(secret).length < 16) throw new Error("backup secret missing");
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(String(secret), "utf8"), salt, INFO, 32));
}

/** Returns { input: Writable-like gzip stream to write NDJSON into, done: Promise<Buffer[]> } piping to `out`. */
function createEncryptor(secret, out) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(secret, salt), iv);
  const gzip = zlib.createGzip({ level: 6 });
  out.write(Buffer.concat([MAGIC, salt, iv]));
  gzip.pipe(cipher);
  cipher.on("data", (c) => out.write(c));
  const done = new Promise((resolve, reject) => {
    cipher.on("end", () => {
      out.write(cipher.getAuthTag());
      resolve();
    });
    cipher.on("error", reject);
    gzip.on("error", reject);
  });
  return { input: gzip, done };
}

/** Decrypts a whole file buffer and returns the NDJSON text. Throws on a wrong key or a damaged file. */
function decryptBuffer(secret, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < MAGIC.length + 16 + 12 + 16) throw new Error("not a backup file");
  if (!buf.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("not a backup file");
  let p = MAGIC.length;
  const salt = buf.subarray(p, p + 16); p += 16;
  const iv = buf.subarray(p, p + 12); p += 12;
  const tag = buf.subarray(buf.length - 16);
  const body = buf.subarray(p, buf.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(secret, salt), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(body), decipher.final()]);
  return zlib.gunzipSync(plain).toString("utf8");
}

module.exports = { MAGIC, deriveKey, createEncryptor, decryptBuffer };
