import { describe, expect, it } from "vitest";
import { makeRecorder, summaryOf } from "./report.ts";

describe("makeRecorder", () => {
  it("records a failure with its message and goes on with the next check", async () => {
    const recorder = makeRecorder();
    await recorder.check("version", () => ({ stamp: "0.1.0" }));
    await recorder.check("init", () => {
      throw new Error("No state.");
    });
    await recorder.check("catalog", () => undefined);

    expect(recorder.results).toEqual([
      { check: "version", ok: true, detail: { stamp: "0.1.0" } },
      { check: "init", ok: false, detail: "Error: No state." },
      { check: "catalog", ok: true },
    ]);
  });
});

describe("summaryOf", () => {
  it("counts the passed checks and names the failed ones", () => {
    const ok = { check: "version", ok: true };
    expect(summaryOf("node", [ok])).toBe("SUMMARY node passed=1/1");
    expect(
      summaryOf("node", [ok, { check: "init", ok: false }, { check: "catalog", ok: false }]),
    ).toBe("SUMMARY node passed=1/3 failed=init,catalog");
  });
});
