/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Checks that need a real browser's canvas and codecs. The runner
// (scripts/test-browser.mjs) imports this module inside the app's page and
// reads the list of results it returns.
import { buildPdf } from "../../src/core/pdf.js";
import { buildZip, readZip } from "../../src/core/zip.js";
import { withOrientation } from "../../src/core/exif.js";
import { defaultRecipe, normalizeRecipe } from "../../src/core/recipe.js";
import { decodeImage } from "../../src/image/decode.js";
import { encodeCanvas, renderToCanvas } from "../../src/image/render.js";

/** @typedef {{ name: string, ok: boolean, detail?: string }} Check */

/** A noisy picture: large files at high quality, small ones at low quality, like a real photo. @param {number} w @param {number} h */
function noisyCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  const img = ctx.createImageData(w, h);
  let seed = 7;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const x = (i / 4) % w;
    const y = Math.floor(i / 4 / w);
    img.data[i] = (x * 255) / w;
    img.data[i + 1] = (y * 255) / h;
    img.data[i + 2] = (seed >> 8) & 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** @param {number} w @param {number} h @param {(ctx: CanvasRenderingContext2D) => void} draw */
function canvasOf(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(/** @type {CanvasRenderingContext2D} */ (c.getContext("2d")));
  return c;
}

/** @param {Blob} blob */
async function bytesOf(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

/** @returns {Promise<Check[]>} */
export async function engineChecks() {
  /** @type {Check[]} */
  const out = [];
  /** @param {string} name @param {() => boolean | Promise<boolean>} fn @param {string} [detail] */
  const check = async (name, fn, detail = "") => {
    try {
      out.push({ name, ok: await fn(), detail });
    } catch (err) {
      out.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
    }
  };

  await check("JPEG files get bigger as quality rises (10, 40, 70, 95)", async () => {
    const pic = noisyCanvas(640, 480);
    /** @type {number[]} */
    const sizes = [];
    for (const q of [0.1, 0.4, 0.7, 0.95]) sizes.push((await encodeCanvas(pic, "image/jpeg", q)).size);
    return sizes.every((s, i) => i === 0 || s > sizes[i - 1]);
  }, "sizes checked in the same run");

  await check("a JPEG at quality 0.5 is smaller than the PNG of the same picture", async () => {
    const pic = noisyCanvas(640, 480);
    const png = await encodeCanvas(pic, "image/png");
    const jpeg = await encodeCanvas(pic, "image/jpeg", 0.5);
    return jpeg.size < png.size;
  });

  await check("WebP output is WebP, not a silent PNG fallback", async () => {
    const blob = await encodeCanvas(noisyCanvas(64, 64), "image/webp", 0.8);
    return blob.type === "image/webp";
  });

  await check("a stored-sideways JPEG is read with its orientation tag", async () => {
    const stored = canvasOf(40, 20, (ctx) => {
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 0, 20, 20);
      ctx.fillStyle = "#0000ff";
      ctx.fillRect(20, 0, 20, 20);
    });
    const jpeg = new Uint8Array(await bytesOf(await encodeCanvas(stored, "image/jpeg", 1)));
    const tagged = withOrientation(jpeg, 6);
    const decoded = await decodeImage(new File([/** @type {BlobPart} */ (tagged)], "turned.jpg", { type: "image/jpeg" }));
    if (decoded.orientation !== 6 || decoded.width !== 40 || decoded.height !== 20) {
      throw new Error(`orientation ${decoded.orientation}, stored ${decoded.width}x${decoded.height}`);
    }
    return true;
  });

  await check("orientation 6 is drawn upright: the red half of a stored picture ends up on top", async () => {
    // Stored 40 wide and 20 tall: red on the left, blue on the right. Orientation 6 turns it
    // clockwise, so a 20 by 40 picture with red on top is expected.
    const stored = canvasOf(40, 20, (ctx) => {
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 0, 20, 20);
      ctx.fillStyle = "#0000ff";
      ctx.fillRect(20, 0, 20, 20);
    });
    const bitmap = await createImageBitmap(stored);
    const d = { bitmap, width: 40, height: 20, orientation: 6, mime: "image/png" };
    const r = renderToCanvas(d, defaultRecipe());
    if (r.width !== 20 || r.height !== 40) return false;
    const ctx = /** @type {CanvasRenderingContext2D} */ (r.canvas.getContext("2d"));
    const top = ctx.getImageData(10, 5, 1, 1).data;
    const bottom = ctx.getImageData(10, 35, 1, 1).data;
    return top[0] > 200 && top[2] < 60 && bottom[2] > 200 && bottom[0] < 60;
  }, "red ends up on top");

  await check("the turn and flip in the recipe are drawn in the same place in the pixels", async () => {
    const stored = canvasOf(3, 1, (ctx) => {
      ctx.fillStyle = "#00ff00";
      ctx.fillRect(0, 0, 1, 1);
      ctx.fillStyle = "#ff00ff";
      ctx.fillRect(2, 0, 1, 1);
    });
    const bitmap = await createImageBitmap(stored);
    const d = { bitmap, width: 3, height: 1, orientation: 1, mime: "image/png" };
    const flipped = renderToCanvas(d, normalizeRecipe({ geometry: { turns: 0, mirror: true } }));
    const px = /** @type {CanvasRenderingContext2D} */ (flipped.canvas.getContext("2d")).getImageData(0, 0, 1, 1).data;
    return px[1] < 60 && px[0] > 200 && px[2] > 200;
  }, "green moves to the right after a horizontal flip");

  await check("crop, then resize: a 1000 by 500 picture cropped to the left half and halved is 250 by 250", async () => {
    const pic = noisyCanvas(1000, 500);
    const bitmap = await createImageBitmap(pic);
    const d = { bitmap, width: 1000, height: 500, orientation: 1, mime: "image/png" };
    const recipe = normalizeRecipe({ crop: { x: 0, y: 0, w: 0.5, h: 1 }, resize: { mode: "percent", percent: 50, width: 0, height: 0, lock: true } });
    const r = renderToCanvas(d, recipe);
    return r.width === 250 && r.height === 250;
  });

  await check("images to PDF: a real JPEG becomes a PDF with an image stream and a valid cross-reference", async () => {
    const jpeg = new Uint8Array(await bytesOf(await encodeCanvas(noisyCanvas(300, 200), "image/jpeg", 0.8)));
    const pdf = buildPdf([{ jpeg, width: 300, height: 200 }], { mode: "a4", title: "Check" });
    const text = new TextDecoder("latin1").decode(pdf);
    const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)?.[1]);
    return text.startsWith("%PDF-1.4") && text.includes("/Filter /DCTDecode") && text.slice(startxref, startxref + 5) === "xref\n";
  });

  await check("a ZIP of real encoded files reads back with every CRC correct", async () => {
    const jpeg = new Uint8Array(await bytesOf(await encodeCanvas(noisyCanvas(120, 90), "image/jpeg", 0.8)));
    const png = new Uint8Array(await bytesOf(await encodeCanvas(noisyCanvas(40, 30), "image/png")));
    const back = readZip(buildZip([{ name: "a-reshaped.jpg", data: jpeg }, { name: "b-reshaped.png", data: png }]));
    return back.length === 2 && back.every((f) => f.crcOk) && back[0].data.length === jpeg.length;
  });

  await check("a picture's metadata is gone after a round trip through the canvas (no EXIF segment left)", async () => {
    const jpeg = withOrientation(new Uint8Array(await bytesOf(await encodeCanvas(noisyCanvas(32, 32), "image/jpeg", 0.8))), 8);
    const bitmap = await createImageBitmap(new Blob([/** @type {BlobPart} */ (jpeg)], { type: "image/jpeg" }), { imageOrientation: "none" });
    const d = { bitmap, width: bitmap.width, height: bitmap.height, orientation: 8, mime: "image/jpeg" };
    const out = new Uint8Array(await bytesOf(await encodeCanvas(renderToCanvas(d, defaultRecipe()).canvas, "image/jpeg", 0.8)));
    // An APP1 segment (0xFF 0xE1) followed by "Exif" would be metadata.
    const text = new TextDecoder("latin1").decode(out);
    return !text.includes("Exif");
  });

  return out;
}
