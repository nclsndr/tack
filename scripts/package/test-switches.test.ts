import { describe, expect, it } from "vitest";
import { testSwitchFaults } from "./test-switches.ts";

describe("testSwitchFaults", () => {
  const files = { "dist/main.js": "const a = 1;", "dist/chunk.js": 'env["TACK_IMPORT_CRASH_AT"]' };

  it("names each file that still holds a switch only tests set", () => {
    expect(
      testSwitchFaults(files, ["TACK_IMPORT_CRASH_AT", "TACK_IMPORT_FIXTURE_REMOTES"]),
    ).toEqual(["dist/chunk.js holds TACK_IMPORT_CRASH_AT, a switch only tests set."]);
  });

  it("finds nothing in files without a switch, and refuses to check for none", () => {
    expect(testSwitchFaults({ "dist/main.js": "" }, ["TACK_IMPORT_CRASH_AT"])).toEqual([]);
    expect(testSwitchFaults(files, [])).toEqual([
      "No test switch is named, so nothing is checked.",
    ]);
  });
});
