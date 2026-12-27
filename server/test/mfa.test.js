import { afterEach, describe, expect, it } from "vitest";
import {
  createRecoveryCodes, decryptMfaSecret, encryptMfaSecret, generateMfaSecret,
  hashRecoveryCode, verifyTotp,
} from "../src/services/mfa.js";

afterEach(() => { delete process.env.MFA_ENCRYPTION_KEY; });

describe("MFA cryptographic primitives", () => {
  it("encrypts secrets with authenticated encryption", () => {
    process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("hex");
    const secret = generateMfaSecret();
    const encrypted = encryptMfaSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptMfaSecret(encrypted)).toBe(secret);
    expect(() => decryptMfaSecret(encrypted.slice(0, -2) + "xx")).toThrow();
  });

  it("validates RFC 6238 six-digit TOTP values within a one-step drift window", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(verifyTotp(secret, "287082", 59000)).toBe(true);
    expect(verifyTotp(secret, "000000", 59000)).toBe(false);
  });

  it("creates one-time recovery code hashes without storing plaintext", () => {
    const { codes, hashes } = createRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(hashes).toHaveLength(8);
    expect(hashes[0]).toBe(hashRecoveryCode(codes[0]));
    expect(hashes).not.toContain(codes[0]);
  });
});
