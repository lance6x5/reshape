/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check

/**
 * Joins byte chunks into one new Uint8Array.
 * @param {Uint8Array[]} chunks
 * @returns {Uint8Array}
 */
export function concat(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}
