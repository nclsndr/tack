// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { appearanceKey, appearanceScript, followAppearance } from "./appearance.ts";

/** The appearance the page shows: its classes and color scheme. */
const shown = () => ({
  dark: document.documentElement.classList.contains("dark"),
  rspress: document.documentElement.classList.contains("rp-dark"),
  scheme: document.documentElement.style.colorScheme,
});

/** Makes the system prefer a dark or a light appearance. */
const system = (dark: boolean) =>
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: dark && query === "(prefers-color-scheme: dark)",
        addEventListener: () => undefined,
      }) satisfies Pick<MediaQueryList, "matches" | "addEventListener">,
  );

afterEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.style.colorScheme = "";
  vi.unstubAllGlobals();
});

describe("the appearance before the first paint", () => {
  it.each([
    ["dark", false, true],
    ["light", true, false],
    ["auto", true, true],
    ["auto", false, false],
    [null, true, true],
    [null, false, false],
  ])("shows %s on a system that prefers dark: %s as dark: %s", (stored, systemDark, dark) => {
    if (stored !== null) localStorage.setItem(appearanceKey, stored);
    system(systemDark);

    // The inline script the page head runs: the same rule as `followAppearance`.
    // oxlint-disable-next-line typescript/no-implied-eval -- The test runs the page head's inline script as the browser does.
    new Function(appearanceScript())();
    const early = shown();
    document.documentElement.className = "";
    followAppearance();

    expect(early).toEqual({ dark, rspress: dark, scheme: dark ? "dark" : "light" });
    expect(shown()).toEqual(early);
  });
});

describe("followAppearance", () => {
  it("applies a preference stored later, and ignores other stored keys", () => {
    system(false);
    followAppearance();
    localStorage.setItem(appearanceKey, "dark");
    window.dispatchEvent(new StorageEvent("storage", { key: "another-key" }));
    const ignored = shown().dark;
    window.dispatchEvent(new StorageEvent("storage", { key: appearanceKey }));

    expect(ignored).toBe(false);
    expect(shown().dark).toBe(true);
  });
});
