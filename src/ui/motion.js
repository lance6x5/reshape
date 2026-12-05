/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Motion helpers. Every animation in the app checks these first, so that
// "reduce motion" turns them all off.

/** @returns {boolean} true when the person asked for less motion */
export function reducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** @returns {Promise<void>} resolves on the next animation frame */
export function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Runs a DOM update inside a View Transition where the browser supports it,
 * and directly everywhere else (and when motion is reduced).
 * @param {() => void} update
 */
export function withViewTransition(update) {
  const doc = /** @type {Document & { startViewTransition?: (cb: () => void) => unknown }} */ (document);
  if (typeof doc.startViewTransition !== "function" || reducedMotion()) {
    update();
    return;
  }
  doc.startViewTransition(update);
}

/** @param {number} ms */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
