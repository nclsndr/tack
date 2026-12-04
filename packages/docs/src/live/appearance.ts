/**
 * Applies the reader's appearance without Rspress: the same storage key, `<html>` classes and
 * color scheme Rspress's theme script sets, so `AppearanceControl` and `reader.css` work unchanged.
 */
// Coverage skip: this module runs only in the browser, in the live reader the live engine serves.
/* v8 ignore start -- @preserve */
const storageKey = "rspress-theme-appearance";

/** Sets the classes for the stored preference, or the system's for `auto` and no preference. */
function apply(): void {
  const saved = window.localStorage.getItem(storageKey);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = saved === "dark" || (saved !== "light" && prefersDark);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.classList.toggle("rp-dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

/** Applies the appearance now, then after each preference change and each system change. */
export function followAppearance(): void {
  apply();
  // The control dispatches a `storage` event in this tab too; other tabs get the browser's.
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey) apply();
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", apply);
}
/* v8 ignore stop -- @preserve */
