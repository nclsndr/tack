import { Cause, Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { executionLimits } from "@tackup/definitions";
import { runProgram, ScriptError, type ScriptProgram } from "./script-run.ts";
import { ScriptOutcomeSchema } from "./script-outcome.ts";

/**
 * Runs one program and decodes its outcome through the wire schema, so every outcome these tests
 * see is also one the supervisor accepts.
 */
const run = async (program: ScriptProgram, signal = new AbortController().signal) => {
  const logs: string[] = [];
  const outcome = await runProgram(program, { signal, onLog: (content) => logs.push(content) });
  return { outcome: Schema.decodeUnknownSync(ScriptOutcomeSchema)(outcome), logs };
};
const tooLarge = "x".repeat(executionLimits.valueBytes);
const failed = Cause.fail({ message: "No data.", details: null });

describe("a script program's outcome", () => {
  it("reports the returned JSON value once cleanup completed", async () => {
    const { outcome } = await run(Effect.succeed({ changed: 3 }));

    expect(outcome).toEqual({
      status: "success",
      stage: "output",
      code: "success",
      primary: { status: "success", stage: "output", code: "success", encoded: { changed: 3 } },
      finalization: { status: "complete" },
      truncation: [],
    });
  });

  it("reports an expected failure by the script's own message, with its value", async () => {
    const { outcome } = await run(Effect.fail({ message: "No data.", details: { checked: 3 } }));
    const long = await run(Effect.fail({ message: "x".repeat(5000), details: null }));

    expect(long.outcome.primary).toMatchObject({ message: "x".repeat(4096) });
    expect(outcome).toMatchObject({
      status: "failure",
      stage: "execution",
      code: "expected_failure",
      primary: {
        message: "No data.",
        encoded: { message: "No data.", details: { checked: 3 } },
        encodedFailures: [{ message: "No data.", details: { checked: 3 } }],
        diagnostics: [{ kind: "Fail", message: "<runtime value>" }],
      },
      finalization: { status: "complete" },
    });
  });

  it.each([
    ["a result", Effect.succeed(tooLarge), "output"],
    ["an expected failure", Effect.fail({ message: "big", details: tooLarge }), "execution"],
  ] as const)("refuses %s over the value byte limit", async (_name, program, stage) => {
    const { outcome } = await run(program);

    expect(outcome).toMatchObject({
      stage,
      code: "boundary_too_large",
      primary: { message: "Encoded boundary exceeds its byte limit." },
      finalization: { status: "complete" },
    });
  });

  it.each([
    [
      "the script error's message",
      Effect.die(new ScriptError("refused")),
      "refused",
      [{ kind: "Die", message: "refused" }],
    ],
    [
      "a generic message for any other error",
      Effect.die(new Error("internal detail")),
      "Program execution defect.",
      [{ kind: "Die", message: "internal detail" }],
    ],
    [
      "a generic message for a thrown text",
      Effect.die("plain text"),
      "Program execution defect.",
      [{ kind: "Die", message: "plain text" }],
    ],
    [
      "a generic message for a failure without a reason",
      Effect.failCause(Cause.empty),
      "Program execution defect.",
      [],
    ],
  ] as const)("reports a defect with %s", async (_name, program, message, diagnostics) => {
    const { outcome } = await run(program);

    expect(outcome).toMatchObject({ code: "executed_defect", primary: { message, diagnostics } });
  });

  it.each([
    [
      "a defect over an interruption",
      [Cause.interrupt(), Cause.die(new Error("x"))],
      "executed_defect",
    ],
    ["an interruption over an expected failure", [failed, Cause.interrupt()], "interrupted"],
  ] as const)("names %s", async (_name, causes, code) => {
    const { outcome } = await run(Effect.failCause(Cause.combine(causes[0], causes[1])));

    expect(outcome.code).toBe(code);
  });
});

describe("cancellation and cleanup", () => {
  it("interrupts a running program and completes its cleanup", async () => {
    const controller = new AbortController();
    let cleaned = false;
    const pending = run(
      Effect.andThen(
        Effect.addFinalizer(() =>
          Effect.sync(() => {
            cleaned = true;
          }),
        ),
        Effect.andThen(
          Effect.sync(() => controller.abort()),
          Effect.never,
        ),
      ),
      controller.signal,
    );
    const { outcome } = await pending;

    expect(cleaned).toBe(true);
    expect(outcome).toMatchObject({
      code: "interrupted",
      primary: {
        message: "Program execution interrupted.",
        diagnostics: [{ kind: "Interrupt", message: "Execution interrupted." }],
      },
      finalization: { status: "complete" },
    });
  });

  it("never starts a program whose run was cancelled before it began", async () => {
    const controller = new AbortController();
    controller.abort();
    let started = false;
    const { outcome } = await run(
      Effect.sync(() => {
        started = true;
        return null;
      }),
      controller.signal,
    );

    expect(started).toBe(false);
    expect(outcome).toMatchObject({
      code: "interrupted",
      primary: { message: "Program execution interrupted before construction." },
      finalization: { status: "not_started" },
    });
  });

  it("keeps the primary result and fails the run when cleanup fails", async () => {
    const { outcome } = await run(
      Effect.as(
        Effect.addFinalizer(() => Effect.die(new ScriptError("cleanup canary"))),
        "done",
      ),
    );

    expect(outcome).toEqual({
      status: "failure",
      stage: "cleanup",
      code: "cleanup_failed",
      primary: { status: "success", stage: "output", code: "success", encoded: "done" },
      finalization: {
        status: "failed",
        diagnostics: [{ kind: "Die", message: "cleanup canary" }],
      },
      truncation: [],
    });
  });
});

describe("script log bounds", () => {
  const logged = (count: number, content: string) =>
    Effect.as(
      Effect.forEach(Array.from({ length: count }), () => Effect.logInfo(content), {
        discard: true,
      }),
      null,
    );

  it("passes each log on as one line of text", async () => {
    const { outcome, logs } = await run(
      Effect.as(Effect.andThen(Effect.logInfo("first"), Effect.logWarning("second", 2)), null),
    );

    expect(logs).toEqual(["first", "second 2"]);
    expect(outcome.truncation).toEqual([]);
  });

  it.each([
    [
      "cuts one event at its byte limit",
      // One leading byte makes the cut fall inside a two-byte character, which the cut drops.
      logged(1, `a${"é".repeat(executionLimits.eventBytes)}`),
      { reason: "event_bytes", observed: 1 + 2 * executionLimits.eventBytes },
      1,
    ],
    [
      "drops the events past the count limit",
      logged(executionLimits.logEvents + 2, "l"),
      { reason: "event_count", observed: executionLimits.logEvents + 2 },
      executionLimits.logEvents,
    ],
    [
      "drops the events past the total byte limit",
      logged(
        executionLimits.logBytes / executionLimits.eventBytes + 1,
        "z".repeat(executionLimits.eventBytes),
      ),
      { reason: "total_bytes", observed: executionLimits.logBytes + executionLimits.eventBytes },
      executionLimits.logBytes / executionLimits.eventBytes,
    ],
  ] as const)("%s", async (_name, program, truncation, retained) => {
    const { outcome, logs } = await run(program);

    expect(logs).toHaveLength(retained);
    expect(logs.every((content) => Buffer.byteLength(content) <= executionLimits.eventBytes)).toBe(
      true,
    );
    expect(logs[0]?.endsWith("�")).toBe(false);
    expect(outcome.truncation).toEqual([
      {
        ...truncation,
        limit: {
          event_bytes: executionLimits.eventBytes,
          event_count: executionLimits.logEvents,
          total_bytes: executionLimits.logBytes,
        }[truncation.reason],
      },
    ]);
  });
});
