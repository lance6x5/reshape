/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Before and after slider. The divider follows the pointer (drag it anywhere
// on the picture) or the arrow keys when it has focus. Position is kept in a
// CSS custom property, so the browser only repaints the clip, and changes are
// applied once per frame.
import { clamp } from "../core/format.js";

/**
 * @param {HTMLElement} root element with a child [role="slider"] handle
 * @returns {{ setSplit: (percent: number) => void, split: () => number }}
 */
export function mountCompare(root) {
  const handle = /** @type {HTMLElement} */ (root.querySelector('[role="slider"]'));
  let split = 50;
  /** @type {number | null} */
  let frame = null;
  /** @type {number | null} */
  let pendingX = null;

  /** @param {number} percent */
  const setSplit = (percent) => {
    split = clamp(Math.round(percent * 10) / 10, 0, 100);
    root.style.setProperty("--split", `${split}%`);
    handle.setAttribute("aria-valuenow", String(Math.round(split)));
    handle.setAttribute("aria-valuetext", `${Math.round(split)}% original, ${100 - Math.round(split)}% new`);
  };

  /** @param {number} clientX */
  const fromX = (clientX) => {
    const rect = root.getBoundingClientRect();
    if (rect.width > 0) setSplit(((clientX - rect.left) / rect.width) * 100);
  };

  root.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || root.classList.contains("editing")) return;
    root.setPointerCapture(e.pointerId);
    fromX(e.clientX);
    handle.focus({ preventScroll: true });
  });
  root.addEventListener("pointermove", (e) => {
    if (!root.hasPointerCapture(e.pointerId)) return;
    pendingX = e.clientX;
    if (frame === null) {
      frame = requestAnimationFrame(() => {
        frame = null;
        if (pendingX !== null) fromX(pendingX);
      });
    }
  });
  /** @param {PointerEvent} e */
  const release = (e) => {
    if (root.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId);
  };
  root.addEventListener("pointerup", release);
  root.addEventListener("pointercancel", release);

  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 10 : 2;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        setSplit(split - step);
        break;
      case "ArrowRight":
      case "ArrowUp":
        setSplit(split + step);
        break;
      case "Home":
        setSplit(0);
        break;
      case "End":
        setSplit(100);
        break;
      default:
        return;
    }
    e.preventDefault();
  });

  setSplit(50);
  return { setSplit, split: () => split };
}
