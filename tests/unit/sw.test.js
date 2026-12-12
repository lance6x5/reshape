/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// The service worker precaches exactly the app shell, and every URL is relative.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");

/** @param {string} dir relative to the root @returns {string[]} */
function walk(dir) {
  const full = path.join(root, dir);
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    return e.isDirectory() ? walk(rel) : [rel];
  });
}

test("PRECACHE lists every file the app needs, and nothing that doesn't exist", () => {
  const block = /\/\/ PRECACHE-START[^\n]*\n([\s\S]*?)\/\/ PRECACHE-END/.exec(sw)?.[1] ?? "";
  const listed = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "./");
  for (const p of listed) assert.ok(fs.existsSync(path.join(root, p)), `${p} exists`);

  const shell = [
    "index.html",
    "manifest.webmanifest",
    "src/styles.css",
    ...walk("src").filter((f) => f.endsWith(".js")),
    ...walk("icons").filter((f) => /\.(svg|png)$/.test(f)),
    ...walk("fonts").filter((f) => f.endsWith(".woff2")),
  ].sort();
  assert.deepEqual([...listed].sort(), shell, "PRECACHE matches the shell on disk");
});

test("the worker never uses a root-relative URL, so the app also works under /reshape/", () => {
  assert.doesNotMatch(sw, /["'`]\/(?!\/)[A-Za-z]/, "no leading slash in a string");
  assert.match(sw, /new URL\(path, self\.registration\.scope\)/);
});

test("the worker only answers same-origin GET requests, and falls back to the cache", () => {
  assert.match(sw, /request\.method !== "GET"/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /cache\.match\(request, \{ ignoreSearch: true \}\)/);
});
