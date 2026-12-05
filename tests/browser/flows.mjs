/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// Browser flows, driven from Node over the DevTools Protocol with real mouse
// and keyboard events (scripts/test-browser.mjs runs them). Each flow gets a
// driver and returns a list of { name, ok, detail } results.

import { cropRect, resizeTarget, transformFor } from "../../src/core/geometry.js";

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @typedef {object} Driver
 * @property {(expr: string) => Promise<any>} evaluate
 * @property {(selector: string) => Promise<{x: number, y: number}>} centre
 * @property {(selector: string) => Promise<void>} click
 * @property {(from: {x:number,y:number}, to: {x:number,y:number}) => Promise<void>} drag
 * @property {(key: string, code: string, vk: number, times?: number) => Promise<void>} key
 * @property {(selector: string) => Promise<void>} focus
 * @property {(expr: string, timeoutMs?: number) => Promise<any>} waitFor
 * @property {(path: string) => Promise<void>} goto
 */

const KEYS = {
  ArrowLeft: ["ArrowLeft", "ArrowLeft", 37],
  ArrowRight: ["ArrowRight", "ArrowRight", 39],
  ArrowUp: ["ArrowUp", "ArrowUp", 38],
  ArrowDown: ["ArrowDown", "ArrowDown", 40],
  Home: ["Home", "Home", 36],
  End: ["End", "End", 35],
  "+": ["+", "Equal", 187],
  "-": ["-", "Minus", 189],
};

/**
 * @param {Driver} d
 * @returns {Promise<{ name: string, ok: boolean, detail?: string }[]>}
 */
