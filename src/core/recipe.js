/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// The settings for a batch ("recipe"): what to do to each image, and what to
// write. Everything from storage is validated, so a damaged or older saved
// copy falls back to safe values rather than breaking the app.
import { ASPECTS, MAX_SIDE, clamp } from "./geometry.js";
import { cleanSuffix } from "./filenames.js";

/** @typedef {import("./geometry.js").GeometryState} GeometryState */
/** @typedef {import("./geometry.js").Crop} Crop */
/** @typedef {'same' | 'jpeg' | 'webp' | 'png' | 'pdf'} OutputFormat */
/** @typedef {'a4' | 'letter' | 'fit'} PageChoice */
/**
 * @typedef {{ mode: 'keep' | 'percent' | 'pixels', percent: number, width: number, height: number, lock: boolean }} ResizeSpec
 * @typedef {{ geometry: GeometryState, crop: Crop | null, resize: ResizeSpec, format: OutputFormat, quality: number, suffix: string, pdfPage: PageChoice, pdfName: string, cropAspect: string }} Recipe
 */

export const STORAGE_KEY = "reshape.recipe";
export const FORMATS = /** @type {const} */ (["same", "jpeg", "webp", "png", "pdf"]);
export const PAGES = /** @type {const} */ (["a4", "letter", "fit"]);

/** @returns {Recipe} */
export function defaultRecipe() {
  return {
    geometry: { turns: 0, mirror: false },
    crop: null,
    resize: { mode: "keep", percent: 50, width: 0, height: 0, lock: true },
    format: "same",
    quality: 82,
    suffix: "-reshaped",
    pdfPage: "a4",
    pdfName: "images",
    cropAspect: "free",
  };
}

/**
 * The MIME type an output is written as.
 * "same" keeps JPEG, WebP and PNG; anything else (GIF, BMP, AVIF) becomes PNG, which loses nothing.
 * @param {OutputFormat} format
 * @param {string} sourceMime
 * @returns {string}
 */
export function outputMime(format, sourceMime) {
  switch (format) {
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "png":
      return "image/png";
    case "pdf":
      return "application/pdf";
    case "same":
      return sourceMime === "image/jpeg" || sourceMime === "image/webp" || sourceMime === "image/png" ? sourceMime : "image/png";
  }
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @param {number} lo
 * @param {number} hi
 */
function intIn(value, fallback, lo, hi) {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return clamp(n, lo, hi);
}

/**
 * Any input becomes a valid Recipe: unknown keys are dropped, bad values fall back to defaults.
 * @param {unknown} input
 * @returns {Recipe}
 */
export function normalizeRecipe(input) {
  const base = defaultRecipe();
  if (!input || typeof input !== "object") return base;
  const r = /** @type {Record<string, any>} */ (input);

  const g = r.geometry && typeof r.geometry === "object" ? r.geometry : {};
  const geometry = { turns: intIn(g.turns, 0, 0, 3), mirror: g.mirror === true };

  let crop = null;
  if (r.crop && typeof r.crop === "object") {
    const c = r.crop;
    const w = typeof c.w === "number" ? clamp(c.w, 0, 1) : 0;
    const h = typeof c.h === "number" ? clamp(c.h, 0, 1) : 0;
    if (w >= 0.05 && h >= 0.05) {
      const x = typeof c.x === "number" ? clamp(c.x, 0, 1 - w) : 0;
      const y = typeof c.y === "number" ? clamp(c.y, 0, 1 - h) : 0;
      crop = { x, y, w, h };
    }
  }

  const z = r.resize && typeof r.resize === "object" ? r.resize : {};
  const resize = {
    mode: /** @type {ResizeSpec['mode']} */ (["keep", "percent", "pixels"].includes(z.mode) ? z.mode : base.resize.mode),
    percent: intIn(z.percent, base.resize.percent, 1, 400),
    width: intIn(z.width, 0, 0, MAX_SIDE),
    height: intIn(z.height, 0, 0, MAX_SIDE),
    lock: typeof z.lock === "boolean" ? z.lock : base.resize.lock,
  };

  return {
    geometry,
    crop,
    resize,
    format: /** @type {OutputFormat} */ (FORMATS.includes(r.format) ? r.format : base.format),
    quality: intIn(r.quality, base.quality, 10, 100),
    suffix: typeof r.suffix === "string" ? cleanSuffix(r.suffix) : base.suffix,
    pdfPage: /** @type {PageChoice} */ (PAGES.includes(r.pdfPage) ? r.pdfPage : base.pdfPage),
    pdfName: typeof r.pdfName === "string" ? r.pdfName.slice(0, 80) : base.pdfName,
    cropAspect: typeof r.cropAspect === "string" && Object.hasOwn(ASPECTS, r.cropAspect) ? r.cropAspect : base.cropAspect,
  };
}

/**
 * Reads the saved recipe. Missing, unreadable or damaged data gives the defaults.
 * @param {{ getItem(key: string): string | null }} storage
 * @returns {Recipe}
 */
export function loadRecipe(storage) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return defaultRecipe();
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 1) return defaultRecipe();
    return normalizeRecipe(parsed.recipe);
  } catch {
    return defaultRecipe();
  }
}

/**
 * @param {{ setItem(key: string, value: string): void }} storage
 * @param {Recipe} recipe
 */
export function saveRecipe(storage, recipe) {
  storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, recipe: normalizeRecipe(recipe) }));
}
