/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Progress ring for a batch: a circle whose visible arc is the share of images done.

export const RING_RADIUS = 42;
export const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/**
 * @param {SVGCircleElement} arc the foreground circle (stroke-dasharray is set here)
 * @param {number} fraction 0 to 1
 */
export function setRingFraction(arc, fraction) {
  const f = Math.min(1, Math.max(0, fraction));
  arc.style.strokeDasharray = `${RING_LENGTH}`;
  arc.style.strokeDashoffset = `${RING_LENGTH * (1 - f)}`;
}
