/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSuffix, extensionFor, outputName, pdfFileName, sanitizeStem, zipFileName } from "../../src/core/filenames.js";

test("the folder and the extension are dropped; the rest is kept", () => {
  assert.equal(sanitizeStem("C:\\Users\\me\\Holiday photo.JPG"), "Holiday photo");
  assert.equal(sanitizeStem("/home/me/trip/IMG_0042.jpeg"), "IMG_0042");
  assert.equal(sanitizeStem("archive.tar.png"), "archive.tar");
});

test("characters Windows refuses are replaced, and dots and spaces at the ends go", () => {
  assert.equal(sanitizeStem("bad:name?*.png"), "bad_name__");
  assert.equal(sanitizeStem("  ..spaced out..  .jpg"), "spaced out");
  assert.equal(sanitizeStem("tab\there.jpg"), "tab_here");
});

test("reserved Windows device names get an underscore in front", () => {
  assert.equal(sanitizeStem("CON.jpg"), "_CON");
  assert.equal(sanitizeStem("lpt1.png"), "_lpt1");
  assert.equal(sanitizeStem("console.jpg"), "console");
});

test("an empty or dot-only name becomes 'image', and long names are cut", () => {
  assert.equal(sanitizeStem(""), "image");
  assert.equal(sanitizeStem("..."), "image");
  assert.equal(sanitizeStem(".jpg"), "jpg", "a name that is only an extension keeps its letters");
  assert.equal(sanitizeStem("a".repeat(200) + ".jpg").length, 80);
});

test("the suffix is cleaned the same way", () => {
  assert.equal(cleanSuffix("-small"), "-small");
  assert.equal(cleanSuffix("/x:y"), "_x_y");
  assert.equal(cleanSuffix("z".repeat(60)).length, 40);
});

test("extensions follow the output type", () => {
  assert.equal(extensionFor("image/jpeg"), "jpg");
  assert.equal(extensionFor("image/webp"), "webp");
  assert.equal(extensionFor("image/png"), "png");
  assert.equal(extensionFor("application/pdf"), "pdf");
});

test("outputs get the suffix and the new extension", () => {
  assert.equal(outputName("photo.heic.png", "image/jpeg", { suffix: "-reshaped", taken: new Set() }), "photo.heic-reshaped.jpg");
  assert.equal(outputName("photo.gif", "image/png", { suffix: "", taken: new Set() }), "photo.png");
});

test("duplicates in one batch get -2, -3, and so on, ignoring case as Windows and macOS do", () => {
  const taken = new Set();
  assert.equal(outputName("Photo.JPG", "image/jpeg", { suffix: "-reshaped", taken }), "Photo-reshaped.jpg");
  assert.equal(outputName("photo.jpg", "image/jpeg", { suffix: "-reshaped", taken }), "photo-reshaped-2.jpg");
  assert.equal(outputName("PHOTO.jpg", "image/jpeg", { suffix: "-reshaped", taken }), "PHOTO-reshaped-3.jpg");
  assert.equal(taken.size, 3);
});

test("PDF and ZIP names are safe and dated", () => {
  assert.equal(pdfFileName(""), "images.pdf");
  assert.equal(pdfFileName("Trip: day 1"), "Trip_ day 1.pdf");
  assert.match(zipFileName(new Date(2026, 2, 9)), /^reshape-2026-03-09\.zip$/);
});
