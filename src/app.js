/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// The page: adds images, shows the before and after, runs the batch, and
// offers the results. Pure logic lives in core/ and image/; this file wires
// it to the DOM.
import { buildPdf } from "./core/pdf.js";
import { buildZip } from "./core/zip.js";
import { withOrientation } from "./core/exif.js";
import { formatBytes, percentSaved } from "./core/format.js";
import { outputName, pdfFileName, zipFileName } from "./core/filenames.js";
import {
  ASPECTS,
  applyOp,
  aspectCrop,
  cropRect,
  moveCrop,
  resizeCrop,
  resizeTarget,
  scaleCrop,
  transformCrop,
  transformFor,
} from "./core/geometry.js";
import { defaultRecipe, loadRecipe, normalizeRecipe, outputMime, saveRecipe } from "./core/recipe.js";
import { decodeImage } from "./image/decode.js";
import { encodeCanvas, renderToCanvas } from "./image/render.js";
import { burst, chime } from "./ui/celebrate.js";
import { countTo } from "./ui/counter.js";
import { mountCompare } from "./ui/compare.js";
import { setRingFraction } from "./ui/ring.js";
import { nextFrame, reducedMotion, sleep, withViewTransition } from "./ui/motion.js";
import { initTheme } from "./ui/theme.js";
import { VERSION } from "./version.js";

/** @typedef {import("./image/decode.js").Decoded} Decoded */
/** @typedef {import("./core/recipe.js").Recipe} Recipe */
/** @typedef {import("./core/geometry.js").Crop} Crop */
/** @typedef {import("./core/geometry.js").GeometryOp} GeometryOp */

/**
 * @typedef {object} Result
 * @property {string} name
 * @property {string} mime
 * @property {Blob} blob
 * @property {string} url object URL, revoked when replaced
 * @property {number} width
 * @property {number} height
 * @property {number} [pages] for PDFs
 */

/**
 * @typedef {object} Item
 * @property {number} id
 * @property {string} name
 * @property {number} size bytes as picked
 * @property {'loading' | 'ready' | 'working' | 'done' | 'error'} status
 * @property {string} [error]
 * @property {Decoded | null} decoded
 * @property {string} thumb object URL of a small preview
 * @property {Result | null} result
 * @property {boolean} revealed whether its entrance animation has played
 */

/** @type {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} */
const storage = (() => {
  try {
    window.localStorage.getItem("probe");
    return window.localStorage;
  } catch {
    // Storage blocked (private mode, some embedded views): settings last for this visit only.
    /** @type {Record<string, string>} */
    const memory = {};
    return { getItem: (k) => memory[k] ?? null, setItem: (k, v) => (memory[k] = v) };
  }
})();

/** The celebration's colours come from the theme: safelight red, edge-print amber and print paper. */
function fxColors() {
  const css = getComputedStyle(document.documentElement);
  return ["--mark", "--edge-print", "--paper", "--accent"].map((name) => css.getPropertyValue(name).trim()).filter(Boolean);
}
const STATUS_TEXT = { loading: "Reading", ready: "Ready", working: "Working", done: "Done", error: "Could not process" };

/** @param {string} id */
function $(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}
/** The progress ring's arc, an SVG element. */
const ringArc = () => /** @type {SVGCircleElement} */ (/** @type {unknown} */ ($("ring-arc")));
/** @param {string} id */
const inputOf = (id) => /** @type {HTMLInputElement} */ ($(id));
/** @param {string} id */
const selectOf = (id) => /** @type {HTMLSelectElement} */ ($(id));
/** @param {string} id */
const buttonOf = (id) => /** @type {HTMLButtonElement} */ ($(id));

/**
 * Small DOM builder. Text goes in as text nodes, never as HTML.
 * @param {string} tag
 * @param {Record<string, string>} [attrs]
 * @param {(Node | string)[]} [children]
 * @returns {HTMLElement}
 */
function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

/**
 * Sets an input's value unless the person is typing in it.
 * @param {HTMLInputElement | HTMLSelectElement} el
 * @param {string} value
 */
function syncValue(el, value) {
  if (document.activeElement !== el && el.value !== value) el.value = value;
}

const state = {
  /** @type {Item[]} */
  items: [],
  nextId: 1,
  /** @type {number | null} */
  selected: null,
  /** @type {Recipe} */
  recipe: defaultRecipe(),
  editing: false,
  busy: false,
  /** @type {Result | null} */
  pdf: null,
  previewToken: 0,
  /** @type {string} */
  previewUrl: "",
  /** @type {{ crop: Crop, corner: string | null, x: number, y: number } | null} */
  drag: null,
  sound: storage.getItem("reshape.sound") === "1",
  lastDownload: "",
  lastHead: "",
  /** @type {number} */
  previewTimer: 0,
};

/* ------------------------------------------------------------------ setup */

export function createApp() {
  state.recipe = loadRecipe(storage);
  wire();
  $("app-version").textContent = `version ${VERSION}`;
  renderAll();
  document.body.classList.add("booted");
  if (new URLSearchParams(location.search).has("debug")) exposeDebugApi();
}

