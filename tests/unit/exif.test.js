/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { jpegOrientation, withoutOrientation, withOrientation } from "../../src/core/exif.js";

/** A JPEG-shaped byte run: start marker, a fake scan, end marker. */
const bareJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00, 0xff, 0xda, 0x00, 0x02, 0x12, 0x34, 0xff, 0xd9]);

test("reads the orientation that withOrientation wrote, for all eight values", () => {
  for (let o = 1; o <= 8; o++) {
    assert.equal(jpegOrientation(withOrientation(bareJpeg, o)), o);
  }
});

test("a file with no EXIF segment reads as normal orientation", () => {
  assert.equal(jpegOrientation(bareJpeg), 1);
});

test("not a JPEG at all reads as normal, and so does an empty file", () => {
  assert.equal(jpegOrientation(new Uint8Array(0)), 1);
  assert.equal(jpegOrientation(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])), 1);
});

test("reads big-endian TIFF headers too", () => {
  const payload = [
    0x45, 0x78, 0x69, 0x66, 0, 0, // Exif
    0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, // MM, 42, first IFD at 8
    0, 1, // one entry
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 8, 0, 0, // orientation 8, SHORT
    0, 0, 0, 0,
  ];
  const length = payload.length + 2;
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 0xff, ...payload, 0xff, 0xd9]);
  assert.equal(jpegOrientation(jpeg), 8);
});

test("an out-of-range value is treated as normal rather than guessed at", () => {
  assert.equal(jpegOrientation(withOrientation(bareJpeg, 9)), 1);
  assert.equal(jpegOrientation(withOrientation(bareJpeg, 0)), 1);
});

test("withOrientation keeps the picture data after the tag", () => {
  const tagged = withOrientation(bareJpeg, 6);
  assert.deepEqual(Array.from(tagged.subarray(tagged.length - bareJpeg.length + 2)), Array.from(bareJpeg.subarray(2)));
});

test("withoutOrientation sets the tag to normal and changes nothing else", () => {
  const tagged = withOrientation(bareJpeg, 6);
  const plain = withoutOrientation(tagged);
  assert.equal(plain.length, tagged.length);
  assert.equal(jpegOrientation(plain), 1);
  const differing = [];
  for (let i = 0; i < tagged.length; i++) if (tagged[i] !== plain[i]) differing.push(i);
  assert.equal(differing.length, 1, "only the low byte of the value differs (1 vs 6)");
  assert.equal(jpegOrientation(tagged), 6, "the original is not modified");
});

test("a file without an orientation tag is returned as an unchanged copy", () => {
  const copy = withoutOrientation(bareJpeg);
  assert.deepEqual(Array.from(copy), Array.from(bareJpeg));
  assert.notEqual(copy, bareJpeg, "a copy, not the same array");
});
