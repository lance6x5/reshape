/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Small pure helpers for numbers shown in the app.

/**
 * Human-readable size, using 1024 bytes per unit.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown size";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/**
 * Percent smaller: 75 means the output is a quarter of the input. Negative when the output grew.
 * @param {number} before
 * @param {number} after
 * @returns {number}
 */
export function percentSaved(before, after) {
  if (before <= 0) return 0;
  return Math.round((1 - after / before) * 100);
}

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Starts fast and slows down; used for counters and tweens. t runs 0 to 1.
 * @param {number} t
 */
export function easeOutCubic(t) {
  const k = clamp(t, 0, 1);
  return 1 - Math.pow(1 - k, 3);
}
