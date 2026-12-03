import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { scriptApiUrl } from "./script-api-hooks.ts";

it("provides the workspace's script API in a source run", () => {
  expect(fileURLToPath(scriptApiUrl)).toBe(
    fileURLToPath(new URL("../../../core/src/script-api.ts", import.meta.url)),
  );
});
