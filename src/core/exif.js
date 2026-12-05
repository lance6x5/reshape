/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Reads the EXIF orientation tag (1 to 8) from a JPEG's header. Browsers
// disagree about applying it, so Reshape first makes a copy of the file whose
// tag says 1 (withoutOrientation), decodes the stored pixels, and then applies
// the real orientation itself (core/geometry.js). Every browser agrees.

/** @typedef {{ at: number, little: boolean, value: number }} OrientationTag */

/**
 * @param {Uint8Array} bytes the start of the file is enough (APP1 comes first).
 * @returns {number} 1 (normal) when there is no usable tag.
 */
export function jpegOrientation(bytes) {
  return locateOrientation(bytes)?.value ?? 1;
}

/**
 * Finds the orientation tag's value in a JPEG's header.
 * @param {Uint8Array} bytes
 * @returns {OrientationTag | null} where the value's two bytes are, and what they say
 */
export function locateOrientation(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // standalone markers have no length
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null; // start of scan or end of image
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xe1 && length >= 14 && isExifHeader(bytes, i + 4)) {
      return locateTiffOrientation(bytes, i + 4 + 6, Math.min(bytes.length, i + 2 + length));
    }
    i += 2 + length;
  }
  return null;
}

/**
 * The file as it is, but with its orientation tag set to 1 (normal). Browsers
 * then draw the stored pixels whether or not they honour EXIF. The length is unchanged.
 * @param {Uint8Array} bytes
 * @returns {Uint8Array}
 */
export function withoutOrientation(bytes) {
  const copy = bytes.slice();
  const tag = locateOrientation(bytes);
  if (tag) {
    copy[tag.at] = tag.little ? 1 : 0;
    copy[tag.at + 1] = tag.little ? 0 : 1;
  }
  return copy;
}

/**
 * The six bytes "Exif" followed by two zeros.
 * @param {Uint8Array} b
 * @param {number} p
 */
function isExifHeader(b, p) {
  return b[p] === 0x45 && b[p + 1] === 0x78 && b[p + 2] === 0x69 && b[p + 3] === 0x66 && b[p + 4] === 0 && b[p + 5] === 0;
}

/**
 * @param {Uint8Array} b
 * @param {number} tiff offset of the TIFF header (its byte order mark)
 * @param {number} end
 * @returns {OrientationTag | null}
 */
function locateTiffOrientation(b, tiff, end) {
  if (tiff + 8 > end) return null;
  const little = b[tiff] === 0x49 && b[tiff + 1] === 0x49;
  const big = b[tiff] === 0x4d && b[tiff + 1] === 0x4d;
  if (!little && !big) return null;
  /** @param {number} p */
  const u16 = (p) => (little ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]);
  /** @param {number} p */
  const u32 = (p) =>
    little
      ? (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0
      : ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
  if (u16(tiff + 2) !== 42) return null;
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return null;
  const count = u16(ifd);
  for (let k = 0; k < count; k++) {
    const entry = ifd + 2 + k * 12;
    if (entry + 12 > end) break;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return { at: entry + 8, little, value: value >= 1 && value <= 8 ? value : 1 };
    }
  }
  return null;
}

/**
 * A copy of a JPEG with an EXIF orientation tag added right after the start
 * marker. Used to make the sample photo that arrives rotated, as phones save them.
 * @param {Uint8Array} jpeg
 * @param {number} orientation 1 to 8
 * @returns {Uint8Array}
 */
export function withOrientation(jpeg, orientation) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("Not a JPEG.");
  const payload = [
    0x45, 0x78, 0x69, 0x66, 0, 0, // "Exif", two zeros
    0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, // little-endian TIFF header, first IFD at offset 8
    1, 0, // one entry
    0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, // tag 0x0112, SHORT, count 1, value
    0, 0, 0, 0, // no next IFD
  ];
  const length = payload.length + 2;
  const segment = new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff, ...payload]);
  const out = new Uint8Array(jpeg.length + segment.length);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(segment, 2);
  out.set(jpeg.subarray(2), 2 + segment.length);
  return out;
}
