/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Checks the bytes of a store-only ZIP: signatures, offsets, sizes and CRCs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildZip, dosDateTime, readZip } from "../../src/core/zip.js";
import { crc32 } from "../../src/core/crc32.js";

const enc = new TextEncoder();
const view = (/** @type {Uint8Array} */ b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

test("writes local headers, a central directory and an end record, in that order", () => {
  const data = enc.encode("hello");
  const zip = buildZip([{ name: "a.txt", data }], { modified: new Date(2026, 11, 4, 10, 30, 14) });
  const v = view(zip);
  assert.equal(v.getUint32(0, true), 0x04034b50, "local file header signature");
  assert.equal(v.getUint16(8, true), 0, "stored, not deflated");
  assert.equal(v.getUint32(14, true), crc32(data), "CRC-32 in the local header");
  assert.equal(v.getUint32(18, true), 5, "compressed size");
  assert.equal(v.getUint32(22, true), 5, "uncompressed size");
  assert.equal(v.getUint16(26, true), 5, "name length");
  assert.equal(new TextDecoder().decode(zip.subarray(30, 35)), "a.txt", "name follows the header");
  assert.deepEqual(Array.from(zip.subarray(35, 40)), Array.from(data), "data follows the name");

  const cdAt = 30 + 5 + 5; // local header + name + data
  assert.equal(v.getUint32(cdAt, true), 0x02014b50, "central directory signature");
  assert.equal(v.getUint32(cdAt + 42, true), 0, "central entry points at offset 0");

  const eocd = zip.length - 22;
  assert.equal(v.getUint32(eocd, true), 0x06054b50, "end of central directory signature");
  assert.equal(v.getUint16(eocd + 10, true), 1, "one entry");
  assert.equal(v.getUint32(eocd + 12, true), 46 + 5, "central directory size");
  assert.equal(v.getUint32(eocd + 16, true), cdAt, "central directory offset");
});

test("round-trips several files, including UTF-8 names, and every CRC checks out", () => {
  const files = [
    { name: "photo-reshaped.jpg", data: Uint8Array.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]) },
    { name: "café 1.png", data: enc.encode("pixels") },
    { name: "empty.webp", data: new Uint8Array(0) },
  ];
  const back = readZip(buildZip(files));
  assert.deepEqual(back.map((f) => f.name), files.map((f) => f.name));
  for (let i = 0; i < files.length; i++) {
    assert.deepEqual(Array.from(back[i].data), Array.from(files[i].data));
    assert.equal(back[i].crcOk, true);
  }
});

test("a changed byte is caught by the CRC", () => {
  const zip = buildZip([{ name: "x.bin", data: enc.encode("abcdef") }]);
  zip[30 + 5 + 2] ^= 0x01; // flip one bit inside the data
  assert.equal(readZip(zip)[0].crcOk, false);
});

test("an empty archive is still a valid archive", () => {
  const zip = buildZip([]);
  assert.equal(zip.length, 22);
  assert.deepEqual(readZip(zip), []);
});

test("refuses duplicate names, since two files would fight over one name", () => {
  assert.throws(() => buildZip([{ name: "a.jpg", data: new Uint8Array(1) }, { name: "a.jpg", data: new Uint8Array(2) }]), /Duplicate/);
});

test("DOS date and time fields follow the local clock", () => {
  const { time, date } = dosDateTime(new Date(2026, 0, 2, 3, 4, 6));
  assert.equal(time, (3 << 11) | (4 << 5) | 3);
  assert.equal(date, ((2026 - 1980) << 9) | (1 << 5) | 2);
});
