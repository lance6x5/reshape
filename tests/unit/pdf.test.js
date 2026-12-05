/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Reads the PDF back the way a viewer would: header, cross-reference table
// offsets, trailer, catalog, page tree, pages and image streams.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPdf, MAX_PAGE_PT, pageLayout } from "../../src/core/pdf.js";

/** A stand-in JPEG: the writer copies the bytes and doesn't decode them. */
/** @param {number} n */
const fakeJpeg = (n) => Uint8Array.from({ length: n }, (_, i) => (i === 0 ? 0xff : i === 1 ? 0xd8 : i % 251));

/** @param {Uint8Array} pdf */
const text = (pdf) => Buffer.from(pdf).toString("latin1");

/** Reads the xref table and checks every offset lands on "N 0 obj". */
function checkStructure(pdf) {
  const s = text(pdf);
  assert.ok(s.startsWith("%PDF-1.4\n"), "header");
  assert.ok(s.endsWith("%%EOF\n"), "ends with %%EOF");
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)?.[1]);
  assert.equal(s.slice(startxref, startxref + 5), "xref\n", "startxref points at the xref keyword");

  const head = /xref\n0 (\d+)\n/.exec(s.slice(startxref));
  assert.ok(head, "xref subsection header");
  const count = Number(head[1]);
  const first = startxref + head[0].length;
  const entries = [];
  for (let i = 0; i < count; i++) {
    const entry = s.slice(first + i * 20, first + i * 20 + 20);
    assert.match(entry, /^\d{10} \d{5} [nf] \n$/, `entry ${i} is exactly 20 bytes`);
    entries.push(entry);
  }
  assert.equal(entries[0], "0000000000 65535 f \n", "object 0 is the free head");
  for (let n = 1; n < count; n++) {
    const offset = Number(entries[n].slice(0, 10));
    assert.match(s.slice(offset, offset + 12), new RegExp(`^${n} 0 obj\\n`), `object ${n} is at its offset`);
  }
  const trailer = s.slice(first + count * 20);
  assert.match(trailer, new RegExp(`^trailer\\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\\nstartxref\\n`));
  return { s, count, entries };
}

test("one page per image; page tree, catalog and info are all present and counted", () => {
  const images = [
    { jpeg: fakeJpeg(40), width: 1000, height: 800 },
    { jpeg: fakeJpeg(55), width: 600, height: 900 },
    { jpeg: fakeJpeg(33), width: 300, height: 300 },
  ];
  const pdf = buildPdf(images, { mode: "a4", title: "Trip", date: new Date(Date.UTC(2026, 11, 4, 9, 8, 7)) });
  const { s, count } = checkStructure(pdf);
  assert.equal(count, 1 + 3 + 3 * 3, "catalog, tree, info, and three objects per page");
  assert.match(s, /1 0 obj\n<< \/Type \/Catalog \/Pages 2 0 R >>/);
  assert.match(s, /2 0 obj\n<< \/Type \/Pages \/Kids \[4 0 R 7 0 R 10 0 R\] \/Count 3 >>/);
  assert.match(s, /\/CreationDate \(D:20261204090807Z\)/);
  assert.match(s, /\/Title <FEFF0054007200690070>/, "title is UTF-16BE hex");
  assert.equal((s.match(/endobj\n/g) ?? []).length, count - 1);
});

test("each image stream holds its JPEG bytes unchanged, with a matching length", () => {
  const jpeg = fakeJpeg(120);
  const pdf = buildPdf([{ jpeg, width: 64, height: 32 }], { mode: "fit" });
  const s = text(pdf);
  const at = s.indexOf("/Filter /DCTDecode /Length 120 >>\nstream\n");
  assert.ok(at > 0, "image dictionary with DCTDecode and the right length");
  const start = at + "/Filter /DCTDecode /Length 120 >>\nstream\n".length;
  assert.deepEqual(Array.from(pdf.subarray(start, start + 120)), Array.from(jpeg));
  assert.match(s.slice(start + 120, start + 140), /^\nendstream\nendobj\n/);
  assert.match(s, /\/Type \/XObject \/Subtype \/Image \/Width 64 \/Height 32 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8/);
});

test("the content stream draws the image at its layout, and its length is right", () => {
  const pdf = buildPdf([{ jpeg: fakeJpeg(10), width: 1000, height: 500 }], { mode: "a4" });
  const s = text(pdf);
  const L = pageLayout(1000, 500, "a4");
  assert.match(s, new RegExp(`/Length \\d+ >>\\nstream\\nq ${L.w.toFixed(2)} 0 0 ${L.h.toFixed(2)} ${L.x.toFixed(2)} ${L.y.toFixed(2)} cm /Im0 Do Q\\n\\nendstream`));
  const declared = Number(/\/Length (\d+) >>\nstream\nq /.exec(s)?.[1]);
  const body = /stream\n(q [^]*? Q\n)\nendstream/.exec(s)?.[1] ?? "";
  assert.equal(declared, body.length, "declared length equals the stream's bytes");
});

test("A4 and Letter use the standard sizes, landscape for landscape pictures", () => {
  const a4 = pageLayout(1000, 1000, "a4");
  assert.equal(a4.pageW.toFixed(2), "595.28");
  assert.equal(a4.pageH.toFixed(2), "841.89");
  const a4land = pageLayout(1600, 900, "a4");
  assert.equal(a4land.pageW.toFixed(2), "841.89");
  assert.equal(a4land.pageH.toFixed(2), "595.28");
  const letter = pageLayout(900, 1600, "letter");
  assert.equal(letter.pageW, 612);
  assert.equal(letter.pageH, 792);
});

test("pictures keep their proportions and stay inside the margins", () => {
  for (const [w, h] of [[4000, 3000], [3000, 4000], [500, 500], [10, 1000]]) {
    for (const mode of /** @type {const} */ (["a4", "letter"])) {
      const L = pageLayout(w, h, mode);
      assert.ok(Math.abs(L.w / L.h - w / h) < 1e-9, `${w}x${h} keeps its ratio on ${mode}`);
      assert.ok(L.x >= 36 - 1e-9 && L.x + L.w <= L.pageW - 36 + 1e-9, "inside the side margins");
      assert.ok(L.y >= 36 - 1e-9 && L.y + L.h <= L.pageH - 36 + 1e-9, "inside the top and bottom margins");
    }
  }
});

test("fit-to-image pages are the picture at 96 pixels per inch, reduced only past the limit", () => {
  const L = pageLayout(1000, 500, "fit");
  assert.equal(L.pageW, 750);
  assert.equal(L.pageH, 375);
  assert.equal(L.x, 0);
  const huge = pageLayout(40000, 10000, "fit");
  assert.equal(huge.pageW, MAX_PAGE_PT);
  assert.ok(Math.abs(huge.pageW / huge.pageH - 4) < 1e-9, "a huge picture keeps its proportions");
});

test("refuses to write an empty PDF", () => {
  assert.throws(() => buildPdf([], { mode: "a4" }), /at least one/);
});

test("a PDF with several pages still has a consistent cross-reference table", () => {
  const images = Array.from({ length: 12 }, (_, i) => ({ jpeg: fakeJpeg(20 + i * 7), width: 200 + i, height: 300 }));
  const { count } = checkStructure(buildPdf(images, { mode: "letter" }));
  assert.equal(count, 1 + 1 + 1 + 12 * 3 + 1, "object numbers 1 to 39, plus the free entry 0");
});
