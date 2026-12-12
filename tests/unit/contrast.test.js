/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// WCAG 2.x contrast for every text and control colour pair in both themes.
// Text needs 4.5:1 (AA); control borders, focus rings and graphics need 3:1.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const css = fs.readFileSync(path.join(root, "src", "styles.css"), "utf8");

/** @param {string} block */
function variables(block) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}

const light = variables(/:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "");
const dark = variables(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "");

/** @param {string} hex */
function luminance(hex) {
  const channel = (/** @type {number} */ c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** @param {string} a @param {string} b */
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = [
  ["ink", "bg"],
  ["ink", "surface"],
  ["ink", "surface-2"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["muted", "surface-2"],
  ["accent-ink", "accent"],
  ["ink", "accent-soft"],
  ["accent", "surface"],
  ["danger", "surface"],
  ["danger", "bg"],
  ["on-gold", "accent-gold"],
  ["accent-ink", "accent-hover"],
  ["accent", "bg"],
  ["ink", "field"],
  ["muted", "field"],
  // Text printed on the film strip of the contact sheet, and labels over a picture.
  ["film-ink", "film"],
  ["film-muted", "film"],
  ["edge-print", "film"],
  ["on-overlay", "scrim"],
];
const CONTROL = [
  ["control-line", "surface"],
  ["control-line", "bg"],
  ["focus", "bg"],
  ["focus", "surface"],
  ["accent", "surface-2"],
  // Crop marks, the pencil mark round the selected frame, and the done tick.
  ["mark", "surface"],
  ["mark", "bg"],
  ["mark", "film"],
  ["safelight", "paper"],
];

for (const [name, palette] of /** @type {const} */ ([["light", light], ["dark", dark]])) {
  test(`${name} theme defines every colour the checks need`, () => {
    for (const key of ["bg", "surface", "surface-2", "field", "ink", "muted", "line", "control-line", "accent", "accent-hover", "accent-ink", "accent-soft", "accent-gold", "danger", "focus", "mark", "safelight", "film", "film-ink", "film-muted", "edge-print", "paper", "scrim", "on-overlay"]) {
      assert.ok(palette[key], `--${key} in the ${name} theme`);
    }
  });
  test(`${name} theme: text pairs reach 4.5:1`, () => {
    for (const [fg, bg] of TEXT) {
      const r = ratio(palette[fg], palette[bg]);
      assert.ok(r >= 4.5, `${fg} on ${bg} is ${r.toFixed(2)}:1`);
    }
  });
  test(`${name} theme: borders, focus rings and graphics reach 3:1`, () => {
    for (const [fg, bg] of CONTROL) {
      const r = ratio(palette[fg], palette[bg]);
      assert.ok(r >= 3, `${fg} on ${bg} is ${r.toFixed(2)}:1`);
    }
  });
}
