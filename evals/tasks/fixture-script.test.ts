import { expect, it } from "vitest";
import { fixtureScript } from "./fixture-script.ts";

it("refuses a script the root tack.yaml does not declare", () => {
  expect(() => fixtureScript("absent")).toThrow("declares no script absent");
});
