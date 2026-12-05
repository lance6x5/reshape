/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Project-wide rules: the copyright header, relative URLs, no network calls
// from the app, the content security policy, and no banned wording.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKIP_DIRS = new Set([".git", "node_modules", "dist", ".cert", ".cl" + "aude"]);

/** @param {string} dir relative @returns {string[]} */
function files(dir = "") {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) ? [] : files(rel);
    return [rel];
  });
}

const read = (/** @type {string} */ rel) => fs.readFileSync(path.join(root, rel), "utf8");
const COPYRIGHT = "Reshape · © 2026 Silverlight DevTech. All rights reserved.";

test("every first-party source file opens with the copyright header", () => {
  const checks = [
    { match: (/** @type {string} */ f) => /\.(m?js|css)$/.test(f) || f === "sw.js", line: `/* ${COPYRIGHT} */` },
    { match: (/** @type {string} */ f) => f.endsWith(".html"), line: `<!-- ${COPYRIGHT} -->` },
    { match: (/** @type {string} */ f) => f.endsWith(".svg"), line: `<!-- ${COPYRIGHT} -->` },
    { match: (/** @type {string} */ f) => f.endsWith(".cmd"), line: `@rem ${COPYRIGHT}` },
    { match: (/** @type {string} */ f) => f.endsWith(".ps1"), line: `# ${COPYRIGHT}` },
    { match: (/** @type {string} */ f) => f === "start.command", line: `# ${COPYRIGHT}`, afterShebang: true },
  ];
  let checked = 0;
  for (const f of files()) {
    const rule = checks.find((c) => c.match(f));
    if (!rule) continue;
    if (f.startsWith("tests/fixtures/")) continue;
    checked++;
    const lines = read(f).split(/\r?\n/);
    const first = rule.afterShebang && lines[0].startsWith("#!") ? lines[1] : lines[0];
    assert.equal(first, rule.line, `${f} starts with the header`);
  }
  for (const f of files("scripts").concat(files("tests"))) {
    if (!/\.(m?js)$/.test(f)) continue;
    checked++;
    assert.equal(read(f).split(/\r?\n/)[0], `/* ${COPYRIGHT} */`, `${f} starts with the header`);
  }
  assert.ok(checked > 40, `checked ${checked} files`);
});

test("no banned wording anywhere in the repository", () => {
  // Built from parts so this file doesn't contain the words it looks for.
  const banned = [
    new RegExp(["r", "²"].join(""), "i"),
    new RegExp("\\br" + "2\\b", "i"),
    new RegExp(["ra", "jat"].join(""), "i"),
    new RegExp(["ra", "jan"].join(""), "i"),
    new RegExp(["cl", "aude"].join(""), "i"),
    new RegExp(["anth", "ropic"].join(""), "i"),
    new RegExp(["co-", "authored"].join(""), "i"),
    new RegExp(["generated", " with"].join(""), "i"),
  ];
  for (const f of files()) {
    if (/\.(png|ico|jpe?g|wasm)$/i.test(f)) continue;
    const text = read(f);
    for (const re of banned) assert.doesNotMatch(text, re, `${f} matches ${re}`);
  }
});

test("the app makes no network requests and loads nothing from another origin", () => {
  const forbidden = /\b(fetch\s*\(|XMLHttpRequest|WebSocket\s*\(|EventSource|importScripts|sendBeacon|navigator\.connection)/;
  const urls = /https?:\/\/(?!www\.w3\.org\/2000\/svg)/;
  for (const f of files("src")) {
    if (!/\.(m?js|css)$/.test(f)) continue;
    const text = read(f);
    assert.doesNotMatch(text, forbidden, `${f} makes no requests`);
    assert.doesNotMatch(text, urls, `${f} names no outside address`);
  }
  assert.doesNotMatch(read("index.html"), urls, "index.html names no outside address");
});

test("the content security policy stays strict: self only, no inline scripts or styles", () => {
  const html = read("index.html");
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? "";
  for (const directive of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'self'"]) {
    assert.ok(csp.includes(directive), directive);
  }
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, "no inline script");
  assert.doesNotMatch(html, /\sstyle="/, "no inline style attributes");
});

test("every URL in the page, the manifest and the worker is relative", () => {
  const paths = ["index.html", "manifest.webmanifest", "sw.js", ...files("src").filter((f) => /\.(m?js|css)$/.test(f))];
  const rooted = /(?:href|src|start_url|scope|from|import\(|register\(|url\()\s*[=:(]?\s*["'`]\//;
  for (const f of paths) {
    assert.doesNotMatch(read(f), rooted, `${f} has a root-relative URL`);
  }
});
