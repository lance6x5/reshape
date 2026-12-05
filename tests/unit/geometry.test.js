/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Rotation matrices for the 8 EXIF orientations, user turns and flips, crops and resize maths.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASPECTS,
  applyOp,
  applyPoint,
  aspectCrop,
  cropRect,
  dihedral,
  moveCrop,
  orientationState,
  resizeCrop,
  resizeTarget,
  scaleCrop,
  transformCrop,
  transformFor,
} from "../../src/core/geometry.js";

const W = 3;
const H = 2; // a 3 by 2 stored picture, so width and height can't be confused

/** @param {{x:number,y:number}} p */
const near = (p) => `${Math.round(p.x * 1e6) / 1e6},${Math.round(p.y * 1e6) / 1e6}`;

test("each EXIF orientation maps the stored top-left corner to the right corner", () => {
  // Expected position of the stored top-left corner (0, 0) after orientation o, for a 3 by 2 picture.
  const expected = { 1: [0, 0], 2: [3, 0], 3: [3, 2], 4: [0, 2], 5: [0, 0], 6: [2, 0], 7: [2, 3], 8: [0, 3] };
  for (const [o, [x, y]] of Object.entries(expected)) {
    const t = transformFor(W, H, Number(o), { turns: 0, mirror: false });
    assert.equal(near(applyPoint(t.m, 0, 0)), `${x},${y}`, `orientation ${o}`);
  }
});

test("orientations 5 to 8 swap the sides, and all eight are different pictures", () => {
  const sizes = [];
  const seen = new Set();
  for (let o = 1; o <= 8; o++) {
    const t = transformFor(W, H, o, { turns: 0, mirror: false });
    sizes.push([t.width, t.height]);
    // Image of the stored picture's corners, which identifies the transform.
    const key = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => near(applyPoint(t.m, x, y))).join(" ");
    seen.add(key);
  }
  assert.deepEqual(sizes.slice(0, 4), [[3, 2], [3, 2], [3, 2], [3, 2]]);
  assert.deepEqual(sizes.slice(4), [[2, 3], [2, 3], [2, 3], [2, 3]]);
  assert.equal(seen.size, 8, "eight distinct transforms");
});

test("every orientation puts the picture's four corners exactly on the corners of the new size", () => {
  for (let o = 1; o <= 8; o++) {
    const t = transformFor(W, H, o, { turns: 0, mirror: false });
    const images = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => applyPoint(t.m, x, y));
    const xs = images.map((p) => p.x);
    const ys = images.map((p) => p.y);
    assert.equal(Math.min(...xs), 0, `orientation ${o} left`);
    assert.equal(Math.min(...ys), 0, `orientation ${o} top`);
    assert.equal(Math.max(...xs), t.width, `orientation ${o} right`);
    assert.equal(Math.max(...ys), t.height, `orientation ${o} bottom`);
  }
});

test("the eight EXIF states are the eight symmetries of a rectangle (four turns return to start)", () => {
  let s = { turns: 0, mirror: false };
  for (let i = 0; i < 4; i++) s = applyOp(s, "cw");
  assert.deepEqual(s, { turns: 0, mirror: false });
  assert.deepEqual(applyOp(applyOp({ turns: 1, mirror: true }, "ccw"), "cw"), { turns: 1, mirror: true });
  for (const op of /** @type {const} */ (["flipH", "flipV"])) {
    const once = applyOp({ turns: 3, mirror: false }, op);
    assert.deepEqual(applyOp(once, op), { turns: 3, mirror: false }, `${op} twice is the identity`);
  }
  assert.deepEqual(applyOp({ turns: 0, mirror: false }, "ccw"), { turns: 3, mirror: false });
});