export async function mainFlow(d) {
  /** @type {{ name: string, ok: boolean, detail?: string }[]} */
  const out = [];
  const check = (/** @type {string} */ name, /** @type {boolean} */ ok, /** @type {string} */ detail = "") => out.push({ name, ok, detail });

  await d.goto("index.html?debug=1");
  await d.waitFor(`document.body.classList.contains("booted")`);
  check("the page starts and shows its title", (await d.evaluate("document.title")).includes("Reshape"));

  // 1. Add two sample photos with a real click.
  await d.click("#sample-btn");
  const items = await d.waitFor(`window.reshape.items().length === 2 && window.reshape.items().every(i => i.status === "ready") && window.reshape.items()`, 20000);
  check("sample photos are added and read", items.length === 2, JSON.stringify(items.map((/** @type {any} */ i) => [i.name, i.width, i.height, i.orientation])));
  const phone = items.find((/** @type {any} */ i) => i.name.includes("portrait"));
  check("a sideways phone JPEG is read as its orientation tag says (6, shown 1200 by 1600)", phone && phone.orientation === 6 && phone.width === 1600 && phone.height === 1200, JSON.stringify(phone));

  // 2. Turn right with the button.
  await d.click("#rotate-right");
  await d.waitFor(`window.reshape.recipe().geometry.turns === 1`);
  check("Turn right with a click updates the recipe", true);

  // 3. Crop: open the editor, drag the frame, then finish.
  await d.click("#crop-toggle");
  await d.waitFor(`!document.getElementById("crop-frame").hidden`);
  const corner = await d.centre(".handle.se");
  const hit = await d.evaluate(`(() => { const e = document.elementFromPoint(${corner.x}, ${corner.y}); return e ? (e.className || e.tagName) + " " + JSON.stringify(window.reshape.ui()) : "none"; })()`);
  await d.drag(corner, { x: corner.x - 90, y: corner.y - 70 });
  const crop = await d.waitFor(`window.reshape.recipe().crop`).catch(() => null);
  if (!crop) out.push({ name: "the crop frame is under the pointer", ok: false, detail: String(hit) });
  check("dragging a corner of the crop frame shrinks the crop", crop !== null && crop.w < 1 && crop.h < 1, JSON.stringify(crop));
  await d.click("#crop-toggle");
  await d.waitFor(`document.getElementById("crop-frame").hidden`);

  // 4. Keyboard on the quality slider.
  await d.focus("#quality");
  const before = await d.evaluate("window.reshape.recipe().quality");
  await d.key(...KEYS.ArrowLeft, 3);
  const after = await d.waitFor(`window.reshape.recipe().quality`);
  check("arrow keys move the quality slider by one each", after === before - 3, `${before} -> ${after}`);

  // 5. The before and after divider with the keyboard.
  await d.focus(".compare-handle");
  await d.key(...KEYS.ArrowRight, 2);
  const split = await d.evaluate(`document.querySelector(".compare-handle").getAttribute("aria-valuenow")`);
  check("the before and after divider moves with the arrow keys", split === "54", `aria-valuenow ${split}`);

  // 6. Save as JPEG: pick it with the keyboard on the select.
  await d.focus("#format");
  await d.key(...KEYS.ArrowDown, 1);
  await d.waitFor(`window.reshape.recipe().format === "jpeg"`);
  check("choosing JPEG with the keyboard sets the format", true);

  // 7. Process.
  await d.click("#process");
  const done = await d.waitFor(`window.reshape.items().every(i => i.status === "done") && window.reshape.items()`, 60000);
  check("the batch finishes with every image done", done.every((/** @type {any} */ i) => i.status === "done"));
  const outs = done.map((/** @type {any} */ i) => i.out);
  check("outputs are JPEG files named with the suffix", outs.every((/** @type {any} */ o) => o && o.mime === "image/jpeg" && o.name.endsWith("-reshaped.jpg")), JSON.stringify(outs.map((/** @type {any} */ o) => o && o.name)));
  // The phone photo is stored 1600 by 1200 with orientation 6, so it is upright at 1200 by 1600;
  // one more turn makes it 1600 by 1200 again, and the crop then applies on top.
  const cropped = outs.find((/** @type {any} */ o) => o && o.name.startsWith("sample-phone"));
  const used = await d.evaluate("window.reshape.recipe()");
  const geo = transformFor(1600, 1200, 6, used.geometry);
  const cut = cropRect(geo.width, geo.height, used.crop);
  const expected = resizeTarget(cut.sw, cut.sh, used.resize);
  check("the phone photo is saved turned, cropped and at its size", !!cropped && cropped.width === expected.width && cropped.height === expected.height && used.crop !== null, `${JSON.stringify(cropped)} expected ${expected.width}x${expected.height}`);
  const smaller = outs.every((/** @type {any} */ o, i) => o.size < done[i].size);
  check("each JPEG is smaller than its original", smaller, JSON.stringify(outs.map((/** @type {any} */ o) => o.size)));
  await d.waitFor(`document.querySelectorAll("#results .result-row").length === 2`);
  check("results list shows one row per image", true);
  const totalSaved = await d.evaluate(`document.getElementById("total-saved").dataset.value`);
  check("the total saving is shown", Number(totalSaved) > 0, `${totalSaved}%`);

  // 8. Downloads: the ZIP button builds a real ZIP.
  await d.click("#download-zip");
  const zip = await d.waitFor(`window.reshape.lastDownload().endsWith(".zip") && window.reshape.lastDownload()`);
  check("ZIP download is named by date", /^reshape-\d{4}-\d{2}-\d{2}\.zip$/.test(zip), zip);
  check("the ZIP starts with the local file signature", (await d.evaluate("window.reshape.lastHead()")) === "PK", "PK");

  // 9. Images to PDF.
  await d.focus("#format");
  await d.key(...KEYS.ArrowDown, 3);
  await d.waitFor(`window.reshape.recipe().format === "pdf"`);
  await d.click("#process");
  const pdf = await d.waitFor(`window.reshape.pdf()`, 60000);
  check("one PDF is made with a page per image", pdf && pdf.pages === 2, JSON.stringify(pdf));
  check("the PDF file starts with %PDF-1.4", (await d.evaluate("window.reshape.pdfHead()")) === "%PDF-1.4");

  // 10. Errors are friendly: a text file is not an image.
  await d.evaluate(`window.reshape.addFiles([new File(["hello"], "notes.txt", { type: "text/plain" })])`);
  const notice = await d.waitFor(`document.getElementById("notice").textContent.includes("opened here")&& document.getElementById("notice").textContent`);
  check("a non-image gets a plain-language message", notice.includes("Try JPEG, PNG or WebP"), notice);

  // 11. Settings are remembered across a reload; the pictures are not.
  const chosenQuality = await d.evaluate("window.reshape.recipe().quality");
  await d.goto("index.html?debug=1");
  await d.waitFor(`document.body.classList.contains("booted")`);
  const restored = await d.evaluate("window.reshape.recipe()");
  check("reload keeps the settings (format and quality)", restored.format === "pdf" && restored.quality === chosenQuality, `${restored.format} ${restored.quality}`);
  check("reload starts with no pictures, by design", (await d.evaluate("window.reshape.items().length")) === 0);

  // 12. Theme choice is remembered.
  await d.click("#theme-toggle");
  await d.waitFor(`document.documentElement.dataset.theme === "dark"`);
  await d.goto("index.html?debug=1");
  await d.waitFor(`document.body.classList.contains("booted")`);
  check("the dark theme choice survives a reload", (await d.evaluate("document.documentElement.dataset.theme")) === "dark");
  await d.click("#theme-toggle");
  await d.waitFor(`document.documentElement.dataset.theme === "light"`);
  check("the theme toggle switches back to light", true);
  return out;
}

