/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// A store-only ZIP writer (no compression: JPEG, WebP and PNG are already
// compressed), plus a reader that the tests use to check what was written.
import { concat } from "./bytes.js";
import { crc32 } from "./crc32.js";

/** @typedef {{ name: string, data: Uint8Array, modified?: Date }} ZipInput */
/** @typedef {{ name: string, data: Uint8Array, crcOk: boolean }} ZipOutput */

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const END_SIG = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const VERSION = 20;
const MAX_ENTRIES = 0xffff;
const MAX_BYTES = 0xffffffff;

/**
 * MS-DOS date and time fields used by ZIP headers (local time).
 * @param {Date} d
 */
export function dosDateTime(d) {
  const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * Builds a ZIP archive in memory. Names must be unique; no folders are used.
 * @param {ZipInput[]} entries
 * @param {{ modified?: Date }} [options]
 * @returns {Uint8Array}
 */
export function buildZip(entries, { modified = new Date() } = {}) {
  if (entries.length > MAX_ENTRIES) throw new RangeError("Too many files for one ZIP (the limit is 65,535).");
  const { time, date } = dosDateTime(modified);
  /** @type {Uint8Array[]} */
  const pieces = [];
  /** @type {Uint8Array[]} */
  const central = [];
  const names = new Set();
  let offset = 0;
  let centralSize = 0;
  for (const entry of entries) {
    if (names.has(entry.name)) throw new Error(`Duplicate name in ZIP: ${entry.name}`);
    names.add(entry.name);
    const name = encoder.encode(entry.name);
    if (name.length > 0xffff) throw new RangeError("A file name is too long for ZIP.");
    const size = entry.data.length;
    if (offset + 30 + name.length + size > MAX_BYTES) throw new RangeError("The ZIP would be over 4 GB; download in smaller batches.");
    const crc = crc32(entry.data);

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, LOCAL_SIG, true);
    lv.setUint16(4, VERSION, true);
    lv.setUint16(6, FLAG_UTF8, true);
    lv.setUint16(8, 0, true); // method 0: stored
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    pieces.push(local, entry.data);

    const header = new Uint8Array(46 + name.length);
    const cv = new DataView(header.buffer);
    cv.setUint32(0, CENTRAL_SIG, true);
    cv.setUint16(4, VERSION, true); // made by
    cv.setUint16(6, VERSION, true); // needed to extract
    cv.setUint16(8, FLAG_UTF8, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    // Bytes 30 to 41 (extra field, comment, disk, attributes) stay zero.
    cv.setUint32(42, offset, true);
    header.set(name, 46);
    central.push(header);
    centralSize += header.length;
    offset += local.length + size;
  }
  if (offset + centralSize + 22 > MAX_BYTES) throw new RangeError("The ZIP would be over 4 GB; download in smaller batches.");

  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, END_SIG, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  return concat([...pieces, ...central, end]);
}

/**
 * Reads a ZIP whose entries are stored (uncompressed), as buildZip writes them.
 * @param {Uint8Array} zip
 * @returns {ZipOutput[]}
 */
export function readZip(zip) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = -1;
  for (let i = zip.length - 22; i >= 0 && i >= zip.length - 22 - 0xffff; i--) {
    if (view.getUint32(i, true) === END_SIG) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Not a ZIP file: no end record.");
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  /** @type {ZipOutput[]} */
  const out = [];
  for (let k = 0; k < count; k++) {
    if (view.getUint32(p, true) !== CENTRAL_SIG) throw new Error("Bad central directory entry.");
    const method = view.getUint16(p + 10, true);
    if (method !== 0) throw new Error("Only stored (uncompressed) entries are supported.");
    const crc = view.getUint32(p + 16, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localAt = view.getUint32(p + 42, true);
    const name = decoder.decode(zip.subarray(p + 46, p + 46 + nameLen));
    if (view.getUint32(localAt, true) !== LOCAL_SIG) throw new Error(`Bad local header for ${name}.`);
    const start = localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true);
    const data = zip.subarray(start, start + size);
    out.push({ name, data, crcOk: crc32(data) === crc });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