test("user operations match the picture they act on, for every starting state", () => {
  /** @type {import("../../src/core/geometry.js").GeometryOp[]} */
  const ops = ["cw", "ccw", "flipH", "flipV"];
  // The state after an op must show the same picture as the old state followed by the op's map on screen.
  for (let turns = 0; turns < 4; turns++) {
    for (const mirror of [false, true]) {
      for (const op of ops) {
        const before = { turns, mirror };
        const shown = dihedral(W, H, turns, mirror);
        const onScreen = screenOp(op, shown.width, shown.height);
        const actual = dihedral(W, H, applyOp(before, op).turns, applyOp(before, op).mirror);
        for (const [x, y] of [[0.5, 0.25], [2.5, 1.5], [0, 2]]) {
          const p = applyPoint(shown.m, x, y);
          const expected = applyPoint(onScreen.m, p.x, p.y);
          assert.equal(near(applyPoint(actual.m, x, y)), near(expected), `${op} from ${JSON.stringify(before)} at (${x}, ${y})`);
        }
      }
    }
  }
});

test("a crop turns with the picture, so the same part stays selected", () => {
  const crop = { x: 0.1, y: 0.2, w: 0.5, h: 0.3 };
  /** @type {import("../../src/core/geometry.js").GeometryOp[]} */
  const ops = ["cw", "ccw", "flipH", "flipV"];
  for (const op of ops) {
    const result = transformCrop(crop, op);
    // Centre of the crop in picture pixels, moved by the same map as the picture.
    const onScreen = screenOp(op, W, H);
    const centre = applyPoint(onScreen.m, (crop.x + crop.w / 2) * W, (crop.y + crop.h / 2) * H);
    assert.ok(Math.abs(result.x + result.w / 2 - centre.x / onScreen.width) < 1e-9, `${op} centre x`);
    assert.ok(Math.abs(result.y + result.h / 2 - centre.y / onScreen.height) < 1e-9, `${op} centre y`);
    const swapped = op === "cw" || op === "ccw";
    assert.ok(Math.abs(result.w - (swapped ? crop.h : crop.w)) < 1e-12, `${op} width`);
  }
});

/** @param {import("../../src/core/geometry.js").GeometryOp} op @param {number} w @param {number} h */
function screenOp(op, w, h) {
  switch (op) {
    case "cw":
      return dihedral(w, h, 1, false);
    case "ccw":
      return dihedral(w, h, 3, false);
    case "flipH":
      return dihedral(w, h, 0, true);
    case "flipV":
      return dihedral(w, h, 2, true);
  }
}

test("orientation state table is complete and falls back to normal", () => {
  assert.deepEqual(orientationState(6), { turns: 1, mirror: false });
  assert.deepEqual(orientationState(42), { turns: 0, mirror: false });
});

test("crop rectangles are whole pixels, inside the picture, and never empty", () => {
  assert.deepEqual(cropRect(1000, 800, null), { sx: 0, sy: 0, sw: 1000, sh: 800 });
  assert.deepEqual(cropRect(1000, 800, { x: 0.25, y: 0.5, w: 0.5, h: 0.25 }), { sx: 250, sy: 400, sw: 500, sh: 200 });
  const edge = cropRect(1000, 800, { x: 0.999, y: 0.999, w: 0.5, h: 0.5 });
  assert.ok(edge.sx + edge.sw <= 1000 && edge.sy + edge.sh <= 800, "clamped inside");
  assert.ok(edge.sw >= 1 && edge.sh >= 1);
});

test("resize by percent scales both sides", () => {
  const t = resizeTarget(1001, 667, { mode: "percent", percent: 50, width: 0, height: 0, lock: true });
  assert.deepEqual([t.width, t.height], [501, 334]);
  assert.equal(resizeTarget(10, 10, { mode: "percent", percent: 1, width: 0, height: 0, lock: true }).width, 1, "never below one pixel");
});

test("with the proportions lock, a width alone gives the same aspect ratio as the picture", () => {
  for (const [w, h] of [[4032, 3024], [3024, 4032], [1000, 1001], [16, 9]]) {
    const t = resizeTarget(w, h, { mode: "pixels", percent: 50, width: 800, height: 0, lock: true });
    assert.equal(t.width, 800);
    assert.ok(Math.abs(t.height - (800 * h) / w) <= 0.5, `height ${t.height} for ${w}x${h}`);
  }
});

