// Lock build/data.json into docs/data.enc with the dashboard password.
//
// How it works:
// - The data is compressed (gzip), then encrypted with AES-256-GCM.
// - The key comes from the password via PBKDF2-SHA256 with 600,000 rounds,
//   so every password guess is slow. A fresh random salt and IV are used each build.
// - Only Node's built-in crypto is used. No outside packages.
//
// Usage: DASHBOARD_PASSWORD=... node scripts/encrypt.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { randomBytes, pbkdf2Sync, createCipheriv, createDecipheriv } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "build", "data.json");
const OUT = process.env.ENC_OUT || join(ROOT, "docs", "data.enc"); // ENC_OUT: for local test copies only
const ITERATIONS = 600_000;

const password = process.env.DASHBOARD_PASSWORD || "";
if (password.length < 10) { // Dhan chose a 10-character password (Dec 6); longer is safer
  console.error("STOP: DASHBOARD_PASSWORD is missing or shorter than 10 characters (set it in .env.local).");
  process.exit(1);
}

const plain = readFileSync(SRC);
const packed = gzipSync(plain, { level: 9 });

const salt = randomBytes(16);
const iv = randomBytes(12);
const key = pbkdf2Sync(password, salt, ITERATIONS, 32, "sha256");
const cipher = createCipheriv("aes-256-gcm", key, iv);
const body = Buffer.concat([cipher.update(packed), cipher.final()]);
const tag = cipher.getAuthTag();
const ct = Buffer.concat([body, tag]); // WebCrypto expects the tag on the end

const payload = {
  v: 1,
  kdf: "PBKDF2-SHA256",
  iter: ITERATIONS,
  cipher: "AES-256-GCM",
  salt: salt.toString("base64"),
  iv: iv.toString("base64"),
  ct: ct.toString("base64"),
};
writeFileSync(OUT, JSON.stringify(payload));

// Round-trip check: unlock it again and compare.
const d = createDecipheriv("aes-256-gcm", key, iv);
d.setAuthTag(tag);
const back = gunzipSync(Buffer.concat([d.update(body), d.final()]));
if (!back.equals(plain)) {
  console.error("STOP: round-trip check failed.");
  process.exit(1);
}

const kb = (n) => `${Math.round(n / 1024).toLocaleString()} KB`;
console.log(`Locked ${kb(plain.length)} of data -> ${OUT === join(ROOT, "docs", "data.enc") ? "docs/data.enc" : OUT} (${kb(JSON.stringify(payload).length)}). Round-trip OK.`);
