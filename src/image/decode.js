/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Turns a picked file into pixels. Browsers vary in how they treat EXIF
// orientation, so the bitmap is decoded as stored and the orientation is
// applied by Reshape (see core/geometry.js).
import { jpegOrientation, withoutOrientation } from "../core/exif.js";
import { sniffMime } from "../core/sniff.js";

/**
 * @typedef {object} Decoded
 * @property {ImageBitmap} bitmap the pixels as stored in the file
 * @property {number} width stored width
 * @property {number} height stored height
 * @property {number} orientation EXIF orientation, 1 to 8
 * @property {string} mime
 */

/**
 * @param {File} file
 * @returns {Promise<Decoded>}
 */
export async function decodeImage(file) {
  const head = new Uint8Array(await file.slice(0, 262144).arrayBuffer());
  const mime = sniffMime(head) || file.type;
  const orientation = mime === "image/jpeg" ? jpegOrientation(head) : 1;
  // Browsers disagree about EXIF orientation, so a JPEG is decoded from a copy whose
  // tag says "normal": the stored pixels come out the same everywhere, and turning is ours.
  let source = /** @type {Blob} */ (file);
  if (mime === "image/jpeg") {
    source = new Blob([/** @type {BlobPart} */ (withoutOrientation(new Uint8Array(await file.arrayBuffer())))], { type: "image/jpeg" });
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: "none" });
  } catch {
    const kind = mime ? mime.replace("image/", "").toUpperCase() : "this";
    throw new Error(`"${file.name}" can't be opened here (${kind} is not supported by this browser). Try JPEG, PNG or WebP.`);
  }
  return { bitmap, width: bitmap.width, height: bitmap.height, orientation, mime: mime || "image/png" };
}