function wire() {
  initTheme(buttonOf("theme-toggle"));
  const soundButton = buttonOf("sound-toggle");
  const paintSound = () => {
    soundButton.setAttribute("aria-pressed", String(state.sound));
    (soundButton.querySelector(".label") ?? soundButton).textContent = state.sound ? "Sound on" : "Sound off";
  };
  paintSound();
  soundButton.addEventListener("click", () => {
    state.sound = !state.sound;
    storage.setItem("reshape.sound", state.sound ? "1" : "0");
    paintSound();
  });

  // Adding images.
  const fileInput = inputOf("file-input");
  $("choose-files").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    const files = Array.from(fileInput.files ?? []);
    fileInput.value = "";
    void addFiles(files);
  });
  const drop = $("dropzone");
  drop.addEventListener("dragenter", (e) => {
    e.preventDefault();
    drop.classList.add("dragging");
  });
  drop.addEventListener("dragover", (e) => e.preventDefault());
  drop.addEventListener("dragleave", () => drop.classList.remove("dragging"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("dragging");
    void addFiles(Array.from(e.dataTransfer?.files ?? []));
  });
  // A file dropped outside the drop zone should not replace the page.
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => e.preventDefault());
  $("sample-btn").addEventListener("click", async () => {
    announce("Making two sample photos…");
    void addFiles(await makeSamples());
  });

  $("queue").addEventListener("click", (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    const row = target.closest("[data-id]");
    if (!row) return;
    const id = Number(row.getAttribute("data-id"));
    if (target.closest(".remove")) removeItem(id);
    else if (target.closest(".queue-pick")) selectItem(id);
  });

  // Turning and mirroring.
  /** @type {[string, GeometryOp][]} */
  const ops = [
    ["rotate-left", "ccw"],
    ["rotate-right", "cw"],
    ["flip-h", "flipH"],
    ["flip-v", "flipV"],
  ];
  for (const [id, op] of ops) {
    $(id).addEventListener("click", () => turnOrFlip(op));
  }
  $("geo-reset").addEventListener("click", () =>
    updateRecipe({ geometry: { turns: 0, mirror: false }, crop: null }),
  );

  // Crop.
  $("crop-toggle").addEventListener("click", () => setEditing(!state.editing));
  selectOf("crop-aspect").addEventListener("change", (e) => {
    const value = /** @type {HTMLSelectElement} */ (e.target).value;
    const aspect = ASPECTS[value] ?? null;
    const picture = pictureSizeNow();
    const crop = aspect && picture ? aspectCrop(picture.width, picture.height, aspect) : state.recipe.crop;
    updateRecipe({ cropAspect: value, crop });
  });
  $("crop-reset").addEventListener("click", () => updateRecipe({ crop: null }));
  wireCropFrame();

  // Compare slider.
  mountCompare($("stage"));

  // Resize.
  selectOf("resize-mode").addEventListener("change", (e) => {
    const mode = /** @type {HTMLSelectElement} */ (e.target).value;
    updateRecipe({ resize: { ...state.recipe.resize, mode: /** @type {any} */ (mode) } });
  });
  inputOf("resize-percent").addEventListener("input", (e) => {
    const percent = Number(/** @type {HTMLInputElement} */ (e.target).value);
    updateRecipe({ resize: { ...state.recipe.resize, percent } });
  });
  for (const [id, key] of /** @type {const} */ ([
    ["resize-width", "width"],
    ["resize-height", "height"],
  ])) {
    inputOf(id).addEventListener("change", (e) => {
      const value = Number(/** @type {HTMLInputElement} */ (e.target).value) || 0;
      updateRecipe({ resize: { ...state.recipe.resize, mode: "pixels", [key]: value } });
    });
  }
  inputOf("resize-lock").addEventListener("change", (e) => {
    const lock = /** @type {HTMLInputElement} */ (e.target).checked;
    updateRecipe({ resize: { ...state.recipe.resize, lock } });
  });

  // Save as.
  selectOf("format").addEventListener("change", (e) => {
    updateRecipe({ format: /** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value) });
  });
  inputOf("quality").addEventListener("input", (e) => {
    updateRecipe({ quality: Number(/** @type {HTMLInputElement} */ (e.target).value) });
  });
  selectOf("pdf-page").addEventListener("change", (e) => {
    updateRecipe({ pdfPage: /** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value) });
  });
  inputOf("pdf-name").addEventListener("change", (e) => {
    updateRecipe({ pdfName: /** @type {HTMLInputElement} */ (e.target).value });
  });
  inputOf("suffix").addEventListener("change", (e) => {
    updateRecipe({ suffix: /** @type {HTMLInputElement} */ (e.target).value });
  });

  $("process").addEventListener("click", () => void runBatch());
  $("download-zip").addEventListener("click", () => void downloadZip());
  $("download-files").addEventListener("click", () => void downloadFiles());
  window.addEventListener("resize", () => schedulePreview(120));
}