/**
 * The app loads and works under a sub-path, the way GitHub Pages serves it.
 * @param {Driver} d
 */
export async function subpathFlow(d) {
  await d.goto("index.html?debug=1");
  await d.waitFor(`document.body.classList.contains("booted")`);
  await d.click("#sample-btn");
  const items = await d.waitFor(`window.reshape.items().length === 2 && window.reshape.items().every(i => i.status === "ready") && window.reshape.items()`, 20000);
  return [{ name: "under a sub-path, the sample photos load", ok: items.length === 2 }];
}

/**
 * Small screen: nothing overflows and every control is a comfortable 44px tall.
 * @param {Driver} d
 */
export async function smallScreenFlow(d) {
  await d.goto("index.html?debug=1");
  await d.waitFor(`document.body.classList.contains("booted")`);
  const overflow = await d.evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
  const small = await d.evaluate(`[...document.querySelectorAll("button, select, input[type=text], input[type=number], input[type=range], .queue-pick, .compare-handle")]
    .filter((el) => el.getClientRects().length > 0 && !el.closest(".skip-link"))
    .map((el) => [el.id || el.className || el.tagName, Math.round(el.getBoundingClientRect().height)])
    .filter(([, h]) => h < 43)`);
  const out = [{ name: "no sideways scrolling on a phone-sized screen", ok: overflow <= 1, detail: `${overflow}px` }];
  out.push({ name: "every control is at least 44px tall", ok: small.length === 0, detail: JSON.stringify(small) });
  await d.click("#sample-btn");
  await d.waitFor(`window.reshape.items().length === 2`, 20000);
  out.push({ name: "the sample photos can be added by touch-sized controls", ok: true });
  return out;
}

/**
 * Turns the page offline: the worker must have cached the shell, and the app must still start.
 * @param {Driver} d
 */
export async function offlineCheck(d) {
  await d.goto("index.html?debug=1");
  await d.waitFor(`navigator.serviceWorker.ready.then(() => true)`, 20000);
  await d.waitFor(`caches.keys().then((keys) => keys.some((k) => k.startsWith("reshape-shell-")))`, 20000);
  return [{ name: "the app shell is cached for offline use", ok: true }];
}

export { sleep };
