import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { executionLimits } from "@tackup/definitions";
import { ScriptOutcomeSchema } from "./script-outcome.ts";

const decode = Schema.decodeUnknownSync(ScriptOutcomeSchema, { onExcessProperty: "error" });
const success = {
  status: "success",
  stage: "output",
  code: "success",
  primary: { status: "success", stage: "output", code: "success", encoded: "done" },
  finalization: { status: "complete" },
  truncation: [],
};
const expected = {
  status: "failure",
  stage: "execution",
  code: "expected_failure",
  primary: {
    status: "failure",
    stage: "execution",
    code: "expected_failure",
    message: "Program reported an expected failure.",
    encoded: null,
    encodedFailures: [null],
  },
  finalization: { status: "complete" },
  truncation: [],
};
const interrupted = {
  ...expected,
  code: "interrupted",
  primary: {
    status: "failure",
    stage: "execution",
    code: "interrupted",
    message: "Program execution interrupted before construction.",
  },
  finalization: { status: "not_started" },
};
const cleanupFailed = {
  ...success,
  status: "failure",
  stage: "cleanup",
  code: "cleanup_failed",
  finalization: { status: "failed", diagnostics: [{ kind: "Die", message: "cleanup canary" }] },
};

describe("the script outcome a run reports to its supervisor", () => {
  it.each([
    ["a success", success],
    ["an expected failure", expected],
    ["an interruption before the program started", interrupted],
    ["a cleanup failure after a success", cleanupFailed],
    [
      "a log truncation",
      {
        ...success,
        truncation: [{ reason: "event_count", observed: 10_001, limit: executionLimits.logEvents }],
      },
    ],
  ])("accepts %s", (_name, outcome) => {
    expect(decode(outcome)).toEqual(outcome);
  });

  it.each([
    [
      "a terminal code that disagrees with its primary outcome",
      { ...success, code: "interrupted" },
    ],
    ["a failed cleanup without the cleanup failure", { ...cleanupFailed, code: "success" }],
    [
      "an expected failure without its values",
      { ...expected, primary: { ...expected.primary, encodedFailures: [] } },
    ],
    [
      "a code at a stage it cannot happen",
      {
        ...expected,
        stage: "output",
        primary: { ...expected.primary, stage: "output" },
      },
    ],
    [
      "a cleanup that never started after the program ran",
      { ...expected, finalization: { status: "not_started" } },
    ],
    [
      "a code no run reports",
      {
        ...interrupted,
        code: "capability_failure",
        primary: { ...interrupted.primary, code: "capability_failure" },
      },
    ],
    [
      "a value over the byte limit",
      {
        ...success,
        primary: { ...success.primary, encoded: "x".repeat(executionLimits.valueBytes) },
      },
    ],
    [
      "a truncation whose limit is not the run's",
      { ...success, truncation: [{ reason: "event_count", observed: 10, limit: 5 }] },
    ],
    [
      "a truncation reason given twice",
      {
        ...success,
        truncation: [
          { reason: "event_count", observed: 10_001, limit: executionLimits.logEvents },
          { reason: "event_count", observed: 10_002, limit: executionLimits.logEvents },
        ],
      },
    ],
  ])("refuses %s", (_name, outcome) => {
    expect(() => decode(outcome)).toThrow();
  });
});
