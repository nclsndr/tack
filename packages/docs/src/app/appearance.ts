/**
 * Applies the reader's appearance: the `<html>` classes `reader.css` and Rspress's styles read
 * (`dark`, `rp-dark`), and the color scheme, from the preference `AppearanceControl` stores.
 */

/** Where the appearance preference is stored: `light`, `dark`, or `auto` and absent for the system's. */
export const appearanceKey = "tack-reader-appearance";

/**
 * Sets the classes for the preference stored under `key`, or the system's for `auto` and no
 * preference. It reads nothing outside its body: the page head runs its source before the first
 * paint (see `appearanceScript`).
 */
function applyAppearance(key: string): void {
  const saved = window.localStorage.getItem(key);
  const dark =
    saved === "dark" ||
    (saved !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.classList.toggle("rp-dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

/**
 * The inline script the page head runs before the first paint, so a dark system shows no light
 * flash: `applyAppearance` itself, from its source, so the two cannot disagree.
 */
export const appearanceScript = (): string =>
  `(${applyAppearance.toString()})(${JSON.stringify(appearanceKey)});`;

/** Applies the appearance now, then after each preference change and each system change. */
export function followAppearance(): void {
  const apply = () => applyAppearance(appearanceKey);
  apply();
  // The control dispatches a `storage` event in this tab too; other tabs get the browser's.
  window.addEventListener("storage", (event) => {
    if (event.key === appearanceKey) apply();
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", apply);
}
