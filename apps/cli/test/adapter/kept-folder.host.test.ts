import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { ReconciliationPlanSchema } from "../../src/domain/reconciliation/reconciliation-schema.ts";
import { SyncPlanSchema } from "../../src/domain/reconciliation/sync-schema.ts";
import { StatusPayloadSchema } from "../../src/domain/status/status-schema.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { seedSource, skillText } from "#test/support/source-tree.ts";
import {
  flat,
  hostTack,
  humanTack,
  withTackWorld,
  worldGuidanceSkillName,
} from "#test/support/tack-world.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { AdapterDisablementPlanSchema } from "../../src/features/removal/adapter-disablement.ts";
import { enableAdapters } from "../../src/features/reconciliation/adapter.test-support.ts";

const reconciliationPlan = (payload: unknown) => {
  const combined = Schema.decodeUnknownSync(SyncPlanSchema)(payload);
  if (combined.resources === null) throw new Error("Expected resource plan.");
  return Schema.decodeUnknownSync(ReconciliationPlanSchema)(combined.resources);
};

it.layer(LiveTestLayer)("a folder an enabled adapter's harness keeps", (keptIt) => {
  keptIt.effect(
    "is maintained by sync after its adapter is disabled, and never opened by another adapter",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const project = ["--project", "workspace"];
          const codexFolder = path.join(fixture.primaryRoot, ".agents", "skills");
          yield* enableAdapters(fixture.options, ["codex", "cursor"]);
          expectSuccess(yield* hostTack(fixture, ["sync", ...project, "--apply"]));
          expectSuccess(yield* hostTack(fixture, ["adapter", "disable", "codex", "--apply"]));
          expect(yield* fileSystem.exists(path.join(codexFolder, "valid"))).toBe(true);

          // Cursor reads `.agents/skills`: a new pick reaches it, and an unpicked skill leaves it.
          yield* seedSource(fixture.sourceDirectory, {
            "skills/second/SKILL.md": skillText("second", { description: "Second", body: "" }),
          });
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "source:skill:second", ...project]),
          );
          expectSuccess(
            yield* hostTack(fixture, ["pick", "exclude", "source:skill:valid", ...project]),
          );
          const synced = expectSuccess(yield* hostTack(fixture, ["sync", ...project, "--apply"]));
          expect(
            reconciliationPlan(synced.plan).units.map((unit) => [unit.adapter, unit.keptBy]),
          ).toEqual([
            ["codex", ["cursor"]],
            ["cursor", undefined],
          ]);
          expect(yield* fileSystem.exists(path.join(codexFolder, "second"))).toBe(true);
          expect(yield* fileSystem.exists(path.join(codexFolder, "valid"))).toBe(false);

          const status = expectSuccess(yield* hostTack(fixture, ["status", ...project]));
          expect(
            Schema.decodeUnknownSync(StatusPayloadSchema)(status.result)
              .destinations.filter((destination) => destination.adapter === "codex")
              .map((destination) => [destination._tag, path.basename(destination.destinationPath)]),
          ).toEqual([
            ["matching", "second"],
            ["matching", worldGuidanceSkillName],
          ]);

          // The user target holds no Codex link, so Cursor's sync opens no `.agents/skills` there.
          expectSuccess(yield* hostTack(fixture, ["sync", "--user", "--apply"]));
          expect(
            yield* fileSystem.exists(path.join(fixture.homeDirectory, ".agents", "skills")),
          ).toBe(false);
        }),
      ),
  );

  keptIt.effect("counts as many kept links in status as a repeated disable names", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* enableAdapters(fixture.options, ["codex", "cursor"]);
        expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
        expectSuccess(yield* hostTack(fixture, ["adapter", "disable", "codex", "--apply"]));
        const kept = Effect.gen(function* () {
          const text = flat(yield* humanTack(fixture, ["status", "--all"]));
          const again = expectSuccess(yield* hostTack(fixture, ["adapter", "disable", "codex"]));
          return {
            broken: text.includes(", 1 gone or changed"),
            inPlan: Schema.decodeUnknownSync(AdapterDisablementPlanSchema)(again.plan).kept?.length,
            inStatus: [...text.matchAll(/(\d+) links? of codex/gu)].reduce(
              (total, [, count]) => total + Number(count),
              0,
            ),
          };
        });
        const healthy = yield* kept;
        expect(healthy.inStatus).toBeGreaterThan(1);
        expect(healthy).toEqual({
          broken: false,
          inPlan: healthy.inStatus,
          inStatus: healthy.inStatus,
        });

        // A deselected link stays as Tack made it until the next sync removes it.
        const valid = ["source:skill:valid", "--project", "workspace"];
        expectSuccess(yield* hostTack(fixture, ["pick", "exclude", ...valid]));
        expect(yield* kept).toEqual(healthy);
        expectSuccess(yield* hostTack(fixture, ["pick", "remove", ...valid]));

        // A link removed by hand keeps its record; a pick no sync has linked yet has none.
        yield* fileSystem.remove(path.join(fixture.primaryRoot, ".agents", "skills", "valid"));
        yield* seedSource(fixture.sourceDirectory, {
          "skills/second/SKILL.md": skillText("second", { description: "Second", body: "" }),
        });
        expectSuccess(
          yield* hostTack(fixture, [
            "pick",
            "include",
            "source:skill:second",
            "--project",
            "workspace",
          ]),
        );
        expect(yield* kept).toEqual({ ...healthy, broken: true });
      }),
    ),
  );

  keptIt.effect(
    "leaves a skill picked for the user to the user's kept link, as an enabled adapter does",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* enableAdapters(fixture.options, ["codex", "cursor"]);
          // `second` is the project's own, so its Codex folder holds a link Cursor keeps.
          yield* seedSource(fixture.sourceDirectory, {
            "skills/second/SKILL.md": skillText("second", { description: "Second", body: "" }),
          });
          expectSuccess(
            yield* hostTack(fixture, [
              "pick",
              "include",
              "source:skill:second",
              "--project",
              "workspace",
            ]),
          );
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "source:skill:valid", "--user"]),
          );
          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          expectSuccess(yield* hostTack(fixture, ["adapter", "disable", "codex", "--apply"]));

          // `valid` is linked in `~/.agents/skills`, so the project's kept folder leaves it out.
          const status = expectSuccess(yield* hostTack(fixture, ["status", "--all"]));
          expect(
            Schema.decodeUnknownSync(StatusPayloadSchema)(status.result).destinations.filter(
              (destination) => destination._tag !== "matching",
            ),
          ).toEqual([]);
          const synced = reconciliationPlan(
            expectSuccess(yield* hostTack(fixture, ["sync", "--all"])).plan,
          );
          expect(synced.units.flatMap((unit) => unit.actions)).toEqual([]);
          const codexProject = synced.units.find(
            (unit) => unit.adapter === "codex" && unit.target._tag === "project-root",
          );
          expect(codexProject?.keptBy).toEqual(["cursor"]);
          expect(codexProject?.linkedForUser?.map((address) => address.name)).toEqual(["valid"]);
          expect(
            yield* fileSystem.exists(path.join(fixture.primaryRoot, ".agents", "skills", "valid")),
          ).toBe(false);
        }),
      ),
  );

  // Cline and Copilot CLI read `.claude/skills` in a project but not in the home, so Claude Code's
  // project folder stays kept while its home folder goes: the reader's own user link still counts.
  // Cursor reads both, so its disable is the one that takes the home folder of an adapter already off.
  keptIt.effect.each([
    { reader: "cline", enabled: ["claude", "cline"], disabled: ["claude"], off: "claude" },
    { reader: "copilot", enabled: ["claude", "copilot"], disabled: ["claude"], off: "claude" },
    {
      reader: "copilot",
      enabled: ["claude", "copilot", "cursor"],
      disabled: ["claude", "cursor"],
      off: "claude, then cursor",
    },
  ] as const)(
    "leaves a user pick out of a project folder that $reader keeps and links for the user, after a disable of $off",
    ({ disabled, enabled, reader }) =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* enableAdapters(fixture.options, enabled);
          yield* seedSource(fixture.sourceDirectory, {
            "skills/second/SKILL.md": skillText("second", { description: "Second", body: "" }),
          });
          expectSuccess(
            yield* hostTack(fixture, [
              "pick",
              "include",
              "source:skill:second",
              "--project",
              "workspace",
            ]),
          );
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "source:skill:valid", "--user"]),
          );
          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          const homeLink = path.join(fixture.homeDirectory, ".claude", "skills", "valid");
          for (const adapter of disabled) {
            expect(yield* fileSystem.exists(homeLink)).toBe(true);
            expectSuccess(yield* hostTack(fixture, ["adapter", "disable", adapter, "--apply"]));
          }
          expect(yield* fileSystem.exists(homeLink)).toBe(false);

          const status = expectSuccess(yield* hostTack(fixture, ["status", "--all"]));
          expect(
            Schema.decodeUnknownSync(StatusPayloadSchema)(status.result).destinations.filter(
              (destination) => destination._tag !== "matching",
            ),
          ).toEqual([]);
          const synced = reconciliationPlan(
            expectSuccess(yield* hostTack(fixture, ["sync", "--all"])).plan,
          );
          expect(synced.units.flatMap((unit) => unit.actions)).toEqual([]);
          const claudeProject = synced.units.find(
            (unit) => unit.adapter === "claude" && unit.target._tag === "project-root",
          );
          expect(claudeProject?.keptBy).toEqual([reader]);
          expect(claudeProject?.linkedForUser?.map((address) => address.name)).toEqual(["valid"]);
          expect(
            yield* fileSystem.exists(path.join(fixture.primaryRoot, ".claude", "skills", "valid")),
          ).toBe(false);
        }),
      ),
  );
});
