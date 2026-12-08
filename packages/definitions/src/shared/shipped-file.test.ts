import { describe, expect, it } from "vitest";
import { isShippedFile } from "./shipped-file.ts";

describe("isShippedFile", () => {
  it("leaves tests and test helpers behind", () => {
    for (const path of [
      "/src/routes.test.ts",
      "/src/editor.browser.test.ts",
      "/src/view.test.tsx",
      "/src/loader.test.mjs",
      "/src/react.test-support.ts",
      "/src/react.test-support.test.ts",
    ])
      expect(isShippedFile(path), path).toBe(false);
  });

  it("ships production source and the folders that hold it", () => {
    for (const path of ["/src", "/src/routes.ts", "/src/test-data.json", "/src/testing.ts"])
      expect(isShippedFile(path), path).toBe(true);
  });
});
