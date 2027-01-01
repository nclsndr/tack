import { agentText, skillText } from "#test/support/source-tree.ts";
import { packBundle, buildBundleManifest } from "../../src/domain/bundles/bundle-codec.ts";
import { registerSource } from "../../src/features/sources/source.ts";
import { expect, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { profileFixture } from "#test/support/profile-fixture.ts";
import { bundleFixture } from "#test/support/bundle-fixture.ts";
import { bundleSourceLabel } from "../../src/domain/bundles/bundle-registration.ts";
import { initializeState, readState } from "../../src/services/state-store.ts";
import { mutateStateFixture, stateOptionsAt } from "#test/support/state-fixture.ts";
import { runBundleExport, inspectBundle } from "../../src/features/profiles/bundle-export.ts";
import { runBundleApply } from "../../src/features/profiles/bundle-apply.ts";
import { runSyncCommand } from "../../src/features/reconciliation/sync-command.ts";
import {
  makeCommandSnapshot,
  readInvocationSnapshot,
} from "../../src/features/snapshot/command-snapshot.ts";
import { collectProfileInput } from "../../src/features/profiles/profile-copy.ts";
import { addSource } from "../../src/features/registration/source-add.ts";
import { checkSource } from "../../src/features/sources/source-check.ts";
import { runProfileApply } from "../../src/features/profiles/profile-apply.ts";
import { requireEnableableLayer } from "../../src/features/profiles/profile-layer.ts";
import { makeExplorerEditor } from "../../src/cli/explorer/editor.ts";
import type { RouteServices } from "../../src/cli/envelope/route-services.ts";
import { makeStyle } from "../../src/cli/human/style.ts";
import { runHost } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { flat } from "#test/support/tack-world.ts";
import { nodeGzip } from "../../src/platform/compression/compression.ts";

/**
 * Replaces the project's bundle by the profile `own` of a source registered as `base`, which leaves
 * the bundle revision unused: `profile apply` removes none.
 */
const replaceByProfile = Effect.fnUntraced(function* (world: Effect.Success<typeof bundleFixture>) {
  yield* world.write(
    "base/tack.yaml",
    "version: 1\nname: base\nskills: [{path: skills}]\nprofiles: [{name: own, path: own.yaml}]\n",
  );
  yield* world.write("base/own.yaml", "version: 1\nname: own\nmembers: [base:skill:base]\n");
  yield* world.write("base/skills/base/SKILL.md", skillText("base"));
  yield* registerSource(world.options, { sourcePath: world.path.join(world.root, "base") });
  const replaced = yield* world.run(
    runProfileApply(world.options, { ...world.request, reference: "base:own", force: true }),
  );
  expect(replaced.plan.refused, JSON.stringify(replaced.plan.findings)).toBe(false);
});

it.layer(LiveTestLayer)("content-only profile bundles", (test) => {
  test.effect("carries nested agents while excluding support files from resource discovery", () =>
    Effect.gen(function* () {
      const { fs, path, root, options, write } = yield* profileFixture;
      yield* write(
        "source/tack.yaml",
        "version: 1\nname: tools\nagents: [{path: agents}]\nprofiles: [{name: ci, path: ci.yaml}]\nbundle-support: [{kind: agent, name: guide, complete: true, files: [agents/nested/support.md], prerequisites: []}]\n",
      );
      yield* write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:agent:guide, tools:agent:other]\n",
      );
      yield* write("source/agents/nested/guide.md", agentText("guide"));
      yield* write("source/agents/nested/other.md", agentText("other"));
      yield* write("source/agents/nested/support.md", "Supporting content");
      const file = path.join(root, "agents.tar.gz");
      const exported = yield* runBundleExport(options, {
        reference: "tools:ci",
        output: file,
        apply: true,
      });
      expect(exported.exported, JSON.stringify(exported.plan.findings)).toBe(true);
      const archive = yield* inspectBundle(file);
      expect(
        archive.manifest.sources[0]?.resources.map((resource) => resource.name).sort(),
      ).toEqual(["guide", "other"]);
      expect(archive.manifest.files.some((entry) => entry.path.endsWith("support.md"))).toBe(true);
      expect(yield* fs.exists(file)).toBe(true);
    }),
  );
  test.effect(
    "checks projection meaning offline and refuses a digest-consistent misleading inventory before mutation",
    () =>
      Effect.gen(function* () {
        const { fs, path, root, options, request, run } = yield* profileFixture;
        const file = path.join(root, "honest.tar.gz");
        yield* runBundleExport(options, { reference: "tools:ci", output: file, apply: true });
        const archive = yield* inspectBundle(file);
        const { identity: _identity, ...content } = archive.manifest;
        const changed = Result.getOrThrow(
          buildBundleManifest({
            ...content,
            sources: content.sources.map((source) => ({
              ...source,
              resources: source.resources.map((resource) => ({ ...resource, direct: false })),
            })),
          }),
        );
        const misleading = path.join(root, "misleading.tar.gz");
        yield* fs.writeFile(
          misleading,
          Result.getOrThrow(packBundle(nodeGzip, changed, archive.entries)),
        );
        expect((yield* Effect.result(inspectBundle(misleading)))["_tag"]).toBe("Failure");
        const before = yield* readState(options);
        expect(
          (yield* run(runBundleApply(options, { ...request, file: misleading }))).plan.refused,
        ).toBe(true);
        expect(yield* readState(options)).toEqual(before);
        expect(yield* fs.exists(path.join(options.stateDirectory, "bundles"))).toBe(false);
      }),
  );
  test.effect(
    "refuses shared boundaries and exclusions before retaining or registering incoming projections",
    () =>
      Effect.gen(function* () {
        const { fs, path, root, options, request, run, sourceId } = yield* profileFixture;
        const file = path.join(root, "guard.tar.gz");
        expect(
          (yield* runBundleExport(options, { reference: "tools:ci", output: file, apply: true }))
            .exported,
        ).toBe(true);
        yield* mutateStateFixture(options, (state) => ({
          ...state,
          data: {
            ...state.data,
            projects: state.data.projects.map((project) => ({
              ...project,
              choices: [
                {
                  address: { kind: "skill", name: "review", sourceRegistrationId: sourceId },
                  decision: "exclude",
                },
              ],
            })),
          },
        }));
        const before = yield* readState(options);
        expect(
          (yield* run(runBundleApply(options, { ...request, file }))).plan.findings[0]?.code,
        ).toBe("profile-existing-selection");
        expect(yield* readState(options)).toEqual(before);
        expect(yield* fs.exists(path.join(options.stateDirectory, "bundles"))).toBe(false);
        yield* fs.makeDirectory(path.join(root, "second"));
        yield* mutateStateFixture(options, (state) => ({
          ...state,
          data: {
            ...state.data,
            projects: state.data.projects.map((project) => ({
              ...project,
              roots: [...project.roots, path.join(root, "second")].sort(),
            })),
          },
        }));
        expect(
          (yield* run(runBundleApply(options, { ...request, file, force: true }))).plan.findings[0]
            ?.code,
        ).toBe("profile-target-boundary");
        expect(yield* fs.exists(path.join(options.stateDirectory, "bundles"))).toBe(false);
        yield* fs.makeDirectory(path.join(root, "other-home"));
        const escaped = stateOptionsAt(options.stateDirectory, root);
        const shared = yield* run(
          runBundleApply(escaped, {
            ...request,
            file,
            namespace: { _tag: "user" },
            targetRoots: [],
            targetHome: path.join(root, "other-home"),
            force: true,
          }),
        );
        expect(shared.plan.refused).toBe(true);
        expect((yield* readState(options)).data.sources).toEqual(before.data.sources);
      }),
  );
  test.effect("protects foreign payload paths and changed retained mappings even with force", () =>
    Effect.gen(function* () {
      const { fs, path, root, options, request, run } = yield* profileFixture;
      const file = path.join(root, "identity.tar.gz");
      yield* runBundleExport(options, { reference: "tools:ci", output: file, apply: true });
      // The source it came from would hold its names.
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: { ...state.data, sources: [] },
      }));
      const { manifest } = yield* inspectBundle(file);
      const payload = path.join(options.stateDirectory, "bundles", manifest.identity);
      yield* fs.makeDirectory(payload, { recursive: true });
      yield* fs.writeFileString(path.join(payload, "sentinel"), "foreign");
      const before = yield* readState(options);
      expect(
        (yield* run(runBundleApply(options, { ...request, file, force: true }))).plan.findings[0]
          ?.code,
      ).toBe("profile-bundle-identity");
      expect(yield* readState(options)).toEqual(before);
      expect(yield* fs.readFileString(path.join(payload, "sentinel"))).toBe("foreign");
      // Move the foreign directory away; the worker never deletes a computed path.
      yield* fs.rename(payload, payload + "-foreign");
      expect((yield* run(runBundleApply(options, { ...request, file }))).plan.refused).toBe(false);
      const applied = yield* readState(options);
      const registration = applied.data.sources.find((source) => source.bundle !== undefined);
      if (registration === undefined) throw new Error("Missing bundle projection");
      yield* fs.writeFileString(
        path.join(registration.canonicalPath, "skills/review/SKILL.md"),
        "changed",
      );
      const changed = yield* run(runBundleApply(options, { ...request, file, force: true }));
      expect(changed.plan.findings[0]?.code).toBe("profile-bundle-identity");
      expect(yield* readState(options)).toEqual(applied);
      const sync = yield* run(
        runSyncCommand(options, {
          apply: true,
          cwd: request.cwd,
          noDocs: false,
          selector: request.namespace,
        }),
      );
      expect(sync.plan.resources?.causes.map((cause) => cause.code)).toContain(
        "profile-inventory-unresolved",
      );
    }),
  );
  test.effect(
    "refuses a bundle whose names its registered originals hold, then maps cross-source required dependencies entirely to bundled bytes",
    () =>
      Effect.gen(function* () {
        const { fs, path, root, options, request, run, write, sourceId } = yield* profileFixture;
        yield* write("team/tack.yaml", "version: 1\nname: team\nskills: [{path: skills}]\n");
        yield* write(
          "team/skills/lint/SKILL.md",
          skillText("lint", { description: "Exported lint", body: "Frozen lint" }),
        );
        const teamId = (yield* registerSource(options, { sourcePath: path.join(root, "team") }))
          .registration.id;
        yield* write(
          "source/tack.yaml",
          "version: 1\nname: tools\ndepends-on: [team]\nskills: [{path: skills}]\nprofiles: [{name: ci, path: ci.yaml}]\n",
        );
        yield* write(
          "source/skills/review/SKILL.md",
          skillText("review", {
            description: "Review",
            tack: ["dependencies:", "  - team:skill:lint"],
            body: "Frozen review",
          }),
        );
        yield* write(
          "source/ci.yaml",
          "version: 1\nname: ci\nmembers: [tools:skill:review, team:skill:lint]\n",
        );
        const file = path.join(root, "cross.tar.gz");
        const exported = yield* runBundleExport(options, {
          reference: "tools:ci",
          output: file,
          apply: true,
        });
        expect(exported.exported, JSON.stringify(exported.plan.findings)).toBe(true);
        yield* write(
          "source/skills/review/SKILL.md",
          skillText("review", { description: "Newer review", body: "NEWER" }),
        );
        yield* write(
          "team/skills/lint/SKILL.md",
          skillText("lint", { description: "Newer lint", body: "NEWER" }),
        );
        // Each name is unique across the state: the originals hold the bundle's names.
        const before = yield* readState(options);
        for (const apply of [false, true]) {
          const refused = yield* run(runBundleApply(options, { ...request, file, apply }));
          expect(refused.plan.refused).toBe(true);
          expect(refused.plan.findings).toEqual([
            {
              code: "profile-bundle-name-taken",
              message: expect.stringMatching(
                new RegExp(
                  `^The bundle's sources take names that sources present hold, and each label and each skill or agent name is unique across Tack's state\\. The skill lint of the bundle source bundle-[0-9a-z]+ has the name of the skill lint of the source team at ${path.join(root, "team", "skills", "lint")}\\. The skill review of the bundle source bundle-[0-9a-z]+ has the name of the skill review of the source tools at ${path.join(root, "source", "skills", "review")}\\. Rename the skill lint of the source team \\(its folder and the name in its SKILL\\.md\\) and the skill review of the source tools \\(its folder and the name in its SKILL\\.md\\), or remove the source at ${path.join(root, "team")} \\(registration ${teamId}\\) and the source at ${path.join(root, "source")} \\(registration ${sourceId}\\) with \`tack source remove <registration ID>\`\\. Then run this command again\\.$`,
                  "u",
                ),
              ),
            },
          ]);
          expect(yield* readState(options)).toEqual(before);
        }
        yield* mutateStateFixture(options, (state) => ({
          ...state,
          data: { ...state.data, sources: [] },
        }));
        const result = yield* run(runBundleApply(options, { ...request, file }));
        expect(result.plan.refused, JSON.stringify(result.plan.findings)).toBe(false);
        // Applied again, the bundle's sources hold their own names.
        const again = yield* run(runBundleApply(options, { ...request, file, force: true }));
        expect(again.plan.refused, JSON.stringify(again.plan.findings)).toBe(false);
        const review = yield* fs.realPath(
          path.join(request.targetRoots[0], ".agents/skills/review"),
        );
        expect(yield* fs.readFileString(path.join(review, "SKILL.md"))).toContain("Frozen review");
        const state = yield* readState(options);
        expect(
          state.data.profileApplications?.[0]?.inventory.every(
            (address) => address.sourceRegistrationId !== sourceId,
          ),
        ).toBe(true);
        yield* fs.rename(path.join(root, "team"), path.join(root, "unavailable-team"));
        yield* run(
          runSyncCommand(options, {
            apply: true,
            cwd: request.cwd,
            noDocs: false,
            selector: request.namespace,
          }),
        );
        expect(
          yield* fs.readFileString(
            path.join(request.targetRoots[0], ".agents/skills/lint/SKILL.md"),
          ),
        ).toContain("Frozen lint");
      }),
  );
  test.effect(
    "refuses a bundle whose label a registered source declares, or whose skill a generated skill's name holds, and names the fix of each",
    () =>
      Effect.gen(function* () {
        const { path, root, options, request, run, write, file, archive, exportAgain } =
          yield* bundleFixture;
        const label = bundleSourceLabel({
          identity: archive.manifest.identity,
          sourceKey: archive.manifest.profile.sourceKey,
        });
        // A source registered under the bundle's label holds it: only removing it frees it, and the
        // name of its skill with it.
        yield* write("holder/tack.yaml", `version: 1\nname: ${label}\nskills: [{path: skills}]\n`);
        yield* write("holder/skills/review/SKILL.md", skillText("review"));
        const holder = path.join(root, "holder");
        const holderId = (yield* registerSource(options, { sourcePath: holder })).registration.id;
        const before = yield* readState(options);
        const labelled = yield* run(runBundleApply(options, { ...request, file }));
        expect(labelled.plan.findings).toEqual([
          {
            code: "profile-bundle-name-taken",
            message: expect.stringMatching(
              new RegExp(
                `^The bundle's sources take names that sources present hold, and each label and each skill or agent name is unique across Tack's state\\. The label ${label} of a bundle source is declared by the source at ${holder} \\(registration ${holderId}\\)\\. The skill review of the bundle source \\S+ has the name of the skill review of the source \\S+ at ${path.join(holder, "skills", "review")}\\. Remove the source at ${holder} \\(registration ${holderId}\\) with \`tack source remove <registration ID>\`\\. Then run this command again\\.$`,
                "u",
              ),
            ),
          },
        ]);
        expect(yield* readState(options)).toEqual(before);
        yield* mutateStateFixture(options, (state) => ({
          ...state,
          data: { ...state.data, sources: [] },
        }));

        // A bundled skill named as the guidance skill of a source registered later stays taken.
        yield* write("source/skills/team-guidance-tk/SKILL.md", skillText("team-guidance-tk"));
        yield* write(
          "source/ci.yaml",
          "version: 1\nname: ci\nmembers: [tools:skill:review, tools:skill:team-guidance-tk]\n",
        );
        const guided = path.join(root, "guided.tar.gz");
        yield* exportAgain(guided);
        yield* write(
          "team/tack.yaml",
          "version: 1\nname: team\nguidance: [{when: Before an edit., body: Ask first.}]\nskills: [{path: skills}]\n",
        );
        yield* write("team/skills/lint/SKILL.md", skillText("lint"));
        yield* registerSource(options, { sourcePath: path.join(root, "team") });
        const generated = yield* run(runBundleApply(options, { ...request, file: guided }));
        expect(generated.plan.findings).toEqual([
          {
            code: "profile-bundle-name-taken",
            message: expect.stringMatching(
              new RegExp(
                "^The bundle's sources take names that sources present hold, and each label and each skill or agent name is unique across Tack's state\\. The skill team-guidance-tk of the bundle source bundle-[0-9a-z]+ has the name of the skill Tack generates for the guidance of the source team\\. A name a built-in source or a skill Tack generates holds stays taken: export the bundle again from a source that renames it\\.$",
                "u",
              ),
            ),
          },
        ]);
      }),
  );
  test.effect(
    "lets a source take a name that only an unused bundle revision holds, keeps it taken while the revision is in use, and refuses every path that would use it again",
    () =>
      Effect.gen(function* () {
        const world = yield* bundleFixture;
        const { path, root, home, options, request, run, write, file, archive } = world;
        // The revision holds review and its dependency style.
        expect((yield* run(runBundleApply(options, { ...request, file }))).plan.refused).toBe(
          false,
        );
        yield* write("other/tack.yaml", "version: 1\nname: other\nskills: [{path: skills}]\n");
        yield* write("other/skills/style/SKILL.md", skillText("style"));
        const other = path.join(root, "other");
        const add = run(addSource(options, { sourcePath: other, apply: true, config: undefined }));
        const before = yield* readState(options);
        expect(yield* Effect.flip(add)).toMatchObject({ code: "resource-name-taken" });
        expect(yield* readState(options)).toEqual(before);

        yield* replaceByProfile(world);
        // Nothing uses the revision now, so it holds no name, though nothing removed it yet.
        const added = yield* add;
        expect(added._tag).toBe("registered");
        const snapshot = yield* readInvocationSnapshot(options);
        expect((yield* snapshot.catalog).nameClashes).toBeUndefined();
        expect((yield* snapshot.catalog).unusedBundleSources).toHaveLength(1);

        // Each path that would put the revision back into use refuses as bundle apply does,
        // before it writes anything.
        const kept = yield* readState(options);
        const revision = kept.data.sources.find(
          ({ bundle }) => bundle?.identity === archive.manifest.identity,
        )?.bundle;
        expect(revision).toBeDefined();
        const label = bundleSourceLabel(revision!);
        const applied = yield* run(
          runProfileApply(options, { ...request, reference: `${label}:ci`, force: true }),
        );
        expect(applied.plan.refused).toBe(true);
        expect(applied.plan.findings).toEqual([
          expect.objectContaining({
            code: "profile-bundle-name-taken",
            message: expect.stringContaining("style"),
          }),
        ]);
        const user = { _tag: "user" } as const;
        expect(
          yield* Effect.flip(
            requireEnableableLayer(snapshot, { reference: `${label}:ci`, namespace: user }),
          ),
        ).toMatchObject({ code: "profile-bundle-name-taken" });
        const style = {
          kind: "skill",
          name: "style",
          sourceRegistrationId:
            kept.data.sources.find(({ bundle }) => bundle === revision)?.id ?? "",
        } as const;
        const pick = (decision: "include" | "exclude") =>
          run(
            runHost({
              args: [
                "--json",
                "--state-dir",
                options.stateDirectory,
                "pick",
                decision,
                `${label}:skill:style`,
                "--user",
              ],
              env: { HOME: home },
            }),
          ).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout)));
        expect(yield* pick("include")).toMatchObject({
          status: "failure",
          diagnostics: [{ code: "profile-bundle-name-taken" }],
        });
        // The explorer refuses the whole batch before its first write, the exclude of review too.
        const editor = makeExplorerEditor({
          stateOptions: options,
          namespace: user,
          style: makeStyle({ color: false, width: 120, homeDirectory: home }),
          cwd: root,
          context: yield* run(Effect.context<RouteServices>()),
        });
        const review = { ...style, name: "review" };
        const batch = yield* editor.apply([
          { kind: "choice", address: review, decision: "exclude" },
          { kind: "choice", address: style, decision: "include" },
        ]);
        expect(batch.stopped).toBe(true);
        expect(flat(batch.lines.join("\n"))).toMatch(
          /The bundle's sources take names .*style.* error profile-bundle-name-taken/u,
        );
        expect(yield* readState(options)).toEqual(kept);
        // An exclude puts nothing into use.
        expect(yield* pick("exclude")).toMatchObject({ status: "success" });
      }),
  );
  test.effect(
    "lets a guided source take a generated name that only an unused bundle revision's skill holds, on both snapshot paths",
    () =>
      Effect.gen(function* () {
        const world = yield* bundleFixture;
        const { path, root, options, request, run, write, exportAgain } = world;
        // A revision with a skill named like the guidance skill of a source labelled blue.
        yield* write("source/skills/blue-guidance-tk/SKILL.md", skillText("blue-guidance-tk"));
        yield* write(
          "source/ci.yaml",
          "version: 1\nname: ci\nmembers: [tools:skill:review, tools:skill:blue-guidance-tk]\n",
        );
        const withBlue = path.join(root, "with-blue.tar.gz");
        yield* exportAgain(withBlue);
        expect(
          (yield* run(runBundleApply(options, { ...request, file: withBlue }))).plan.refused,
        ).toBe(false);
        yield* write(
          "blue/tack.yaml",
          "version: 1\nname: blue\nguidance:\n  - when: Painting.\n    body: Use blue.\nskills: [{path: skills}]\n",
        );
        yield* write("blue/skills/paint/SKILL.md", skillText("paint"));
        const add = run(
          addSource(options, {
            sourcePath: path.join(root, "blue"),
            apply: true,
            config: undefined,
          }),
        );
        // The revision in use holds the name.
        expect(yield* Effect.flip(add)).toMatchObject({ code: "resource-name-taken" });

        yield* replaceByProfile(world);
        expect((yield* add)._tag).toBe("registered");
        const unused = yield* readInvocationSnapshot(options);
        expect((yield* unused.catalog).takenGeneratedNames).toBeUndefined();

        // The same state with the revision in use, read fresh and re-marked from the unused one.
        const unusedIds = (yield* unused.catalog).unusedBundleSources ?? [];
        const revision = unused.state.data.sources.find(({ id }) => unusedIds.includes(id));
        expect(revision).toBeDefined();
        const using = {
          ...unused.state,
          data: {
            ...unused.state.data,
            userChoices: [
              {
                address: {
                  kind: "skill",
                  name: "review",
                  sourceRegistrationId: revision?.id ?? "",
                },
                decision: "include",
              },
            ],
          },
        } as const;
        const taken = (catalog: { readonly takenGeneratedNames?: ReadonlyArray<unknown> }) =>
          catalog.takenGeneratedNames ?? [];
        const remarked = yield* makeCommandSnapshot(using, unused);
        const fresh = yield* makeCommandSnapshot(using);
        expect(taken(yield* remarked.catalog)).toEqual([
          expect.objectContaining({
            resource: expect.objectContaining({ name: "blue-guidance-tk" }),
          }),
        ]);
        expect(taken(yield* remarked.catalog)).toEqual(taken(yield* fresh.catalog));
        expect(taken(yield* (yield* makeCommandSnapshot(unused.state, fresh)).catalog)).toEqual([]);

        // Applying that revision again counts it as used, and refuses.
        const again = yield* run(
          runBundleApply(options, { ...request, file: withBlue, force: true }),
        );
        expect(again.plan.findings).toEqual([
          expect.objectContaining({ code: "profile-bundle-name-taken" }),
        ]);
      }),
  );
  test.effect(
    "settles a name clash with a bundle revision once another revision supersedes it",
    () =>
      Effect.gen(function* () {
        const { path, root, options, request, run, write, file, exportAgain } =
          yield* bundleFixture;
        expect((yield* run(runBundleApply(options, { ...request, file }))).plan.refused).toBe(
          false,
        );
        yield* write("other/tack.yaml", "version: 1\nname: other\nskills: [{path: skills}]\n");
        yield* write("other/skills/audit/SKILL.md", skillText("audit"));
        const other = path.join(root, "other");
        yield* run(addSource(options, { sourcePath: other, apply: true, config: undefined }));
        // A later edit gives the registered source the name the applied revision holds.
        yield* write("other/skills/style/SKILL.md", skillText("style"));
        const clashesOf = Effect.gen(function* () {
          const snapshot = yield* readInvocationSnapshot(options);
          const checked = yield* checkSource(other, yield* snapshot.sourceInspections);
          return {
            catalog: (yield* snapshot.catalog).nameClashes ?? [],
            check: checked.findings.filter(({ code }) => code === "resource-name-taken"),
          };
        });
        const clashing = yield* clashesOf;
        expect(clashing.catalog.map(({ resource }) => resource.path)).toEqual([
          path.join(other, "skills", "style"),
        ]);
        expect(clashing.check).toHaveLength(1);

        yield* write(
          "source/skills/review/SKILL.md",
          skillText("review", { description: "Review" }),
        );
        const third = path.join(root, "third.tar.gz");
        yield* exportAgain(third);
        const superseded = yield* run(
          runBundleApply(options, { ...request, file: third, force: true }),
        );
        expect(superseded.plan.refused, JSON.stringify(superseded.plan.findings)).toBe(false);
        expect(yield* clashesOf).toEqual({ catalog: [], check: [] });
      }),
  );
  test.effect("requires inspectable script/docs support and never executes supplied modules", () =>
    Effect.gen(function* () {
      const { fs, path, root, options, request, run, write } = yield* profileFixture;
      yield* write(
        "source/tack.yaml",
        "version: 1\nname: tools\nscripts: [{name: danger, path: danger.ts, description: Never run}]\ndocs: [{name: guide, path: docs, reader: {components: {module: component.tsx}}}]\nprofiles: [{name: ci, path: ci.yaml}]\n",
      );
      yield* write(
        "source/ci.yaml",
        "version: 1\nname: ci\nmembers: [tools:script:danger, tools:docs:guide]\n",
      );
      yield* write("source/danger.ts", "import './helper.ts'; throw new Error('never run');");
      yield* write("source/helper.ts", "throw new Error('never run helper');");
      yield* write("source/docs/guide.md", "# Guide\n![Diagram](../diagram.svg)\n");
      yield* write("source/diagram.svg", "<svg/>");
      yield* write(
        "source/component.tsx",
        "throw new Error('never run reader component'); export default {};",
      );
      const file = path.join(root, "mixed.tar.gz");
      const requestExport = { reference: "tools:ci", output: file, apply: false };
      expect(
        (yield* runBundleExport(options, requestExport)).plan.findings.some(
          (finding) => finding.code === "profile-bundle-incomplete",
        ),
      ).toBe(true);
      const declaration = yield* fs.readFileString(path.join(root, "source/tack.yaml"));
      yield* write(
        "source/tack.yaml",
        declaration +
          "bundle-support:\n  - {kind: script, name: danger, complete: true, files: [], prerequisites: [Bun], package: none}\n  - {kind: docs, name: guide, complete: true, files: [], prerequisites: []}\n",
      );
      const missing = yield* runBundleExport(options, requestExport);
      expect(missing.plan.findings.map((finding) => finding.message).join(" ")).toContain(
        "helper.ts",
      );
      expect(missing.plan.findings.map((finding) => finding.message).join(" ")).toContain(
        "component.tsx",
      );
      expect(missing.plan.findings.map((finding) => finding.message).join(" ")).toContain(
        "diagram.svg",
      );
      yield* write(
        "source/tack.yaml",
        declaration +
          "bundle-support:\n  - {kind: script, name: danger, complete: true, files: [helper.ts], prerequisites: [Bun], package: none}\n  - {kind: docs, name: guide, complete: true, files: [component.tsx, diagram.svg], prerequisites: []}\n",
      );
      const exported = yield* runBundleExport(options, { ...requestExport, apply: true });
      expect(exported.exported, JSON.stringify(exported.plan.findings)).toBe(true);
      const applied = yield* run(runBundleApply(options, { ...request, file }));
      expect(applied.plan.refused, JSON.stringify(applied.plan.findings)).toBe(false);
      expect(applied.plan.delivery.notes.join(" ")).toContain("never executed");
      expect(yield* fs.exists(path.join(request.targetRoots[0], ".tack/docs"))).toBe(true);
      // Docs need a project, so the user target refuses the bundle, and its plan removes nothing.
      const refused = yield* run(
        runBundleApply(options, {
          ...request,
          file,
          namespace: { _tag: "user" },
          targetRoots: [],
          targetHome: options.homeDirectory,
        }),
      );
      expect(refused.plan).toMatchObject({
        refused: true,
        findings: [{ code: "profile-docs-require-project" }],
      });
      expect(refused.plan).not.toHaveProperty("bundleRevisions");
      expect(refused).not.toHaveProperty("applied");
    }),
  );
  test.effect(
    "exports only direct/required current bytes, then applies offline unforced with fresh retained registrations",
    () =>
      Effect.gen(function* () {
        const { fs, path, root, options, request, run, source, write } = yield* profileFixture;
        yield* write("source/skills/review/support.txt", "current local edit");
        const file = path.join(root, "ci.tar.gz");
        const originalState = yield* readState(options);
        const preview = yield* runBundleExport(options, {
          reference: "tools:ci",
          output: file,
          apply: false,
        });
        expect(preview.plan.findings).toEqual([]);
        expect(yield* fs.exists(file)).toBe(false);
        expect(
          (yield* runBundleExport(options, { reference: "tools:ci", output: file, apply: true }))
            .exported,
        ).toBe(true);
        const checked = yield* inspectBundle(file);
        expect(checked.manifest.sources).toHaveLength(1);
        const json = JSON.stringify(checked.manifest);
        expect(json).not.toContain(source);
        expect(json).not.toContain((yield* readState(options)).data.sources[0]?.id);
        expect(json).not.toContain("notes");
        expect(checked.manifest.files.some((entry) => entry.path.endsWith("support.txt"))).toBe(
          true,
        );
        const home = path.join(root, "recipient-home");
        yield* fs.makeDirectory(home);
        const recipient = stateOptionsAt(path.join(home, "state"), home);
        yield* initializeState(recipient);
        yield* mutateStateFixture(recipient, (state) => ({
          ...state,
          data: {
            ...state.data,
            enabledExtensions: ["docs"],
            projects: originalState.data.projects,
            enabledAdapters: ["codex"],
          },
        }));
        yield* fs.rename(source, path.join(root, "offline-original"));
        const applied = yield* run(runBundleApply(recipient, { file, ...request, apply: true }));
        expect(applied.plan.findings).toEqual([]);
        expect(applied.applied).toBeDefined();
        const state = yield* readState(recipient);
        expect(state.data.sources).toHaveLength(1);
        expect(state.data.sources[0]?.bundle?.identity).toBe(checked.manifest.identity);
        expect(
          state.data.profileApplications?.[0]?.inventory.map((address) => address.name).sort(),
        ).toEqual(["review", "style"]);
        const link = path.join(request.targetRoots[0], ".agents/skills/review");
        expect(yield* fs.realPath(link)).toContain("/bundles/");
        expect(yield* fs.readFileString(path.join(link, "support.txt"))).toBe("current local edit");
        expect(
          (yield* run(runBundleApply(recipient, { file, ...request, apply: true }))).plan.refused,
        ).toBe(true);
        const forced = yield* run(
          runBundleApply(recipient, { file, ...request, force: true, apply: true }),
        );
        expect(forced.plan.refused).toBe(false);
        expect((yield* readState(recipient)).data.sources).toEqual(state.data.sources);
        const ordinary = yield* collectProfileInput(yield* readInvocationSnapshot(recipient), {
          user: true,
        });
        expect(ordinary.members).toEqual([]);
        yield* run(
          runSyncCommand(recipient, {
            apply: true,
            cwd: request.cwd,
            noDocs: false,
            selector: request.namespace,
          }),
        );
        expect(
          (yield* fs.readDirectory(path.join(request.targetRoots[0], ".agents/skills"))).sort(),
        ).toEqual(["review", "style"]);
      }),
  );
});