test("with the lock on, a height alone sets the width, and both together use the width", () => {
  assert.equal(resizeTarget(4000, 2000, { mode: "pixels", percent: 50, width: 0, height: 500, lock: true }).width, 1000);
  const both = resizeTarget(4000, 2000, { mode: "pixels", percent: 50, width: 800, height: 900, lock: true });
  assert.deepEqual([both.width, both.height], [800, 400]);
});

test("without the lock, both sides are exactly as given, and zero means keep", () => {
  const t = resizeTarget(4000, 2000, { mode: "pixels", percent: 50, width: 800, height: 900, lock: false });
  assert.deepEqual([t.width, t.height], [800, 900]);
  const keep = resizeTarget(4000, 2000, { mode: "pixels", percent: 50, width: 0, height: 0, lock: false });
  assert.deepEqual([keep.width, keep.height], [4000, 2000]);
});

test("keep leaves the size alone; the largest side is limited, and that is reported", () => {
  assert.deepEqual(resizeTarget(640, 480, { mode: "keep", percent: 50, width: 9, height: 9, lock: true }), { width: 640, height: 480, clamped: false });
  const big = resizeTarget(1000, 500, { mode: "pixels", percent: 50, width: 40000, height: 0, lock: true });
  assert.equal(big.clamped, true);
  assert.equal(big.width, 16384);
  assert.equal(big.height, 8192);
});

test("aspect crops are centred and keep the ratio in pixels", () => {
  const full = aspectCrop(3000, 2000, null);
  assert.deepEqual(full, { x: 0, y: 0, w: 1, h: 1 });
  const square = aspectCrop(3000, 2000, ASPECTS["1:1"]);
  assert.ok(Math.abs(square.w * 3000 - square.h * 2000) < 1e-6, "square in pixels");
  assert.ok(Math.abs(square.x + square.w / 2 - 0.5) < 1e-12, "centred");
  const tall = aspectCrop(2000, 3000, ASPECTS["16:9"]);
  assert.ok(Math.abs((tall.w * 2000) / (tall.h * 3000) - 16 / 9) < 1e-9);
});

test("moving a crop keeps it inside the picture", () => {
  const c = moveCrop({ x: 0.6, y: 0.1, w: 0.5, h: 0.2 }, 0.5, -0.5);
  assert.deepEqual(c, { x: 0.5, y: 0, w: 0.5, h: 0.2 });
});

test("dragging a corner with an aspect keeps the ratio, and the opposite corner stays fixed", () => {
  const start = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
  const W2 = 4000;
  const H2 = 3000;
  for (const corner of /** @type {const} */ (["nw", "ne", "sw", "se"])) {
    const c = resizeCrop(start, corner, corner.includes("w") ? -0.05 : 0.05, corner.includes("n") ? -0.03 : 0.03, W2, H2, 4 / 3);
    assert.ok(Math.abs((c.w * W2) / (c.h * H2) - 4 / 3) < 1e-9, `${corner} keeps 4:3`);
    const oppositeX = corner.includes("w") ? start.x + start.w : start.x;
    const oppositeY = corner.includes("n") ? start.y + start.h : start.y;
    const fixedX = corner.includes("w") ? c.x + c.w : c.x;
    const fixedY = corner.includes("n") ? c.y + c.h : c.y;
    assert.ok(Math.abs(fixedX - oppositeX) < 1e-9 && Math.abs(fixedY - oppositeY) < 1e-9, `${corner} anchor stays`);
    assert.ok(c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9, `${corner} inside`);
  }
});

test("a free corner drag never makes a crop smaller than the minimum", () => {
  const c = resizeCrop({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, "se", -1, -1, 100, 100, null);
  assert.ok(c.w >= 0.05 - 1e-9 && c.h >= 0.05 - 1e-9);
});

test("keyboard zoom grows and shrinks about the centre, and keeps the aspect", () => {
  const c = scaleCrop({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, 1.1, 1000, 1000, null);
  assert.ok(Math.abs(c.x + c.w / 2 - 0.5) < 1e-12);
  assert.ok(c.w > 0.5);
  const sq = scaleCrop({ x: 0.1, y: 0.1, w: 0.4, h: 0.3 }, 1.05, 1000, 1000, 1);
  assert.ok(Math.abs(sq.w - sq.h) < 1e-9, "stays square");
});
