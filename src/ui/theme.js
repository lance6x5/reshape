/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Light and dark themes. The choice is remembered; until the person makes one,
// the theme follows the system setting and updates when it changes.
export const THEME_KEY = "reshape.theme";

/** @returns {"light" | "dark" | null} the saved choice, if any */
export function savedTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

/** @returns {"light" | "dark"} */
export function systemTheme() {
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * @param {"light" | "dark"} theme
 * @param {HTMLButtonElement} button
 */
export function applyTheme(theme, button) {
  document.documentElement.dataset.theme = theme;
  button.setAttribute("aria-pressed", String(theme === "dark"));
  // The button holds an icon and a label; only the label's words change.
  const label = button.querySelector(".label") ?? button;
  label.textContent = theme === "dark" ? "Light mode" : "Dark mode";
}

/**
 * Wires the theme button. Returns a function that switches the theme.
 * @param {HTMLButtonElement} button
 */
export function initTheme(button) {
  const current = () => /** @type {"light" | "dark"} */ (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  applyTheme(savedTheme() ?? systemTheme(), button);
  button.addEventListener("click", () => {
    const next = current() === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage is blocked; the choice still applies for this visit.
    }
    applyTheme(next, button);
  });
  if (typeof matchMedia === "function") {
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (savedTheme() === null) applyTheme(systemTheme(), button);
    });
  }
}
