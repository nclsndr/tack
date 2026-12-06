import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { sharedHelperIndex, sharedHelperIndexPath } from "#test/support/function-scan.ts";

it("ships the shared-helper index generated from the shared modules", () => {
  // Run `bun run helpers:reference` after adding, renaming or documenting a shared helper.
  expect(readFileSync(sharedHelperIndexPath, "utf8")).toBe(sharedHelperIndex());
});