/** Shows the crop frame: drag to move, drag a corner to resize, or use the keyboard. */
function wireCropFrame() {
  const frame = $("crop-frame");
  const box = $("preview-box");
  frame.addEventListener("pointerdown", (e) => {
    if (!state.editing || e.button !== 0) return;
    const target = /** @type {HTMLElement} */ (e.target);
    const corner = target.closest(".handle")?.getAttribute("data-corner") ?? null;
    frame.setPointerCapture(e.pointerId);
    state.drag = { crop: currentCrop(), corner, x: e.clientX, y: e.clientY };
    frame.focus({ preventScroll: true });
    e.preventDefault();
  });
  frame.addEventListener("pointermove", (e) => {
    const drag = state.drag;
    if (!drag) return;
    const rect = box.getBoundingClientRect();
    const dx = (e.clientX - drag.x) / rect.width;
    const dy = (e.clientY - drag.y) / rect.height;
    const { width: W, height: H } = pictureSizeNow() ?? { width: 1, height: 1 };
    const aspect = currentAspect();
    const crop = drag.corner
      ? resizeCrop(drag.crop, /** @type {'nw' | 'ne' | 'sw' | 'se'} */ (drag.corner), dx, dy, W, H, aspect)
      : moveCrop(drag.crop, dx, dy);
    state.recipe.crop = crop;
    paintFrame(crop);
  });
  const finish = (/** @type {PointerEvent} */ e) => {
    if (!state.drag) return;
    state.drag = null;
    if (frame.hasPointerCapture(e.pointerId)) frame.releasePointerCapture(e.pointerId);
    persist();
    refreshControls();
  };
  frame.addEventListener("pointerup", finish);
  frame.addEventListener("pointercancel", finish);
  frame.addEventListener("keydown", (e) => {
    if (!state.editing) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const { width: W, height: H } = pictureSizeNow() ?? { width: 1, height: 1 };
    const crop = currentCrop();
    let next = crop;
    switch (e.key) {
      case "ArrowLeft":
        next = moveCrop(crop, -step, 0);
        break;
      case "ArrowRight":
        next = moveCrop(crop, step, 0);
        break;
      case "ArrowUp":
        next = moveCrop(crop, 0, -step);
        break;
      case "ArrowDown":
        next = moveCrop(crop, 0, step);
        break;
      case "+":
      case "=":
        next = scaleCrop(crop, 1.05, W, H, currentAspect());
        break;
      case "-":
      case "_":
        next = scaleCrop(crop, 1 / 1.05, W, H, currentAspect());
        break;
      default:
        return;
    }
    e.preventDefault();
    state.recipe.crop = next;
    paintFrame(next);
    persist();
    refreshControls();
  });
}

/* ------------------------------------------------------------ images in */

/** @param {File[]} files */
async function addFiles(files) {
  const images = files.filter((f) => f.size > 0);
  if (images.length === 0) {
    announce("No images were picked. Choose JPEG, PNG or WebP files.", true);
    return;
  }
  let failed = 0;
  let lastError = "";
  for (const file of images) {
    const item = /** @type {Item} */ ({
      id: state.nextId++,
      name: file.name || "image",
      size: file.size,
      status: "loading",
      decoded: null,
      thumb: "",
      result: null,
      revealed: false,
    });
    state.items.push(item);
    renderQueue();
    try {
      item.decoded = await decodeImage(file);
      item.thumb = await makeThumb(item.decoded);
      item.status = "ready";
      if (state.selected === null) state.selected = item.id;
    } catch (err) {
      failed++;
      lastError = err instanceof Error ? err.message : String(err);
      state.items = state.items.filter((i) => i !== item);
    }
    renderQueue();
    refreshControls();
  }
  if (failed) announce(failed === images.length ? lastError : `${failed} file(s) could not be read. ${lastError}`, true);
  else announce(`${images.length} ${images.length === 1 ? "image" : "images"} added.`);
  if (state.selected !== null) selectItem(state.selected);
}

/**
 * A small preview of the picture, already turned to its right orientation.
 * @param {Decoded} d
 */
async function makeThumb(d) {
  const { canvas } = renderToCanvas(d, defaultRecipe(), { maxSide: 160 });
  const blob = await encodeCanvas(canvas, "image/jpeg", 0.8);
  return URL.createObjectURL(blob);
}

