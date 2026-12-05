/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// A small PDF writer for "images to PDF": one page per JPEG, each image drawn
// with DCTDecode (the JPEG bytes are copied in unchanged). The file has a
// header, numbered objects, a cross-reference table with byte offsets, a
// trailer and %%EOF, in the order PDF readers expect.
import { concat } from "./bytes.js";

/** @typedef {'a4' | 'letter' | 'fit'} PageMode */
/** @typedef {{ jpeg: Uint8Array, width: number, height: number }} PdfImage */
/** @typedef {{ pageW: number, pageH: number, x: number, y: number, w: number, h: number }} PageLayout */

export const MARGIN_PT = 36;
export const MAX_PAGE_PT = 14400; // the largest page size PDF readers accept reliably (200 inches)
const SIZES_PT = /** @type {Record<'a4' | 'letter', [number, number]>} */ ({
  a4: [595.28, 841.89],
  letter: [612, 792],
});

const encoder = new TextEncoder();
const HEADER = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]);

/** @param {number} n */
const num = (n) => n.toFixed(2);

/**
 * Where an image goes on its page, in PDF points (72 per inch).
 * A4 and Letter pages keep a margin and use landscape for landscape images.
 * "fit" makes the page the image's size at 96 pixels per inch, reduced only if it
 * would exceed MAX_PAGE_PT.
 * @param {number} imgW
 * @param {number} imgH
 * @param {PageMode} mode
 * @returns {PageLayout}
 */
export function pageLayout(imgW, imgH, mode) {
  if (mode === "fit") {
    const k = Math.min(0.75, MAX_PAGE_PT / Math.max(imgW, imgH));
    const w = imgW * k;
    const h = imgH * k;
    return { pageW: w, pageH: h, x: 0, y: 0, w, h };
  }
  const [short, long] = SIZES_PT[mode];
  const landscape = imgW > imgH;
  const pageW = landscape ? long : short;
  const pageH = landscape ? short : long;
  const scale = Math.min((pageW - 2 * MARGIN_PT) / imgW, (pageH - 2 * MARGIN_PT) / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return { pageW, pageH, x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
}

/**
 * @param {string} head text before the binary data
 * @param {Uint8Array} data
 * @param {string} tail text after the binary data
 */
function streamObject(head, data, tail) {
  return concat([encoder.encode(head), data, encoder.encode(tail)]);
}

/** UTF-16BE hex string, so any title works. @param {string} s */
function textString(s) {
  let hex = "FEFF";
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, "0");
  return `<${hex.toUpperCase()}>`;
}

/** @param {Date} d PDF date, UTC: D:YYYYMMDDHHMMSSZ */
function pdfDate(d) {
  const p = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

/**
 * @param {PdfImage[]} images at least one; each JPEG is embedded as it is
 * @param {{ mode: PageMode, title?: string, date?: Date }} options
 * @returns {Uint8Array}
 */
export function buildPdf(images, { mode, title = "", date = new Date() }) {
  if (images.length === 0) throw new Error("A PDF needs at least one image.");
  // Object numbers: 1 catalog, 2 page tree, 3 info, then 3 per page:
  // page, content stream, image XObject.
  const count = images.length;
  const last = 3 + count * 3;
  /** @type {(Uint8Array | undefined)[]} */
  const objects = new Array(last + 1);
  /** @type {string[]} */
  const kids = [];

  images.forEach((img, i) => {
    const page = 4 + i * 3;
    const content = page + 1;
    const image = page + 2;
    const L = pageLayout(img.width, img.height, mode);
    const drawing = `q ${num(L.w)} 0 0 ${num(L.h)} ${num(L.x)} ${num(L.y)} cm /Im0 Do Q\n`;
    kids.push(`${page} 0 R`);
    objects[page] = encoder.encode(
      `${page} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(L.pageW)} ${num(L.pageH)}] ` +
        `/Resources << /XObject << /Im0 ${image} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${content} 0 R >>\nendobj\n`,
    );
    objects[content] = streamObject(
      `${content} 0 obj\n<< /Length ${drawing.length} >>\nstream\n`,
      encoder.encode(drawing),
      "\nendstream\nendobj\n",
    );
    objects[image] = streamObject(
      `${image} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.length} >>\nstream\n`,
      img.jpeg,
      "\nendstream\nendobj\n",
    );
  });

  objects[1] = encoder.encode("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects[2] = encoder.encode(`2 0 obj\n<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${count} >>\nendobj\n`);
  const info = [`/Producer (Reshape, Silverlight DevTech)`, `/CreationDate (${pdfDate(date)})`];
  if (title) info.push(`/Title ${textString(title)}`);
  objects[3] = encoder.encode(`3 0 obj\n<< ${info.join(" ")} >>\nendobj\n`);

  /** @type {Uint8Array[]} */
  const parts = [HEADER];
  /** @type {number[]} */
  const offsets = [];
  let position = HEADER.length;
  for (let n = 1; n <= last; n++) {
    const body = objects[n];
    if (!body) throw new Error(`PDF object ${n} is missing.`);
    offsets[n] = position;
    parts.push(body);
    position += body.length;
  }

  let xref = `xref\n0 ${last + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= last; n++) xref += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${last + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${position}\n%%EOF\n`;
  parts.push(encoder.encode(xref));
  return concat(parts);
}
