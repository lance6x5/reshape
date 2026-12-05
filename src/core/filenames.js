/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// File names for downloads: safe on Windows, macOS and Linux, and unique
// within one batch.

const RESERVED_WINDOWS = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const MAX_STEM = 80;

/**
 * Removes the folder part and the extension, then makes what is left safe to use as a file name.
 * @param {string} name a file name as the user picked it
 * @returns {string}
 */
export function sanitizeStem(name) {
  let base = name.split(/[\\/]/).pop() ?? "";
  const dot = base.match(/^(.+)\.[^.]+$/);
  if (dot) base = dot[1];
  base = cleanText(base);
  if (base.length > MAX_STEM) base = base.slice(0, MAX_STEM).trim();
  if (!base) base = "image";
  if (RESERVED_WINDOWS.test(base)) base = `_${base}`;
  return base;
}

/**
 * A suffix the user types, such as "-small". Keeps only safe characters.
 * @param {string} suffix
 * @returns {string}
 */
export function cleanSuffix(suffix) {
  return cleanText(suffix).slice(0, 40);
}

/**
 * Replaces characters that file systems refuse, collapses spaces, and trims dots and spaces at the ends.
 * @param {string} text
 */
function cleanText(text) {
  return text
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
}

/**
 * @param {string} mime
 * @returns {string} extension without the dot
 */
export function extensionFor(mime) {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/png":
      return "png";
    case "application/pdf":
      return "pdf";
    default:
      return "bin";
  }
}

/**
 * The download name for one result: original stem, suffix, and the right extension.
 * Names already in `taken` get "-2", "-3" and so on. Comparison ignores case,
 * as Windows and macOS do. The chosen name is added to `taken`.
 * @param {string} sourceName
 * @param {string} mime output type
 * @param {{ suffix?: string, taken: Set<string> }} options
 * @returns {string}
 */
export function outputName(sourceName, mime, { suffix = "", taken }) {
  const stem = sanitizeStem(sourceName) + cleanSuffix(suffix);
  const ext = extensionFor(mime);
  let name = `${stem}.${ext}`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem}-${n}.${ext}`;
  taken.add(name.toLowerCase());
  return name;
}

/**
 * The name for a PDF made from images.
 * @param {string} name what the user typed
 */
export function pdfFileName(name) {
  return `${sanitizeStem(name || "images")}.pdf`;
}

/**
 * The name for a ZIP of results: "reshape-YYYY-MM-DD.zip" (local date).
 * @param {Date} [d]
 */
export function zipFileName(d = new Date()) {
  const p = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `reshape-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.zip`;
}
