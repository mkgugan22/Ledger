import crypto from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const base32Encode = (buffer) => {
  let bits = 0, value = 0, output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
};
const base32Decode = (text) => {
  let bits = 0, value = 0; const bytes = [];
  for (const char of text.replace(/=+$/g, "").toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("Invalid MFA secret.");
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
};
const encryptionKey = () => {
  const raw = process.env.MFA_ENCRYPTION_KEY || "";
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("MFA_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
};

export function encryptMfaSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}
export function decryptMfaSecret(value) {
  const [iv, tag, encrypted] = String(value || "").split(".").map((part) => Buffer.from(part, "base64url"));
  if (!iv || !tag || !encrypted) throw new Error("Invalid encrypted MFA secret.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}
export function generateMfaSecret() {
  return base32Encode(crypto.randomBytes(20));
}
export function verifyTotp(secret, token, now = Date.now()) {
  if (!/^\d{6}$/.test(String(token || ""))) return false;
  const key = base32Decode(secret);
  const counter = Math.floor(now / 30000);
  for (let drift = -1; drift <= 1; drift += 1) {
    const buffer = Buffer.alloc(8);
    buffer.writeBigUInt64BE(BigInt(counter + drift));
    const digest = crypto.createHmac("sha1", key).update(buffer).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
    if (crypto.timingSafeEqual(Buffer.from(String(code).padStart(6, "0")), Buffer.from(String(token)))) return true;
  }
  return false;
}
export function createRecoveryCodes(count = 8) {
  const codes = Array.from({ length: count }, () => crypto.randomBytes(8).toString("hex").toUpperCase());
  return { codes, hashes: codes.map((code) => crypto.createHash("sha256").update(code).digest("hex")) };
}
export function hashRecoveryCode(code) {
  return crypto.createHash("sha256").update(String(code || "").replace(/\s/g, "").toUpperCase()).digest("hex");
}
