/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Count-up numbers: the value climbs from the last shown value to the new one.
import { easeOutCubic } from "../core/format.js";
import { reducedMotion } from "./motion.js";

/** @type {WeakMap<HTMLElement, number>} */
const frames = new WeakMap();

/**
 * @param {HTMLElement} el
 * @param {number} to
 * @param {{ format?: (n: number) => string, duration?: number }} [options]
 */
export function countTo(el, to, { format = (n) => String(Math.round(n)), duration = 700 } = {}) {
  const from = Number(el.dataset.value ?? 0);
  el.dataset.value = String(to);
  const pending = frames.get(el);
  if (pending !== undefined) cancelAnimationFrame(pending);
  frames.delete(el);
  if (reducedMotion() || from === to || !Number.isFinite(from)) {
    el.textContent = format(to);
    return;
  }
  const start = performance.now();
  /** @param {number} now */
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    el.textContent = format(from + (to - from) * easeOutCubic(t));
    if (t < 1) frames.set(el, requestAnimationFrame(step));
    else frames.delete(el);
  };
  frames.set(el, requestAnimationFrame(step));
}
