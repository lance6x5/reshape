/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Pixel geometry: the eight possible orientations of a picture (the 8 EXIF
// orientations are the 8 symmetries of a rectangle), composed as affine maps
// that canvas can draw with. Maps are {a, b, c, d, e, f} with
//   x' = a*x + c*y + e,   y' = b*x + d*y + f,
// the same convention as CanvasRenderingContext2D.setTransform.

/** @typedef {{ a: number, b: number, c: number, d: number, e: number, f: number }} Affine */
/** @typedef {{ turns: number, mirror: boolean }} GeometryState */
/** @typedef {{ x: number, y: number, w: number, h: number }} Crop */
/** @typedef {'cw' | 'ccw' | 'flipH' | 'flipV'} GeometryOp */

/** Largest side any output may have (browsers limit canvases to about this). */
export const MAX_SIDE = 16384;
export const MIN_CROP = 0.05;

/** @type {Record<string, number | null>} width divided by height; null is free. */
export const ASPECTS = { free: null, "1:1": 1, "4:3": 4 / 3, "3:2": 3 / 2, "16:9": 16 / 9 };

/** @type {Affine} */
export const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/**
 * The map that does `first`, then `second`.
 * @param {Affine} first
 * @param {Affine} second
 * @returns {Affine}
 */
export function compose(first, second) {
  return {
    a: second.a * first.a + second.c * first.b,
    b: second.b * first.a + second.d * first.b,
    c: second.a * first.c + second.c * first.d,
    d: second.b * first.c + second.d * first.d,
    e: second.a * first.e + second.c * first.f + second.e,
    f: second.b * first.e + second.d * first.f + second.f,
  };
}

/**
 * @param {number} x
 * @param {number} y
 * @returns {Affine}
 */
export function translate(x, y) {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

/**
 * @param {number} sx
 * @param {number} sy
 * @returns {Affine}
 */
export function scale(sx, sy) {
  return { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
}

/**
 * @param {Affine} m
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number }}
 */
export function applyPoint(m, x, y) {
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

/**
 * A picture of size w by h, mirrored horizontally first when `mirror` is set,
 * then turned clockwise by `turns` quarter turns. Returns the map and the new size.
 * @param {number} w
 * @param {number} h
 * @param {number} turns
 * @param {boolean} mirror
 * @returns {{ m: Affine, width: number, height: number }}
 */
export function dihedral(w, h, turns, mirror) {
  let m = IDENTITY;
  let W = w;
  let H = h;
  if (mirror) m = compose(m, { a: -1, b: 0, c: 0, d: 1, e: W, f: 0 });
  const quarter = ((turns % 4) + 4) % 4;
  for (let k = 0; k < quarter; k++) {
    // Clockwise quarter turn: (x, y) becomes (H - y, x); the sides swap.
    m = compose(m, { a: 0, b: 1, c: -1, d: 0, e: H, f: 0 });
    [W, H] = [H, W];
  }
  return { m, width: W, height: H };
}

/**
 * What each EXIF orientation (1 to 8) means, as "mirror first, then turn".
 * @type {Record<number, GeometryState>}
 */
const EXIF_STATES = {
  1: { turns: 0, mirror: false },
  2: { turns: 0, mirror: true },
  3: { turns: 2, mirror: false },
  4: { turns: 2, mirror: true },
  5: { turns: 3, mirror: true },
  6: { turns: 1, mirror: false },
  7: { turns: 1, mirror: true },
  8: { turns: 3, mirror: false },
};

/** @param {number} orientation */
export function orientationState(orientation) {
  return EXIF_STATES[orientation] ?? EXIF_STATES[1];
}

/**
 * The user's own geometry, as a list of operations on the picture on screen.
 * The state is always "mirror first, then turn", so each click is a small
 * rule on (turns, mirror) rather than a list that grows.
 * @param {GeometryState} state
 * @param {GeometryOp} op
 * @returns {GeometryState}
 */
export function applyOp(state, op) {
  const r = state.turns;
  const m = state.mirror;
  switch (op) {
    case "cw":
      return { turns: (r + 1) % 4, mirror: m };
    case "ccw":
      return { turns: (r + 3) % 4, mirror: m };
    case "flipH":
      // Mirroring after a turn is the same as turning back and mirroring first.
      return { turns: (4 - r) % 4, mirror: !m };
    case "flipV":
      // A vertical mirror is a horizontal mirror followed by a half turn.
      return { turns: (6 - r) % 4, mirror: !m };
  }
}

/**
 * The full map from the stored pixels to the picture the user sees: EXIF
 * orientation first, then the user's turns and mirrors.
 * @param {number} w stored width
 * @param {number} h stored height
 * @param {number} orientation EXIF orientation, 1 to 8
 * @param {GeometryState} state the user's geometry
 * @returns {{ m: Affine, width: number, height: number }}
 */
export function transformFor(w, h, orientation, state) {
  const upright = orientationState(orientation);
  const first = dihedral(w, h, upright.turns, upright.mirror);
  const second = dihedral(first.width, first.height, state.turns, state.mirror);
  return { m: compose(first.m, second.m), width: second.width, height: second.height };
}

/**
 * The whole-pixel rectangle a crop covers, inside a W by H picture.
 * @param {number} W
 * @param {number} H
 * @param {Crop | null} crop normalized to 0..1; null means no crop
 * @returns {{ sx: number, sy: number, sw: number, sh: number }}
 */
export function cropRect(W, H, crop) {
  if (!crop) return { sx: 0, sy: 0, sw: W, sh: H };
  const sx = clamp(Math.round(crop.x * W), 0, W - 1);
  const sy = clamp(Math.round(crop.y * H), 0, H - 1);
  const sw = clamp(Math.round(crop.w * W), 1, W - sx);
  const sh = clamp(Math.round(crop.h * H), 1, H - sy);
  return { sx, sy, sw, sh };
}

/**
 * Output size for a w by h picture under a resize rule.
 *   percent: both sides times the percentage.
 *   pixels with lock: the width is the number given and the height follows
 *     this picture's proportions (or the reverse if only height is given).
 *   pixels without lock: both sides are exactly as given (0 means keep).
 * @param {number} w
 * @param {number} h
 * @param {{ mode: 'keep' | 'percent' | 'pixels', percent: number, width: number, height: number, lock: boolean }} spec
 * @returns {{ width: number, height: number, clamped: boolean }}
 */
export function resizeTarget(w, h, spec) {
  let W = w;
  let H = h;
  if (spec.mode === "percent") {
    W = (w * spec.percent) / 100;
    H = (h * spec.percent) / 100;
  } else if (spec.mode === "pixels") {
    if (spec.lock) {
      if (spec.width > 0) {
        W = spec.width;
        H = (W * h) / w;
      } else if (spec.height > 0) {
        H = spec.height;
        W = (H * w) / h;
      }
    } else {
      if (spec.width > 0) W = spec.width;
      if (spec.height > 0) H = spec.height;
    }
  }
  let width = Math.max(1, Math.round(W));
  let height = Math.max(1, Math.round(H));
  let clamped = false;
  if (width > MAX_SIDE || height > MAX_SIDE) {
    clamped = true;
    const k = MAX_SIDE / Math.max(width, height);
    width = Math.max(1, Math.round(width * k));
    height = Math.max(1, Math.round(height * k));
  }
  return { width, height, clamped };
}

/**
 * The largest crop of a given aspect (width over height, in pixels) centred on the picture.
 * @param {number} W
 * @param {number} H
 * @param {number | null} aspect null for free
 * @returns {Crop}
 */
export function aspectCrop(W, H, aspect) {
  if (!aspect) return { x: 0, y: 0, w: 1, h: 1 };
  let w = 1;
  let h = 1;
  if (W / H > aspect) {
    w = (aspect * H) / W;
  } else {
    h = W / (aspect * H);
  }
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/**
 * Moves a crop by a fraction of the picture, keeping it inside.
 * @param {Crop} crop
 * @param {number} dx
 * @param {number} dy
 * @returns {Crop}
 */
export function moveCrop(crop, dx, dy) {
  return {
    x: clamp(crop.x + dx, 0, 1 - crop.w),
    y: clamp(crop.y + dy, 0, 1 - crop.h),
    w: crop.w,
    h: crop.h,
  };
}

/**
 * Drags one corner of a crop. The opposite corner stays fixed. With an aspect,
 * the width leads and the height follows, shrinking if the picture runs out.
 * @param {Crop} crop
 * @param {'nw' | 'ne' | 'sw' | 'se'} corner
 * @param {number} dx fraction of the picture width
 * @param {number} dy fraction of the picture height
 * @param {number} W picture width in pixels
 * @param {number} H picture height in pixels
 * @param {number | null} aspect width over height, or null for free
 * @returns {Crop}
 */
export function resizeCrop(crop, corner, dx, dy, W, H, aspect) {
  const fromRight = corner.includes("w"); // dragging the west edge keeps the east edge fixed
  const fromBottom = corner.includes("n"); // dragging the north edge keeps the south edge fixed
  let left = crop.x;
  let top = crop.y;
  let right = crop.x + crop.w;
  let bottom = crop.y + crop.h;
  if (fromRight) left = clamp(left + dx, 0, right - MIN_CROP);
  else right = clamp(right + dx, left + MIN_CROP, 1);
  if (fromBottom) top = clamp(top + dy, 0, bottom - MIN_CROP);
  else bottom = clamp(bottom + dy, top + MIN_CROP, 1);
  if (!aspect) return { x: left, y: top, w: right - left, h: bottom - top };

  // Height per unit of width that keeps width-in-pixels over height-in-pixels at the aspect.
  const ratio = W / (aspect * H);
  const anchorX = fromRight ? right : left;
  const anchorY = fromBottom ? bottom : top;
  const roomX = fromRight ? anchorX : 1 - anchorX;
  const roomY = fromBottom ? anchorY : 1 - anchorY;
  const w = Math.max(MIN_CROP, Math.min(right - left, roomX, roomY / ratio));
  const h = w * ratio;
  return {
    x: fromRight ? anchorX - w : anchorX,
    y: fromBottom ? anchorY - h : anchorY,
    w,
    h,
  };
}

/**
 * Grows or shrinks a crop about its centre (keyboard zoom). Keeps the aspect when one is set.
 * @param {Crop} crop
 * @param {number} k factor, for example 1.05 to grow by 5 percent
 * @param {number} W picture width in pixels
 * @param {number} H picture height in pixels
 * @param {number | null} aspect
 * @returns {Crop}
 */
export function scaleCrop(crop, k, W, H, aspect) {
  const ratio = aspect ? W / (aspect * H) : null; // height per unit width, to keep the aspect
  let w = clamp(crop.w * k, MIN_CROP, 1);
  if (ratio) w = Math.min(w, 1 / ratio);
  const h = ratio ? w * ratio : clamp(crop.h * k, MIN_CROP, 1);
  const cx = crop.x + crop.w / 2;
  const cy = crop.y + crop.h / 2;
  return {
    x: clamp(cx - w / 2, 0, 1 - w),
    y: clamp(cy - h / 2, 0, 1 - h),
    w,
    h,
  };
}

/**
 * Moves a crop along with the picture when the user turns or mirrors it, so
 * the same part of the picture stays selected. Coordinates are normalized.
 * @param {Crop} crop
 * @param {GeometryOp} op the same operation applied to the picture
 * @returns {Crop}
 */
export function transformCrop(crop, op) {
  const { x, y, w, h } = crop;
  switch (op) {
    case "cw":
      return { x: 1 - (y + h), y: x, w: h, h: w };
    case "ccw":
      return { x: y, y: 1 - (x + w), w: h, h: w };
    case "flipH":
      return { x: 1 - (x + w), y, w, h };
    case "flipV":
      return { x, y: 1 - (y + h), w, h };
  }
}

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
