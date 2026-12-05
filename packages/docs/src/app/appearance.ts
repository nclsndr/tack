/**
 * Applies the reader's appearance: the `<html>` classes `reader.css` and Rspress's styles read
 * (`dark`, `rp-dark`), and the color scheme, from the preference `AppearanceControl` stores.
 */

/** Where the appearance preference is stored: `light`, `dark`, or `auto` and absent for the system's. */
export const appearanceKey = "tack-reader-appearance";

// Coverage skip: the rest of this module runs only in the browser, in the reader app.
/* v8 ignore start -- @preserve */
const storageKey = appearanceKey;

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
