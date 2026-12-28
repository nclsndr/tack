import { expect } from "@effect/vitest";
import { Schema } from "effect";
import {
  PublicEnvelopeSchema,
  type PublicEnvelope,
} from "../../src/cli/envelope/public-outcome.ts";
import { parseExactJson } from "../../src/domain/identity/exact-json.ts";
import type { TackRun } from "./tack-process.ts";

const decodePublicEnvelope = Schema.decodeUnknownSync(PublicEnvelopeSchema);

/** Decodes printed text as the one public JSON envelope it must be, with its exact numbers. */
export const decodeEnvelope = (text: string): PublicEnvelope =>
  decodePublicEnvelope(parseExactJson(text));

/**
 * Asserts a run, spawned or in process, exited 0 with nothing on stderr and a successful format 1
 * envelope, and returns that envelope.
 */
export const expectSuccess = (result: TackRun): PublicEnvelope => {
  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.stderr).toBe("");
  const envelope = decodeEnvelope(result.stdout);
  expect(envelope).toMatchObject({ classification: "success", status: "success", version: 1 });
  return envelope;
};

/**
 * Asserts a run exited 1 with nothing on stderr and a completed partial format 1 envelope, and
 * returns that envelope.
 */
export const expectPartial = (result: TackRun): PublicEnvelope => {
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toBe("");
  const envelope = decodeEnvelope(result.stdout);
  expect(envelope).toMatchObject({ classification: "partial", status: "partial", version: 1 });
  return envelope;
};

/**
 * Asserts a `source add --apply` or `project add --apply` registered its source or project while no
 * adapter was enabled: its delivery links nothing, so the run warns `no-adapters-enabled` and nothing
 * else. For the source that is a success, for the project it is partial.
 */
export const expectRegisteredWithoutAdapters = (result: TackRun): PublicEnvelope => {
  const { command } = decodeEnvelope(result.stdout);
  expect(["source add", "project add"]).toContain(command);
  const envelope = command === "source add" ? expectSuccess(result) : expectPartial(result);
  expect(envelope.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
    "no-adapters-enabled",
  ]);
  return envelope;
};
