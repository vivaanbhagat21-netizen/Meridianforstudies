import test from "node:test";
import assert from "node:assert/strict";
import { decryptJson, encryptJson, hashPassword, verifyPassword } from "../electron/crypto.mjs";

test("hashPassword and verifyPassword validate matching passwords and reject wrong ones", () => {
  const { salt, hash } = hashPassword("correct-horse-battery-staple");
  assert.ok(salt.length >= 32);
  assert.ok(hash.length >= 64);
  assert.equal(verifyPassword("correct-horse-battery-staple", salt, hash), true);
  assert.equal(verifyPassword("wrong-password", salt, hash), false);
});

test("encryptJson and decryptJson round-trip payload and fail with wrong secret", () => {
  const payload = {
    credentials: [{ id: "c1", lms: "classroom", email: "student@school.edu", password: "secret" }]
  };
  const blob = encryptJson(payload, "master-pass-123");
  assert.equal(typeof blob, "string");
  const decrypted = decryptJson(blob, "master-pass-123");
  assert.deepEqual(decrypted, payload);

  assert.throws(() => {
    decryptJson(blob, "wrong-master-pass");
  });
});
