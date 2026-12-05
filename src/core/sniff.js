/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Works out an image's type from its first bytes, so a file with a missing or wrong name still opens.

/**
 * @param {Uint8Array} b
 * @param {number} start
 * @param {number} end
 */
function ascii(b, start, end) {
  let s = "";
  for (let i = start; i < end && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

/**
 * @param {Uint8Array} head the first 16 or more bytes of the file
 * @returns {string} a MIME type, or "" when it isn't a known image
 */
export function sniffMime(head) {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "image/png";
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WEBP") return "image/webp";
  if (ascii(head, 0, 3) === "GIF") return "image/gif";
  if (head[0] === 0x42 && head[1] === 0x4d) return "image/bmp";
  if (ascii(head, 4, 8) === "ftyp" && /avif/.test(ascii(head, 8, 16))) return "image/avif";
  return "";
}
