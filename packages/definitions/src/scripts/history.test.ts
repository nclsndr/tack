import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { HistoryRecordSchema } from "./history.ts";

describe("run history records", () => {
  const pending = {
    version: 1,
    runId: "run-1",
    status: "pending",
    startedAt: "2026-11-16T00:00:00.000Z",
    address: {
      kind: "script",
      name: "deploy",
      sourceRegistrationId: "21380456-fa78-4ed4-95ae-110da2a6d41c",
    },
  };

  it("accepts a pending record without terminal fields", () => {
    expect(Schema.decodeUnknownSync(HistoryRecordSchema)(pending)).toEqual(pending);
  });

  it("refuses a pending record that already has a finish time", () => {
    expect(() =>
      Schema.decodeUnknownSync(HistoryRecordSchema)({
        ...pending,
        finishedAt: "2026-11-16T00:00:01.000Z",
      }),
    ).toThrow("Pending history cannot contain terminal fields.");
  });
});
