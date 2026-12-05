/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// Runs before the page is painted, so the saved or system theme never flashes.
// Plain script (not a module) on purpose: it has to run synchronously in <head>.
(function () {
  var theme = "light";
  try {
    var saved = localStorage.getItem("reshape.theme");
    if (saved === "dark" || saved === "light") theme = saved;
    else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) theme = "dark";
  } catch (err) {
    // Storage blocked: fall back to the system setting.
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) theme = "dark";
  }
  document.documentElement.setAttribute("data-theme", theme);
})();
