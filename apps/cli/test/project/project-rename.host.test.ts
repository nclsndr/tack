import { decodeEnvelope, expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText, seedSource } from "#test/support/source-tree.ts";
import { hostTack, withTackWorld } from "#test/support/tack-world.ts";
import { expect, it } from "@effect/vitest";
import { extensionProjectFolder } from "@tackup/definitions";
import { Effect, FileSystem, Path, Schema } from "effect";
import { SyncPlanSchema } from "../../src/domain/reconciliation/sync-schema.ts";
import { readState } from "../../src/services/state-store.ts";

const linkActions = (plan: unknown) =>
  (Schema.decodeUnknownSync(SyncPlanSchema)(plan).resources?.units ?? []).flatMap(
    (unit) => unit.actions,
  );

it.layer(LiveTestLayer)("project rename", (renameIt) => {
  renameIt.effect("keeps the links, picks and reviews of a linked project under its new name", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const link = path.join(fixture.primaryRoot, ".agents", "skills", "valid");
        const reviewsOf = (name: string) =>
          extensionProjectFolder(fixture.stateDirectory, "docs", "reviews", name);
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]));
        yield* fileSystem.makeDirectory(path.join(reviewsOf("workspace"), "pending"), {
          recursive: true,
        });
        yield* fileSystem.writeFileString(
          path.join(reviewsOf("workspace"), "pending", "batch.json"),
          "{}",
        );
        const generated = path.join(fixture.stateDirectory, "generated", "projects");
        const statePath = path.join(fixture.stateDirectory, "state.json");
        const before = yield* fileSystem.readFileString(statePath);

        const preview = expectSuccess(
          yield* hostTack(fixture, ["project", "rename", "workspace", "app"]),
        );

        expect(preview.plan).toMatchObject({
          kind: "project-rename-plan",
          previousName: "workspace",
          renamed: true,
          project: { name: "app" },
          movedFolders: [{ from: reviewsOf("workspace"), to: reviewsOf("app") }],
        });
        expect(preview.next).toEqual(["tack project rename workspace app --apply"]);
        expect(yield* fileSystem.readFileString(statePath)).toBe(before);
        expect(yield* fileSystem.exists(reviewsOf("workspace"))).toBe(true);

        const renamed = expectSuccess(
          yield* hostTack(fixture, ["project", "rename", "workspace", "app", "--apply"]),
        );

        expect(renamed.applied).toMatchObject({
          kind: "project-rename",
          previousName: "workspace",
          renamed: true,
          project: { name: "app", roots: [fixture.primaryRoot] },
          movedFolders: [{ from: reviewsOf("workspace"), to: reviewsOf("app") }],
        });
        expect(yield* fileSystem.readLink(link)).toBe(
          path.relative(path.dirname(link), path.join(fixture.sourceDirectory, "skills", "valid")),
        );
        expect(
          yield* fileSystem.readFileString(path.join(reviewsOf("app"), "pending", "batch.json")),
        ).toBe("{}");
        // The sources skill names the project, so the sync writes it under the new name.
        const sourcesSkill = path.join(fixture.primaryRoot, ".agents", "skills", "tack-sources");
        expect(yield* fileSystem.readLink(sourcesSkill)).toContain("generated/projects/app/");
        expect(yield* fileSystem.readDirectory(generated)).toEqual(["app"]);
        expect(yield* fileSystem.readFileString(path.join(sourcesSkill, "SKILL.md"))).toContain(
          "# Tack sources of project app",
        );
        // Everything Tack made is in place, so a sync of the new name has nothing to do.
        const sync = expectSuccess(yield* hostTack(fixture, ["sync", "--project", "app"]));
        expect(linkActions(sync.plan)).toEqual([]);
        const picks = expectSuccess(yield* hostTack(fixture, ["pick", "--project", "app"]));
        expect(JSON.stringify(picks.result)).toContain('"name":"valid"');
        expect(JSON.stringify(yield* readState(fixture.options))).not.toContain('"workspace"');
        // The bare selector still finds the project from inside its root.
        const status = expectSuccess(yield* hostTack(fixture, ["status"]));
        expect(JSON.stringify(status.result)).toContain('"projectName":"app"');
      }),
    ),
  );

  renameIt.effect("keeps an agent pick and its Claude Code link under the new name", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const team = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "team"), {
          "tack.yaml": "version: 1\nname: team\nagents: [{path: agents}]\n",
          "agents/reviewer.md": agentText("reviewer"),
        });
        expectSuccess(yield* hostTack(fixture, ["source", "add", team, "--apply"]));
        expectSuccess(
          yield* hostTack(fixture, [
            "pick",
            "include",
            "team:agent:reviewer",
            "--project",
            "workspace",
          ]),
        );
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        const link = path.join(fixture.primaryRoot, ".claude", "agents", "reviewer.md");
        const target = yield* fileSystem.readLink(link);

        expectSuccess(
          yield* hostTack(fixture, ["project", "rename", "workspace", "app", "--apply"]),
        );

        expect(yield* fileSystem.readLink(link)).toBe(target);
        const state = yield* readState(fixture.options);
        expect(JSON.stringify(state)).not.toContain('"workspace"');
        expect(
          state.data.projects.find((project) => project.name === "app")?.choices,
        ).toContainEqual(
          expect.objectContaining({
            address: expect.objectContaining({ kind: "agent", name: "reviewer" }),
            decision: "include",
          }),
        );
        expect(state.data.links.filter((record) => record.resource.kind === "agent")).toEqual([
          expect.objectContaining({
            destinationPath: link,
            target: expect.objectContaining({ _tag: "project-root", projectName: "app" }),
          }),
        ]);
        // The agent's link is in place under the new name, so a sync of it has nothing to do.
        const sync = expectSuccess(yield* hostTack(fixture, ["sync", "--project", "app"]));
        expect(linkActions(sync.plan)).toEqual([]);
      }),
    ),
  );

  renameIt.effect("previews nothing to apply when the new name is the name", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        // No adapter is enabled in this world, so the project's sync warns, as `project add` did.
        const same = expectPartial(
          yield* hostTack(fixture, ["project", "rename", "workspace", "workspace"]),
        );

        expect(same.plan).toMatchObject({ renamed: false, movedFolders: [] });
        expect(same.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
          "no-adapters-enabled",
        ]);
        expect(same.next).toEqual([]);
      }),
    ),
  );

  renameIt.effect("refuses an unknown project and changes nothing", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const statePath = path.join(fixture.stateDirectory, "state.json");
        const before = yield* fileSystem.readFileString(statePath);

        const refused = yield* hostTack(fixture, ["project", "rename", "missing", "app"]);

        expect(refused.exitCode).not.toBe(0);
        expect(decodeEnvelope(refused.stdout)).toMatchObject({
          classification: "invalid-configuration",
          diagnostics: [{ code: "project-not-found" }],
          next: ["tack project"],
        });
        expect(yield* fileSystem.readFileString(statePath)).toBe(before);
      }),
    ),
  );
});
