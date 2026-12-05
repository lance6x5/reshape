/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32 } from "../../src/core/crc32.js";

const bytes = (s) => new TextEncoder().encode(s);

test("CRC-32 matches the standard check value for '123456789'", () => {
  assert.equal(crc32(bytes("123456789")), 0xcbf43926);
});

test("CRC-32 of nothing is zero, and a running checksum equals the whole", () => {
  assert.equal(crc32(new Uint8Array(0)), 0);
  const whole = bytes("Reshape keeps everything on this device");
  const first = crc32(whole.subarray(0, 10));
  assert.equal(crc32(whole.subarray(10), first), crc32(whole));
});

test("CRC-32 changes when one bit changes", () => {
  const a = bytes("photo");
  const b = bytes("phote");
  assert.notEqual(crc32(a), crc32(b));
});