/** Two sample photos: a PNG, and a JPEG that is stored sideways with an orientation tag, as phones save them. */
async function makeSamples() {
  const landscape = document.createElement("canvas");
  landscape.width = 1600;
  landscape.height = 1200;
  const lc = /** @type {CanvasRenderingContext2D} */ (landscape.getContext("2d"));
  const sky = lc.createLinearGradient(0, 0, 1600, 1200);
  sky.addColorStop(0, "#F7C873");
  sky.addColorStop(1, "#3E7CB1");
  lc.fillStyle = sky;
  lc.fillRect(0, 0, 1600, 1200);
  lc.fillStyle = "#0B7A6F";
  lc.beginPath();
  lc.arc(1150, 420, 260, 0, Math.PI * 2);
  lc.fill();
  lc.fillStyle = "rgba(255,255,255,0.45)";
  for (let i = 0; i < 40; i++) lc.fillRect((i * 97) % 1600, (i * 53) % 1200, 60 + (i % 5) * 20, 6);
  const png = await encodeCanvas(landscape, "image/png");

  // An upright portrait, stored turned a quarter turn with orientation 6 (the way phones save them).
  const upright = document.createElement("canvas");
  upright.width = 1200;
  upright.height = 1600;
  const uc = /** @type {CanvasRenderingContext2D} */ (upright.getContext("2d"));
  const g = uc.createLinearGradient(0, 0, 0, 1600);
  g.addColorStop(0, "#F3EEDF");
  g.addColorStop(1, "#2D5F5A");
  uc.fillStyle = g;
  uc.fillRect(0, 0, 1200, 1600);
  uc.fillStyle = "#E9617A";
  uc.fillRect(0, 0, 220, 220); // marks the top left corner, so a wrong turn is easy to spot
  uc.fillStyle = "#F2B84B";
  uc.beginPath();
  uc.arc(600, 800, 380, 0, Math.PI * 2);
  uc.fill();
  const stored = document.createElement("canvas");
  stored.width = 1600;
  stored.height = 1200;
  const sc = /** @type {CanvasRenderingContext2D} */ (stored.getContext("2d"));
  sc.setTransform(0, -1, 1, 0, 0, 1200);
  sc.drawImage(upright, 0, 0);
  const jpeg = new Uint8Array(await (await encodeCanvas(stored, "image/jpeg", 0.92)).arrayBuffer());
  const tagged = withOrientation(jpeg, 6);
  return [
    new File([/** @type {BlobPart} */ (png)], "sample-landscape.png", { type: "image/png" }),
    new File([/** @type {BlobPart} */ (tagged)], "sample-phone-portrait.jpg", { type: "image/jpeg" }),
  ];
}

/* ---------------------------------------------------------- selection */

/** @returns {Item | null} */
function selectedItem() {
  return state.items.find((i) => i.id === state.selected && i.decoded) ?? null;
}

/** @param {number} id */
function selectItem(id) {
  state.selected = id;
  withViewTransition(() => {
    renderQueue();
    refreshControls();
  });
  schedulePreview(0);
}

/** @param {number} id */
function removeItem(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item || state.busy) return;
  URL.revokeObjectURL(item.thumb);
  if (item.result) URL.revokeObjectURL(item.result.url);
  state.items = state.items.filter((i) => i !== item);
  if (state.selected === id) state.selected = state.items.find((i) => i.decoded)?.id ?? null;
  if (state.pdf) {
    URL.revokeObjectURL(state.pdf.url);
    state.pdf = null;
  }
  announce(`Removed ${item.name}.`);
  renderAll();
  schedulePreview(0);
}

/* ------------------------------------------------------------ recipe */

/**
 * @param {Partial<Recipe>} patch
 */
function updateRecipe(patch) {
  state.recipe = normalizeRecipe({ ...state.recipe, ...patch });
  persist();
  refreshControls();
  schedulePreview();
}

function persist() {
  try {
    saveRecipe(storage, state.recipe);
  } catch {
    // Saving is a convenience; the batch still works without it.
  }
}

/** @param {GeometryOp} op */
function turnOrFlip(op) {
  const geometry = applyOp(state.recipe.geometry, op);
  // The crop is turned along with the picture, so the same part stays selected.
  const crop = state.recipe.crop ? transformCrop(state.recipe.crop, op) : null;
  updateRecipe({ geometry, crop });
}

/** @param {Decoded | null | undefined} d @param {Recipe} recipe */
function outputSizeFor(d, recipe) {
  if (!d) return null;
  const geo = transformFor(d.width, d.height, d.orientation, recipe.geometry);
  const crop = cropRect(geo.width, geo.height, recipe.crop);
  return resizeTarget(crop.sw, crop.sh, recipe.resize);
}

/**
 * The picture's size after turning, before cropping: the space the crop is measured in.
 * @returns {{ width: number, height: number } | null}
 */
function pictureSizeNow() {
  const d = selectedItem()?.decoded;
  if (!d) return null;
  const geo = transformFor(d.width, d.height, d.orientation, state.recipe.geometry);
  return { width: geo.width, height: geo.height };
}

/** The aspect the crop should keep (width over height), or null for free. */
function currentAspect() {
  return ASPECTS[state.recipe.cropAspect] ?? null;
}

/** @returns {Crop} the crop in use: the saved one, or the whole picture */
function currentCrop() {
  return state.recipe.crop ?? { x: 0, y: 0, w: 1, h: 1 };
}

/** @param {boolean} on */
function setEditing(on) {
  if (!selectedItem()) return;
  state.editing = on;
  withViewTransition(() => {
    $("stage").classList.toggle("editing", on);
    $("crop-frame").hidden = !on;
    $("crop-toggle").setAttribute("aria-pressed", String(on));
    ($("crop-toggle").querySelector(".label") ?? $("crop-toggle")).textContent = on ? "Done cropping" : "Crop";
    refreshControls();
  });
  schedulePreview(0);
}

