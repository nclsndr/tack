import { decodeEnvelope } from "#test/support/envelope.ts";
import { hintsIn } from "#test/support/hints.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { hostTack, withTackWorld } from "#test/support/tack-world.ts";
import { beforeAll, describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import { views } from "#test/support/views.ts";
import { envelopeOf, expectViewContract, flat, renderView } from "./human.test-support.ts";

type Captured = Readonly<
  Record<"none" | "preview" | "applied" | "again" | "both" | "partial", PublicEnvelope>
>;

/** Runs `adapter enable` in two worlds, one with a hand-made entry in the way, and keeps each envelope. */
const capture = Effect.gen(function* () {
  const clean = yield* withTackWorld((world) =>
    Effect.gen(function* () {
      const none = yield* hostTack(world, ["adapter", "enable"]);
      const preview = yield* hostTack(world, ["adapter", "enable", "codex"]);
      const applied = yield* hostTack(world, ["adapter", "enable", "codex", "--apply"]);
      const again = yield* hostTack(world, ["adapter", "enable", "codex"]);
      yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]);
      const both = yield* hostTack(world, ["adapter", "enable", "claude", "codex"]);
      return { none, preview, applied, again, both };
    }),
  );
  const partial = yield* withTackWorld((world) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const handMade = path.join(world.primaryRoot, ".agents", "skills", "valid");
      yield* fileSystem.makeDirectory(handMade, { recursive: true });
      yield* fileSystem.writeFileString(path.join(handMade, "SKILL.md"), "hand-made\n");
      return yield* hostTack(world, ["adapter", "enable", "codex", "--apply"]);
    }),
  );
  return {
    none: decodeEnvelope(clean.none.stdout),
    both: decodeEnvelope(clean.both.stdout),
    preview: decodeEnvelope(clean.preview.stdout),
    applied: decodeEnvelope(clean.applied.stdout),
    again: decodeEnvelope(clean.again.stdout),
    partial: decodeEnvelope(partial.stdout),
  } satisfies Captured;
});

let captured: Captured;
beforeAll(async () => {
  captured = await Effect.runPromise(capture.pipe(Effect.scoped, Effect.provide(LiveTestLayer)));
});

const render = (envelope: PublicEnvelope, width = 120) => renderView(envelope, { width, views });

describe("adapter enable", () => {
  it("previews the adapters it enables and the links it makes on every target", () => {
    const output = render(captured.preview);
    expect(flat(output)).toContain(
      "Preview only: nothing was written. Enables codex. Plans 14 changes on every target.",
    );
    expect(flat(output)).toContain("Scope every project and the user target");
    expect(flat(output)).toContain("Enabled adapters none → codex");
    expect(output).toContain("codex → user");
    expect(output).toContain("codex → workspace");
    expect(hintsIn(output)).toEqual(["tack adapter enable codex --apply"]);
  });

  it("reports what it enabled and linked, and names status everywhere", () => {
    const output = render(captured.applied);
    expect(flat(output)).toContain("Applied. Enabled codex. Made 14 changes.");
    expect(flat(output)).toContain("Enabled adapters now codex");
    expect(hintsIn(output)).toEqual(["tack status --all"]);
  });

  it("says when the adapter is already enabled and linked", () => {
    const output = render(captured.again);
    expect(flat(output)).toContain(
      "Preview only: nothing was written. codex is already enabled and linked on every target.",
    );
    expect(flat(output)).toContain("Enabled adapters already codex");
    expect(hintsIn(output)).toEqual([]);
  });

  it("says that several adapters are already enabled and linked", () => {
    expect(flat(render(captured.both))).toContain(
      "claude, codex are already enabled and linked on every target.",
    );
  });

  it("plans nothing when it names no adapter", () => {
    const output = render(captured.none);
    expect(output.split("\n")[0]).not.toContain("none");
    expect(flat(output)).toContain("Enabled adapters are already none; nothing changed.");
    expect(output).not.toContain("→ user");
    expect(hintsIn(output)).toEqual([]);
  });

  it("shows the entry in the way on its target row, not again as a diagnostic", () => {
    const output = render(captured.partial);
    expect(output.split("\n")[0]).toContain("! partial");
    expect(output).toContain("foreign-destination");
    expect(output.match(/foreign-destination/g)?.length).toBe(1);
  });

  it("names every adapter when it enables several", () => {
    const output = render(
      envelopeOf({
        command: "adapter enable",
        plan: Object.assign({}, captured.preview.plan, {
          adapters: ["claude", "codex"],
          toEnable: ["claude", "codex"],
        }),
      }),
    );
    expect(output.split("\n")[0]).toContain("adapter claude, codex");
    expect(hintsIn(output)).toEqual(["tack adapter enable claude codex --apply"]);
  });

  it("keeps the view contract", () => {
    for (const envelope of Object.values(captured)) expectViewContract(envelope, { views });
  });

  it("declines a payload it cannot read", () => {
    const output = render(envelopeOf({ command: "adapter enable", plan: { kind: "other" } }));
    expect(output).toContain("plan");
  });
});
