/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// Browser tests without npm: starts Chrome or Edge headless, drives it over
// the DevTools Protocol (real mouse and keyboard events), and runs the checks
// in tests/browser/. A suite fails on any console error, any 404 or other
// failed response, and any request that leaves the app.
//   node scripts/test-browser.mjs
// Set CHROME_PATH to use a specific browser.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./serve.mjs";
import { mainFlow, offlineCheck, smallScreenFlow, subpathFlow } from "../tests/browser/flows.mjs";

const TIMEOUT_MS = 90_000;

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(/** @type {string} */ (p)));
  if (!found) throw new Error("No Chrome or Edge found. Set CHROME_PATH.");
  return /** @type {string} */ (found);
}

class Cdp {
  /** @param {string} wsUrl */
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    return new Cdp(ws);
  }
  /** @param {WebSocket} ws */
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void }>} */
    this.pending = new Map();
    /** @type {((msg: any) => void)[]} */
    this.listeners = [];
    ws.addEventListener("message", (e) => {
      const msg = JSON.parse(String(e.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = /** @type {any} */ (this.pending.get(msg.id));
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      } else {
        for (const l of this.listeners) l(msg);
      }
    });
  }
  /** @param {string} method @param {object} [params] @returns {Promise<any>} */
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  /** @param {string} expression */
  async evaluate(expression) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  close() {
    this.ws.close();
  }
}

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The driver flows use: real mouse and key events through the DevTools Protocol.
 * @param {Cdp} cdp
 * @param {string} base the URL the app is served at, ending with "/"
 */
function driverFor(cdp, base) {
  /** @param {string} selector */
  const centre = async (selector) => {
    const at = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!at) throw new Error(`no element matches ${selector}`);
    return at;
  };
  /** @param {{x:number,y:number}} p */
  const move = (p) => cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y });
  return {
    evaluate: (/** @type {string} */ expr) => cdp.evaluate(expr),
    centre,
    /** @param {string} selector */
    async click(selector) {
      const p = await centre(selector);
      await move(p);
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 });
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
    },
    /** @param {{x:number,y:number}} from @param {{x:number,y:number}} to */
    async drag(from, to) {
      await move(from);
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", clickCount: 1 });
      // buttons: 1 says the left button is still down, as a real drag does.
      for (let i = 1; i <= 10; i++) {
        const p = { x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 };
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, button: "left", buttons: 1 });
      }
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to.x, y: to.y, button: "left", clickCount: 1 });
    },
    /** @param {string} key @param {string} code @param {number} vk @param {number} [times] */
    async key(key, code, vk, times = 1) {
      for (let i = 0; i < times; i++) {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
        await sleep(40);
      }
    },
    /** @param {string} selector */
    async focus(selector) {
      await cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    },
    /** @param {string} expr @param {number} [timeoutMs] */
    async waitFor(expr, timeoutMs = 10_000) {
      const deadline = Date.now() + timeoutMs;
      let last;
      while (Date.now() < deadline) {
        try {
          last = await cdp.evaluate(expr);
          if (last) return last;
        } catch {
          // Not ready yet (the page may be reloading).
        }
        await sleep(100);
      }
      throw new Error(`timed out waiting for: ${expr.slice(0, 120)}`);
    },
    /** @param {string} path */
    async goto(path) {
      const url = new URL(path, base).href;
      await cdp.send("Page.navigate", { url });
      const deadline = Date.now() + TIMEOUT_MS;
      while (!(await cdp.evaluate(`document.readyState === "complete" && location.href === ${JSON.stringify(url)}`).catch(() => false))) {
        if (Date.now() > deadline) throw new Error(`page didn't load: ${url}`);
        await sleep(100);
      }
    },
  };
}