/* ------------------------------------------------------------ preview */

/** @param {number} [delay] */
function schedulePreview(delay = 160) {
  clearTimeout(state.previewTimer);
  state.previewTimer = window.setTimeout(() => void refreshPreview(), delay);
}

async function refreshPreview() {
  const token = ++state.previewToken;
  const item = selectedItem();
  const preview = $("preview");
  preview.hidden = !item;
  $("preview-empty").hidden = !!item;
  if (!item || !item.decoded) {
    renderEstimate(null, null);
    refreshControls();
    return;
  }
  const d = item.decoded;
  const recipe = state.recipe;
  try {
    if (state.editing) {
      // Editing: the whole picture, turned as the user sees it, with the frame on top.
      const before = renderToCanvas(d, recipe, { ignoreCrop: true, ignoreResize: true, maxSide: 1000 });
      showBefore(before.canvas, before.width, before.height);
      paintFrame(currentCrop());
      renderEstimate(item, null);
      refreshControls();
      return;
    }
    const before = renderToCanvas(d, recipe, { maxSide: 1000 });
    showBefore(before.canvas, before.width, before.height);
    const mime = recipe.format === "pdf" ? "image/jpeg" : outputMime(recipe.format, d.mime);
    const full = renderToCanvas(d, recipe, { opaque: mime === "image/jpeg" });
    const blob = await encodeCanvas(full.canvas, mime, recipe.quality / 100);
    if (token !== state.previewToken) return;
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = URL.createObjectURL(blob);
    const afterImg = /** @type {HTMLImageElement} */ ($("after-img"));
    afterImg.src = state.previewUrl;
    afterImg.alt = `${item.name} after processing`;
    $("preview-meta").textContent = `${full.width} × ${full.height} px · ${mime.replace("image/", "").toUpperCase()}`;
    renderEstimate(item, blob.size + (recipe.format === "pdf" ? 1024 : 0));
  } catch (err) {
    announce(err instanceof Error ? err.message : "The preview could not be drawn.", true);
  }
  refreshControls();
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {number} width
 * @param {number} height
 */
function showBefore(canvas, width, height) {
  const slot = $("before-slot");
  canvas.className = "stage-media";
  canvas.setAttribute("aria-label", "Original picture");
  slot.replaceChildren(canvas);
  // Set on the preview, so the easel (and its crop marks) and the picture share the shape.
  $("preview").style.setProperty("--ar", String(width / height));
}

/**
 * Paints the crop frame at a crop rectangle.
 * @param {Crop} crop
 */
function paintFrame(crop) {
  const frame = $("crop-frame");
  frame.style.setProperty("--cx", `${crop.x * 100}%`);
  frame.style.setProperty("--cy", `${crop.y * 100}%`);
  frame.style.setProperty("--cw", `${crop.w * 100}%`);
  frame.style.setProperty("--ch", `${crop.h * 100}%`);
  const picture = pictureSizeNow() ?? { width: 1, height: 1 };
  const pxW = Math.round(crop.w * picture.width);
  const pxH = Math.round(crop.h * picture.height);
  frame.setAttribute("aria-valuetext", `${pxW} by ${pxH} pixels`);
}

/**
 * @param {Item | null} item
 * @param {number | null} bytes estimated output size, or null if not known yet
 */
function renderEstimate(item, bytes) {
  const bytesEl = $("estimate-bytes");
  const savedEl = $("estimate-saved");
  const source = $("estimate-source");
  if (!item) {
    countTo(bytesEl, 0, { format: formatBytes });
    savedEl.textContent = "";
    source.textContent = "Choose an image to see its estimated size.";
    return;
  }
  if (state.editing) {
    savedEl.textContent = "";
    source.textContent = "Finish cropping to see the estimated size.";
    return;
  }
  if (bytes === null) {
    source.textContent = "Estimating…";
    return;
  }
  countTo(bytesEl, bytes, { format: formatBytes });
  const pct = percentSaved(item.size, bytes);
  savedEl.textContent = pct >= 0 ? `${pct}% smaller` : `${-pct}% larger`;
  source.textContent = `Estimated from ${item.name}, which is ${formatBytes(item.size)}. A batch total is roughly this per image.`;
}

/* -------------------------------------------------------------- batch */

async function runBatch() {
  if (state.busy) return;
  const ready = state.items.filter((i) => i.decoded && i.status !== "loading");
  if (ready.length === 0) {
    announce("Add some images first.", true);
    return;
  }
  const recipe = state.recipe;
  const isPdf = recipe.format === "pdf";
  const quality = recipe.quality / 100;
  state.busy = true;
  if (state.editing) setEditing(false);
  if (state.pdf) {
    URL.revokeObjectURL(state.pdf.url);
    state.pdf = null;
  }
  for (const item of ready) {
    if (item.result) URL.revokeObjectURL(item.result.url);
    item.result = null;
    item.status = "ready";
    item.error = undefined;
  }
  setRingFraction(ringArc(), 0);
  $("ring-text").textContent = `0/${ready.length}`;
  announce(`Working on ${ready.length} ${ready.length === 1 ? "image" : "images"}…`);
  refreshControls();
  renderQueue();

  /** @type {Set<string>} */
  const taken = new Set();
  /** @type {{ jpeg: Uint8Array, width: number, height: number }[]} */
  const pages = [];
  let done = 0;
  let failed = 0;
  for (const item of ready) {
    item.status = "working";
    renderQueue();
    try {
      const d = /** @type {Decoded} */ (item.decoded);
      if (isPdf) {
        const r = renderToCanvas(d, recipe, { opaque: true });
        const blob = await encodeCanvas(r.canvas, "image/jpeg", quality);
        pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: r.width, height: r.height });
      } else {
        const mime = outputMime(recipe.format, d.mime);
        const r = renderToCanvas(d, recipe, { opaque: mime === "image/jpeg" });
        const blob = await encodeCanvas(r.canvas, mime, quality);
        const name = outputName(item.name, mime, { suffix: recipe.suffix, taken });
        item.result = { name, mime, blob, url: URL.createObjectURL(blob), width: r.width, height: r.height };
      }
      item.status = "done";
    } catch (err) {
      item.status = "error";
      item.error = err instanceof Error ? err.message : String(err);
      failed++;
    }
    done++;
    setRingFraction(ringArc(), done / ready.length);
    $("ring-text").textContent = `${done}/${ready.length}`;
    renderQueue();
    await nextFrame();
  }

  if (isPdf && pages.length > 0) {
    const bytes = buildPdf(pages, { mode: recipe.pdfPage, title: recipe.pdfName, date: new Date() });
    const blob = new Blob([/** @type {BlobPart} */ (bytes)], { type: "application/pdf" });
    const first = pages[0];
    state.pdf = {
      name: pdfFileName(recipe.pdfName),
      mime: "application/pdf",
      blob,
      url: URL.createObjectURL(blob),
      width: first.width,
      height: first.height,
      pages: pages.length,
    };
  }
  state.busy = false;
  renderAll();

  const made = isPdf ? (state.pdf ? 1 : 0) : ready.length - failed;
  if (made > 0) {
    if (!reducedMotion()) {
      const rect = $("process").getBoundingClientRect();
      burst(/** @type {HTMLCanvasElement} */ ($("fx")), { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, colors: fxColors() });
    }
    if (state.sound) chime();
  }
  const summary = isPdf
    ? `PDF ready with ${pages.length} ${pages.length === 1 ? "page" : "pages"}.`
    : `Done: ${ready.length - failed} of ${ready.length} processed.`;
  announce(failed ? `${summary} ${failed} could not be processed.` : summary, failed > 0);
  $("results").scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
}

