/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Draws a decoded picture through the recipe (orientation, turns, mirrors,
// crop, resize) onto a canvas, and encodes the canvas. Re-encoding drops the
// metadata (EXIF, GPS and the rest), because only the pixels are written.
import { compose, cropRect, resizeTarget, scale, transformFor, translate } from "../core/geometry.js";
/** @typedef {import("./decode.js").Decoded} Decoded */
/** @typedef {import("../core/recipe.js").Recipe} Recipe */
/** @typedef {{ canvas: HTMLCanvasElement, width: number, height: number }} Rendered */

/**
 * @param {Decoded} d
 * @param {Recipe} recipe
 * @param {{ opaque?: boolean, ignoreCrop?: boolean, ignoreResize?: boolean, maxSide?: number }} [options]
 *   opaque: paint white first (for JPEG and PDF pages, which have no transparency).
 *   ignoreCrop, ignoreResize: show the picture before those steps (the editor and the "before" view).
 *   maxSide: shrink the canvas for a quick preview; the result is only for looking at.
 * @returns {Rendered}
 */
export function renderToCanvas(d, recipe, options = {}) {
  const geo = transformFor(d.width, d.height, d.orientation, recipe.geometry);
  const crop = options.ignoreCrop
    ? { sx: 0, sy: 0, sw: geo.width, sh: geo.height }
    : cropRect(geo.width, geo.height, recipe.crop);
  const spec = options.ignoreResize ? { ...recipe.resize, mode: /** @type {const} */ ("keep") } : recipe.resize;
  let target = resizeTarget(crop.sw, crop.sh, spec);
  if (options.maxSide && Math.max(target.width, target.height) > options.maxSide) {
    const k = options.maxSide / Math.max(target.width, target.height);
    target = {
      width: Math.max(1, Math.round(target.width * k)),
      height: Math.max(1, Math.round(target.height * k)),
      clamped: target.clamped,
    };
  }

  const canvas = document.createElement("canvas");
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw images.");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (options.opaque) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, target.width, target.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // Stored pixels -> oriented and turned -> cropped -> scaled to the target size.
  const m = compose(
    compose(geo.m, translate(-crop.sx, -crop.sy)),
    scale(target.width / crop.sw, target.height / crop.sh),
  );
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
  ctx.drawImage(d.bitmap, 0, 0);
  return { canvas, width: target.width, height: target.height };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {string} mime image/jpeg, image/webp or image/png
 * @param {number} [quality] 0 to 1, for JPEG and WebP (PNG ignores it)
 * @returns {Promise<Blob>}
 */
export function encodeCanvas(canvas, mime, quality = 1) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob && blob.type === mime) resolve(blob);
        else reject(new Error(`This browser can't save ${mime.replace("image/", "").toUpperCase()} images.`));
      },
      mime,
      quality,
    );
  });
}
