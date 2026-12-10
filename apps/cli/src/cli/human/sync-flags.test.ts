import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { ReconciliationCommandPlanSchema } from "../../domain/reconciliation/reconciliation-schema.ts";
import { humanFixture } from "./human.test-support.ts";
import { syncFlagWords } from "./sync-flags.ts";

it("repeats a preview's narrowing flags and --force on its next command, in the command's order", () => {
  const resources = Schema.decodeUnknownSync(ReconciliationCommandPlanSchema)(
    humanFixture("plan-after").plan,
  );
  expect(syncFlagWords({ resources })).toEqual([]);
  expect(
    syncFlagWords({
      resources,
      options: { adapters: ["claude"], source: "team", force: true },
    }),
  ).toEqual(["--adapter", "claude", "--source", "team", "--force"]);
  expect(syncFlagWords({ resources: null, options: { force: true } })).toEqual([
    "--no-adapters",
    "--force",
  ]);
});