async function downloadZip() {
  const entries = resultEntries();
  if (entries.length === 0) return;
  const zip = buildZip(await Promise.all(entries.map(async (r) => ({ name: r.name, data: new Uint8Array(await r.blob.arrayBuffer()) }))));
  downloadBlob(new Blob([/** @type {BlobPart} */ (zip)], { type: "application/zip" }), zipFileName());
}

async function downloadFiles() {
  const entries = resultEntries();
  for (let i = 0; i < entries.length; i++) {
    const r = entries[i];
    downloadBlob(r.blob, r.name);
    if (i < entries.length - 1) await sleep(250); // browsers ask before many quick downloads
  }
}

/** @returns {Result[]} */
function resultEntries() {
  if (state.pdf) return [state.pdf];
  return state.items.flatMap((i) => (i.result ? [i.result] : []));
}

/**
 * @param {Blob} blob
 * @param {string} name
 */
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name, hidden: "" });
  document.body.append(a);
  a.click();
  a.remove();
  state.lastDownload = name;
  void blob.slice(0, 2).text().then((head) => (state.lastHead = head));
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* ------------------------------------------------------------- render */

function renderAll() {
  renderQueue();
  renderResults();
  refreshControls();
}

function renderQueue() {
  const list = $("queue");
  const rows = state.items.map((item, index) => {
    const selected = item.id === state.selected;
    const li = h("li", { class: "queue-row", "data-id": String(item.id) });
    if (!item.revealed) {
      li.classList.add("reveal");
      li.style.setProperty("--i", String(index));
      item.revealed = true;
    }
    const thumb = document.createElement(item.thumb ? "img" : "span");
    thumb.className = item.thumb ? "thumb" : "thumb skeleton";
    if (item.thumb && thumb instanceof HTMLImageElement) {
      thumb.alt = "";
      thumb.onload = () => thumb.classList.add("loaded");
      thumb.src = item.thumb;
      if (thumb.complete) thumb.classList.add("loaded");
    }
    const status = item.status === "error" ? `Could not process: ${item.error ?? "unknown error"}` : STATUS_TEXT[item.status];
    const pick = h("button", {
      type: "button",
      class: `queue-pick${item.status === "done" ? " is-done" : ""}`,
      "aria-pressed": String(selected),
      "aria-label": `Preview ${item.name}, ${formatBytes(item.size)}, ${status}`,
      ...(item.decoded ? {} : { disabled: "" }),
    }, [
      // One frame of film: sprocket holes, the edge number (a CSS counter), the picture, and the pencil mark.
      h("span", { class: "film" }, [h("span", { class: "edge", "aria-hidden": "true" }), thumb, h("span", { class: "pencil", "aria-hidden": "true" })]),
      h("span", { class: "queue-text" }, [
        h("span", { class: "queue-name", title: item.name }, [item.name]),
        h("span", { class: "queue-meta" }, [
          `${formatBytes(item.size)}${item.decoded ? ` · ${item.decoded.width} × ${item.decoded.height}` : ""}`,
        ]),
      ]),
      h("span", { class: `chip chip-${item.status}`, "aria-hidden": "true" }, [status]),
    ]);
    if (item.status === "done") pick.firstElementChild?.append(doneCheck());
    const remove = h("button", {
      type: "button",
      class: "icon-button remove",
      "aria-label": `Remove ${item.name}`,
      title: "Remove",
      ...(state.busy ? { disabled: "" } : {}),
    }, [icon("x")]);
    li.append(pick, remove);
    return li;
  });
  list.replaceChildren(...rows);
  $("queue-empty").hidden = state.items.length > 0;
  list.hidden = state.items.length === 0;
}

