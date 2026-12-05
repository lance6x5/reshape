/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Saved settings: validation, safe fallbacks, and the round trip through storage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultRecipe, loadRecipe, normalizeRecipe, outputMime, saveRecipe, STORAGE_KEY } from "../../src/core/recipe.js";
import { formatBytes, percentSaved, easeOutCubic } from "../../src/core/format.js";
import { sniffMime } from "../../src/core/sniff.js";

/** @returns {{ getItem(k: string): string | null, setItem(k: string, v: string): void, map: Map<string, string> }} */
function memoryStorage() {
  const map = new Map();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
}

test("garbage in gives the defaults, never a crash", () => {
  assert.deepEqual(normalizeRecipe(null), defaultRecipe());
  assert.deepEqual(normalizeRecipe("hello"), defaultRecipe());
  assert.deepEqual(normalizeRecipe({ format: "tiff", quality: "high", pdfPage: "b5" }), defaultRecipe());
});

test("numbers are clamped into their ranges", () => {
  const r = normalizeRecipe({ quality: 500, geometry: { turns: 7, mirror: "yes" }, resize: { mode: "percent", percent: 9999, width: -4, height: 99999, lock: 0 } });
  assert.equal(r.quality, 100);
  assert.deepEqual(r.geometry, { turns: 3, mirror: false });
  assert.equal(r.resize.percent, 400);
  assert.equal(r.resize.width, 0);
  assert.equal(r.resize.height, 16384);
  assert.equal(r.resize.lock, true, "a non-boolean lock falls back to the default");
});

test("a crop is kept only when it is a real rectangle inside the picture", () => {
  assert.equal(normalizeRecipe({ crop: { x: 0.2, y: 0.2, w: 0.01, h: 0.5 } }).crop, null, "too thin");
  const c = normalizeRecipe({ crop: { x: 0.9, y: 0.1, w: 0.5, h: 0.5 } }).crop;
  assert.ok(c);
  assert.ok(c.x + c.w <= 1 + 1e-12, "pulled inside on the right");
});

test("suffixes and PDF names are cleaned, and unknown aspects fall back to free", () => {
  const r = normalizeRecipe({ suffix: "/bad:", pdfName: "x".repeat(200), cropAspect: "toString" });
  assert.equal(r.suffix, "_bad_");
  assert.equal(r.pdfName.length, 80);
  assert.equal(r.cropAspect, "free");
});

test("a saved recipe comes back the same, and damaged storage gives the defaults", () => {
  const storage = memoryStorage();
  const recipe = normalizeRecipe({ quality: 64, format: "webp", geometry: { turns: 2, mirror: true }, crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.4 } });
  saveRecipe(storage, recipe);
  assert.deepEqual(loadRecipe(storage), recipe);
  storage.map.set(STORAGE_KEY, "{not json");
  assert.deepEqual(loadRecipe(storage), defaultRecipe());
  storage.map.set(STORAGE_KEY, JSON.stringify({ v: 99, recipe }));
  assert.deepEqual(loadRecipe(storage), defaultRecipe(), "unknown version is ignored");
});

test("'same as the original' keeps JPEG, WebP and PNG, and anything else becomes PNG", () => {
  assert.equal(outputMime("same", "image/jpeg"), "image/jpeg");
  assert.equal(outputMime("same", "image/webp"), "image/webp");
  assert.equal(outputMime("same", "image/gif"), "image/png");
  assert.equal(outputMime("webp", "image/png"), "image/webp");
  assert.equal(outputMime("pdf", "image/png"), "application/pdf");
});

test("sizes read well and percentages are sensible", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(3 * 1024 * 1024), "3.0 MB");
  assert.equal(formatBytes(120 * 1024 * 1024), "120 MB");
  assert.equal(percentSaved(100, 25), 75);
  assert.equal(percentSaved(100, 150), -50);
  assert.equal(percentSaved(0, 10), 0);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.ok(easeOutCubic(0.3) > 0.3, "starts fast");
});

test("image types are recognised from their first bytes", () => {
  assert.equal(sniffMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), "image/png");
  assert.equal(sniffMime(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
  assert.equal(sniffMime(new TextEncoder().encode("GIF89a")), "image/gif");
  assert.equal(sniffMime(new TextEncoder().encode("hello world")), "");
});
