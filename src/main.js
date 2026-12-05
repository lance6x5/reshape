/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Entry point: starts the page and registers the offline cache.
import { createApp } from "./app.js";

try {
  createApp();
} catch (err) {
  console.error(err);
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {
    // Without the cache the app still works while this window stays open.
  });
}