/**
 * An icon from the sprite in index.html.
 * @param {string} name
 */
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

/** A check mark that draws itself in on the frame when an image is done. */
function doneCheck() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "done-mark");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M5 12.5l4.2 4.2L19 7");
  svg.append(path);
  return svg;
}

function renderResults() {
  const list = $("results");
  /** @type {HTMLElement[]} */
  const rows = [];
  if (state.pdf) {
    const pdf = state.pdf;
    rows.push(resultRow({ name: pdf.name, url: pdf.url, before: totalOriginals(), after: pdf.blob.size, label: `PDF, ${pdf.pages} ${pdf.pages === 1 ? "page" : "pages"}`, icon: "PDF", index: 0 }));
  } else {
    let index = 0;
    for (const item of state.items) {
      if (!item.result) continue;
      rows.push(resultRow({ name: item.result.name, url: item.result.url, before: item.size, after: item.result.blob.size, label: `${item.result.width} × ${item.result.height} px`, icon: "", index: index++ }));
    }
  }
  list.replaceChildren(...rows);
  $("results-empty").hidden = rows.length > 0;
  list.hidden = rows.length === 0;
  renderTotals();
}

/** @returns {number} */
function totalOriginals() {
  return state.items.filter((i) => i.status === "done").reduce((sum, i) => sum + i.size, 0);
}

/**
 * @param {{ name: string, url: string, before: number, after: number, label: string, icon: string, index: number }} r
 */
function resultRow(r) {
  const pct = percentSaved(r.before, r.after);
  const li = h("li", { class: "result-row reveal" });
  li.style.setProperty("--i", String(r.index));
  // A small print with a paper border; the picture develops up from black.
  const thumb = h("span", { class: "print" }, [
    r.icon ? h("span", { class: "thumb doc", "aria-hidden": "true" }, [r.icon]) : h("img", { class: "thumb", alt: "", src: r.url }),
  ]);
  const bars = h("div", { class: "bars", role: "img", "aria-label": `${formatBytes(r.before)} before, ${formatBytes(r.after)} after` });
  const before = h("span", { class: "bar bar-before" });
  const after = h("span", { class: "bar bar-after" });
  bars.append(before, after);
  const change = pct >= 0 ? `${pct}% smaller` : `${-pct}% larger`;
  li.append(
    thumb,
    h("div", { class: "result-text" }, [
      h("p", { class: "result-name" }, [r.name]),
      h("p", { class: "result-meta" }, [`${formatBytes(r.before)} to ${formatBytes(r.after)} · ${change} · ${r.label}`]),
      bars,
    ]),
    h("a", { class: "button ghost small", href: r.url, download: r.name }, [icon("download"), "Download"]),
  );
  // The bars draw in: start empty, then grow to their values on the next frames.
  after.style.setProperty("--w", "0%");
  before.style.setProperty("--w", "100%");
  const target = `${Math.max(2, Math.min(100, r.before > 0 ? (r.after / r.before) * 100 : 100))}%`;
  requestAnimationFrame(() => requestAnimationFrame(() => after.style.setProperty("--w", target)));
  return li;
}

function renderTotals() {
  const before = totalOriginals();
  const after = state.pdf ? state.pdf.blob.size : state.items.reduce((sum, i) => sum + (i.result ? i.result.blob.size : 0), 0);
  countTo($("total-before"), before, { format: formatBytes });
  countTo($("total-after"), after, { format: formatBytes });
  const saved = percentSaved(before, after);
  countTo($("total-saved"), Math.max(0, saved), { format: (n) => `${Math.round(n)}%` });
}