async function main() {
  const server = await startServer({ port: 0 });
  const port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  const base = `http://127.0.0.1:${port}/`;

  // A throwaway browser profile outside the project, removed afterwards.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "reshape-test-"));
  const browserPath = findBrowser();
  const browser = spawn(
    browserPath,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      "--disable-background-networking",
      "--disable-component-update",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("Browser didn't start")), TIMEOUT_MS);
    browser.stderr.on("data", (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    browser.once("exit", (code) => reject(new Error(`Browser exited (${code})`)));
  });
  const debugPort = new URL(wsUrl).port;

  let failed = 0;
  let passed = 0;
  /** @type {string[]} problems seen while a suite runs */
  const problems = [];
  /** @type {string} */
  let currentBase = base;
  let cdp = null;
  try {
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    const page = targets.find((/** @type {any} */ t) => t.type === "page");
    cdp = await Cdp.connect(page.webSocketDebuggerUrl);
    const c = cdp;
    await c.send("Runtime.enable");
    await c.send("Page.enable");
    await c.send("Network.enable");
    // Downloads are checked by their names and bytes in the page, not saved to disk.
    await c.send("Page.setDownloadBehavior", { behavior: "deny" }).catch(() => {});
    c.listeners.push((/** @type {any} */ msg) => {
      if (msg.method === "Runtime.exceptionThrown") {
        problems.push(`console error: ${msg.params.exceptionDetails.exception?.description ?? "exception"}`);
      }
      if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
        const text = msg.params.args.map((/** @type {any} */ a) => a.value ?? a.description).join(" ");
        problems.push(`console error: ${text}`);
      }
      if (msg.method === "Network.requestWillBeSent") {
        const url = msg.params.request.url;
        if (!url.startsWith(currentBase) && !url.startsWith("data:") && !url.startsWith("blob:")) {
          problems.push(`request outside the app: ${url}`);
        }
      }
      if (msg.method === "Network.responseReceived" && msg.params.response.status >= 400) {
        problems.push(`failed response ${msg.params.response.status}: ${msg.params.response.url}`);
      }
    });
    await c.send("Emulation.clearDeviceMetricsOverride");

    /** @type {{ name: string, base?: string, run: (d: any) => Promise<{ name: string, ok: boolean, detail?: string }[]>, mobile?: boolean, engine?: boolean }[]} */
    const suites = [
      {
        name: "engine checks (canvas, codecs, PDF, ZIP, orientation)",
        engine: true,
        run: async (d) => {
          await d.goto("index.html?debug=1");
          await d.waitFor(`document.body.classList.contains("booted")`);
          return d.evaluate(`(async () => (await import("./tests/browser/engine.js")).engineChecks())()`);
        },
      },
      { name: "main flow (real mouse and keyboard)", run: (d) => mainFlow(d) },
      { name: "small screen (phone-sized)", mobile: true, run: (d) => smallScreenFlow(d) },
    ];

    console.log(`Browser: ${browserPath}`);
    for (const suite of suites) {
      problems.length = 0;
      currentBase = base;
      await c.send("Emulation.clearDeviceMetricsOverride");
      if (suite.mobile) await c.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      const d = driverFor(c, base);
      /** @type {{ name: string, ok: boolean, detail?: string }[]} */
      let results;
      try {
        results = await suite.run(d);
      } catch (err) {
        results = [{ name: "the flow ran to the end", ok: false, detail: err instanceof Error ? err.message : String(err) }];
      }
      if (suite.mobile) await c.send("Emulation.clearDeviceMetricsOverride");
      results.push(...problems.map((p) => ({ name: "no problems on the page", ok: false, detail: p })));
      console.log(`\n${suite.name}`);
      for (const r of results) {
        console.log(`  ${r.ok ? "ok  " : "FAIL"} ${r.name}${r.detail ? ` (${r.detail})` : ""}`);
        if (r.ok) passed++;
        else failed++;
      }
    }

    // The app under a sub-path, as GitHub Pages serves it.
    const subServer = await startServer({ port: 0, base: "/reshape/" });
    const subBase = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (subServer.address()).port}/reshape/`;
    problems.length = 0;
    currentBase = subBase;
    let subResults;
    try {
      subResults = await subpathFlow(driverFor(c, subBase));
    } catch (err) {
      subResults = [{ name: "the app loads under /reshape/", ok: false, detail: err instanceof Error ? err.message : String(err) }];
    }
    subServer.closeAllConnections();
    await new Promise((r) => subServer.close(r));
    subResults.push(...problems.map((p) => ({ name: "no problems on the page", ok: false, detail: p })));
    console.log("\nthe app under /reshape/");
    for (const r of subResults) {
      console.log(`  ${r.ok ? "ok  " : "FAIL"} ${r.name}${r.detail ? ` (${r.detail})` : ""}`);
      if (r.ok) passed++;
      else failed++;
    }

    // Last, because it stops the server: the shell is cached, the server is
    // stopped, and the page must still start and work from the worker alone.
    problems.length = 0;
    currentBase = base;
    let offlineResults;
    try {
      const d = driverFor(c, base);
      offlineResults = await offlineCheck(d);
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      const down = await fetch(base).then(() => false, () => true);
      offlineResults.push({ name: "the local server is stopped", ok: down });
      await c.send("Page.reload", { ignoreCache: false });
      await d.waitFor(`document.body.classList.contains("booted")`, 20_000);
      offlineResults.push({ name: "the page starts from the worker alone", ok: true });
      await d.click("#sample-btn");
      await d.waitFor(`window.reshape && window.reshape.items().length === 2`, 20_000);
      offlineResults.push({ name: "sample photos work offline", ok: true });
    } catch (err) {
      offlineResults = [{ name: "works offline after the first visit", ok: false, detail: err instanceof Error ? err.message : String(err) }];
    }
    offlineResults.push(...problems.map((p) => ({ name: "no problems on the page", ok: false, detail: p })));
    console.log("\noffline after the first visit");
    for (const r of offlineResults) {
      console.log(`  ${r.ok ? "ok  " : "FAIL"} ${r.name}${r.detail ? ` (${r.detail})` : ""}`);
      if (r.ok) passed++;
      else failed++;
    }
    c.close();
  } finally {
    const exited = new Promise((r) => browser.once("exit", r));
    browser.kill();
    if (server.listening) server.close();
    await Promise.race([exited, sleep(5000)]);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
