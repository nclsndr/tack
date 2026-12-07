import { expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { hostTack, withTackWorld } from "#test/support/tack-world.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { AdapterEnablementPlanSchema } from "../../src/features/reconciliation/adapter-enablement.ts";
import { readState } from "../../src/services/state-store.ts";

const planOf = (plan: unknown) => Schema.decodeUnknownSync(AdapterEnablementPlanSchema)(plan);

/** The target of each unit the plan links, as `user` or the project root's name. */
const plannedTargets = (plan: unknown) =>
  (planOf(plan).sync.resources?.units ?? []).map((unit) =>
    unit.target._tag === "user" ? "user" : unit.target.projectName,
  );

it.layer(LiveTestLayer)("adapter enable", (enableIt) => {
  enableIt.effect("previews the setting and the links of every target, and writes nothing", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const statePath = path.join(fixture.stateDirectory, "state.json");
        const before = yield* fileSystem.readFileString(statePath);

        const preview = expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex"]));

        expect(preview.applied).toBeNull();
        expect(planOf(preview.plan)).toMatchObject({
          adapters: ["codex"],
          enabledAdapters: [],
          toEnable: ["codex"],
        });
        expect(plannedTargets(preview.plan).toSorted()).toEqual(["user", "workspace"]);
        expect(preview.next).toEqual(["tack adapter enable codex --apply"]);
        expect(yield* fileSystem.readFileString(statePath)).toBe(before);
        expect(
          yield* fileSystem.exists(path.join(fixture.primaryRoot, ".agents", "skills", "valid")),
        ).toBe(false);
      }),
    ),
  );

  enableIt.effect("enables, links every target with --apply, then has nothing left to do", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const applied = expectSuccess(
          yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]),
        );

        expect(applied.applied).toMatchObject({
          kind: "adapter-enablement-application",
          enabledAdapters: ["codex"],
        });
        expect(applied.next).toEqual(["tack status --all"]);
        expect((yield* readState(fixture.options)).data.enabledAdapters).toEqual(["codex"]);
        for (const link of [
          path.join(fixture.primaryRoot, ".agents", "skills", "valid"),
          path.join(fixture.homeDirectory, ".agents", "skills", "use-tack"),
        ])
          expect(yield* fileSystem.exists(link), link).toBe(true);

        const again = expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex"]));
        const plan = planOf(again.plan);
        expect(plan.toEnable).toEqual([]);
        expect(plan.sync.resources?.units.flatMap((unit) => unit.actions)).toEqual([]);
        expect(again.next).toEqual([]);
      }),
    ),
  );

  enableIt.effect("records the setting and reports partial when an entry is in the way", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const handMade = path.join(fixture.primaryRoot, ".agents", "skills", "valid");
        yield* fileSystem.makeDirectory(handMade, { recursive: true });
        yield* fileSystem.writeFileString(path.join(handMade, "SKILL.md"), "hand-made\n");

        const applied = expectPartial(
          yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]),
        );

        expect(applied.diagnostics.map(({ code }) => code)).toContain("foreign-destination");
        expect((yield* readState(fixture.options)).data.enabledAdapters).toEqual(["codex"]);
        expect(yield* fileSystem.readFileString(path.join(handMade, "SKILL.md"))).toBe(
          "hand-made\n",
        );
      }),
    ),
  );

  enableIt.effect("enables an adapter again once its disablement settled", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]));
        expectSuccess(yield* hostTack(fixture, ["adapter", "disable", "codex", "--apply"]));
        expect((yield* readState(fixture.options)).data.enabledAdapters).toEqual([]);

        const enabled = expectSuccess(
          yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]),
        );
        expect(enabled.applied).toMatchObject({ enabledAdapters: ["codex"] });
      }),
    ),
  );
});