/** Brings every control in line with the recipe and the selection. */
function refreshControls() {
  const r = state.recipe;
  const item = selectedItem();
  const hasItems = state.items.some((i) => i.decoded);
  const hasResults = resultEntries().length > 0;

  syncValue(selectOf("format"), r.format);
  const quality = inputOf("quality");
  syncValue(quality, String(r.quality));
  quality.disabled = r.format === "png";
  $("quality-out").textContent = `${r.quality}`;
  $("quality-hint").textContent =
    r.format === "png"
      ? "PNG is lossless, so quality doesn't change the file."
      : r.quality >= 85
        ? "Highest detail, larger files."
        : r.quality >= 60
          ? "A balanced choice for most photos."
          : "Smallest files; fine detail may soften.";
  $("pdf-options").hidden = r.format !== "pdf";
  syncValue(selectOf("pdf-page"), r.pdfPage);
  syncValue(inputOf("pdf-name"), r.pdfName);
  syncValue(inputOf("suffix"), r.suffix);
  const example = outputName("photo.jpg", r.format === "pdf" ? "image/jpeg" : outputMime(r.format, "image/jpeg"), {
    suffix: r.suffix,
    taken: new Set(),
  });
  $("suffix-example").textContent = `For example, photo.jpg becomes ${example}.`;

  syncValue(selectOf("resize-mode"), r.resize.mode);
  syncValue(inputOf("resize-percent"), String(r.resize.percent));
  $("percent-out").textContent = `${r.resize.percent}%`;
  $("resize-percent-row").hidden = r.resize.mode !== "percent";
  $("resize-pixels-row").hidden = r.resize.mode !== "pixels";
  inputOf("resize-lock").checked = r.resize.lock;
  const size = outputSizeFor(item?.decoded, r);
  const width = inputOf("resize-width");
  const height = inputOf("resize-height");
  syncValue(width, r.resize.width ? String(r.resize.width) : "");
  if (r.resize.lock && size) syncValue(height, String(size.height));
  else syncValue(height, r.resize.height ? String(r.resize.height) : "");
  height.readOnly = r.resize.lock;
  $("resize-output").textContent = size
    ? `Output: ${size.width} × ${size.height} px${size.clamped ? " (limited to the largest size a browser can draw)" : ""}`
    : "Choose an image to see the output size.";

  const aspect = ASPECTS[r.cropAspect] !== undefined ? r.cropAspect : "free";
  syncValue(selectOf("crop-aspect"), aspect);
  buttonOf("crop-toggle").disabled = !item;
  buttonOf("crop-reset").disabled = !r.crop;
  for (const id of ["rotate-left", "rotate-right", "flip-h", "flip-v", "geo-reset"]) buttonOf(id).disabled = !item;
  $("crop-frame").hidden = !state.editing;

  const process = buttonOf("process");
  const count = state.items.filter((i) => i.decoded).length;
  process.disabled = !hasItems || state.busy;
  $("process-label").textContent =
    r.format === "pdf"
      ? `Build a PDF from ${count} ${count === 1 ? "image" : "images"}`
      : `Process ${count} ${count === 1 ? "image" : "images"}`;
  buttonOf("download-zip").disabled = !hasResults || state.busy;
  buttonOf("download-files").disabled = !hasResults || state.busy;
  renderTotals();
}

/**
 * @param {string} message
 * @param {boolean} [isError]
 */
function announce(message, isError = false) {
  const el = $("notice");
  el.textContent = message;
  el.classList.toggle("is-error", isError);
}

/* -------------------------------------------------------- debug (tests) */

function exposeDebugApi() {
  /** @type {any} */ (window).reshape = {
    ready: true,
    addFiles,
    recipe: () => state.recipe,
    ui: () => ({ editing: state.editing, frameHidden: $("crop-frame").hidden, dragging: state.drag !== null }),
    selected: () => state.selected,
    lastDownload: () => state.lastDownload,
    lastHead: () => state.lastHead,
    items: () =>
      state.items.map((i) => ({
        name: i.name,
        status: i.status,
        error: i.error ?? "",
        size: i.size,
        width: i.decoded?.width ?? 0,
        height: i.decoded?.height ?? 0,
        orientation: i.decoded?.orientation ?? 0,
        out: i.result ? { name: i.result.name, mime: i.result.mime, size: i.result.blob.size, width: i.result.width, height: i.result.height } : null,
      })),
    pdf: () => (state.pdf ? { name: state.pdf.name, size: state.pdf.blob.size, pages: state.pdf.pages ?? 0 } : null),
    /** @returns {Promise<string>} */
    pdfHead: async () => (state.pdf ? await state.pdf.blob.slice(0, 8).text() : ""),
    /** @returns {Promise<string>} */
    zipHead: async () => {
      const blob = resultEntries()[0]?.blob;
      return blob ? await blob.slice(0, 2).text() : "";
    },
    /** @returns {Promise<string>} */
    previewSize: async () => $("preview-meta").textContent ?? "",
    selectSample: async () => {
      await addFiles(await makeSamples());
    },
    /** @param {number} p */
    setSplit: (p) => {
      $("stage").style.setProperty("--split", `${p}%`);
    },
  };
}
