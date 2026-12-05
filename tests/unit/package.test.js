/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// package.json, the changelog and the version constants must agree, and the app has no dependencies.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const changelog = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
const versionJs = fs.readFileSync(path.join(root, "src", "version.js"), "utf8");
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");

test("package.json describes a private, dependency-free ES module app named after the repo", () => {
  assert.equal(pkg.name, "reshape");
  assert.equal(pkg.private, true);
  assert.equal(pkg.type, "module");
  assert.equal(pkg.license, "UNLICENSED");
  assert.equal(pkg.author, "Silverlight DevTech");
  assert.equal(pkg.dependencies, undefined, "no dependencies");
  assert.equal(pkg.devDependencies, undefined, "no dev dependencies");
  for (const script of ["serve", "test", "test:browser", "typecheck"]) assert.ok(pkg.scripts[script], `script ${script}`);
});

test("package.json, src/version.js and sw.js carry the same version", () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(/export const VERSION = "([^"]+)"/.exec(versionJs)?.[1], pkg.version);
  assert.equal(/const VERSION = "([^"]+)"/.exec(sw)?.[1], pkg.version);
});

test("the changelog starts with the title, then the newest release matching package.json", () => {
  const lines = changelog.split("\n");
  assert.equal(lines[0], "# Changelog");
  assert.equal(lines[1], "");
  const heading = /^## (\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})$/.exec(lines[2] ?? "");
  assert.ok(heading, "## x.y.z — YYYY-MM-DD heading");
  assert.equal(heading[1], pkg.version);
  assert.match(lines[3] ?? "", /^- \S/, "at least one item under it");
});
