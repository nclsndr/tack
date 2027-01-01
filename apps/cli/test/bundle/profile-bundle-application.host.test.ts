import { saveProfile } from "../../src/features/profiles/profile-save.ts";
import { registerSource, relocateSource } from "../../src/features/sources/source.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { runHost } from "#test/support/host-runner.ts";
import { skillText } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect, PlatformError } from "effect";
import { LiveTestLayer, provideTestFileSystem } from "#test/support/live-test-layer.ts";
import { bundleFixture } from "#test/support/bundle-fixture.ts";
import { mutateStateFixture, stateOptionsAt } from "#test/support/state-fixture.ts";
import { runBundleApply } from "../../src/features/profiles/bundle-apply.ts";
import { readState } from "../../src/services/state-store.ts";
import { runSyncCommand } from "../../src/features/reconciliation/sync-command.ts";
import { enableProfileLayer } from "../../src/features/profiles/profile-layer.ts";
import { withCommandWriter } from "../../src/features/writer/recovered-writer.ts";
import { collectProfileInput } from "../../src/features/profiles/profile-copy.ts";
import { readInvocationSnapshot } from "../../src/features/snapshot/command-snapshot.ts";

it.layer(LiveTestLayer)("bundle application parity and retention", (test) => {
  test.effect(
    "gives the same two fixes in status and in bundle apply for a name a registered source shares with a bundle's source",
    () =>
      Effect.gen(function* () {
        const { path, root, home, options, request, run, write, file } = yield* bundleFixture;
        expect((yield* run(runBundleApply(options, { ...request, file }))).plan.refused).toBe(
          false,
        );
        yield* write("team/tack.yaml", "version: 1\nname: team\nskills: [{path: skills}]\n");
        yield* write("team/skills/lint/SKILL.md", skillText("lint"));
        const team = path.join(root, "team");
        const { id } = (yield* registerSource(options, { sourcePath: team })).registration;
        // A later edit gives it the name of the bundle's review.
        yield* write("team/skills/review/SKILL.md", skillText("review"));
        const fix = `Rename the skill review of the source team (its folder and the name in its SKILL.md), or remove the source at ${team} (registration ${id}) with \`tack source remove <registration ID>\`.`;
        const status = yield* run(
          runHost({
            args: ["--json", "status", "--user"],
            env: { HOME: home, TACK_STATE_DIR: options.stateDirectory },
          }),
        );
        expect(
          decodeEnvelope(status.stdout).diagnostics.filter(
            ({ code }) => code === "resource-name-taken",
          ),
        ).toMatchObject([{ message: expect.stringContaining(` ${fix}`) }]);
        const again = yield* run(runBundleApply(options, { ...request, file, force: true }));
        expect(again.plan.findings).toMatchObject([
          {
            code: "profile-bundle-name-taken",
            message: expect.stringContaining(` ${fix} Then run this command again.`),
          },
        ]);
      }),
  );
  test.effect("never advises removing a folder that only a check names", () =>
    Effect.gen(function* () {
      const { path, root, home, options, request, run, write, file } = yield* bundleFixture;
      yield* run(runBundleApply(options, { ...request, file }));
      const bundled = (yield* readState(options)).data.sources.find(
        (source) => source.bundle !== undefined,
      );
      yield* write("loose/tack.yaml", "version: 1\nname: loose\nskills: [{path: skills}]\n");
      yield* write("loose/skills/review/SKILL.md", skillText("review"));
      const loose = path.join(root, "loose");
      const checked = yield* run(
        runHost({
          args: ["--json", "source", "check", bundled?.canonicalPath ?? "", loose],
          env: { HOME: home, TACK_STATE_DIR: options.stateDirectory },
        }),
      );
      expect(checked.stdout).toContain("Rename the skill review of the source loose");
      expect(checked.stdout).not.toContain("or remove the source");
    }),
  );
  test.effect("retains empty application intent and still requires replacement authorization", () =>
    Effect.gen(function* () {
      const { fs, path, root, options, request, run, write, exportAgain } = yield* bundleFixture;
      yield* write("source/ci.yaml", "version: 1\nname: ci\nmembers: []\n");
      const file = path.join(root, "empty.tar.gz");
      yield* exportAgain(file);
      const first = yield* run(runBundleApply(options, { ...request, file }));
      expect(first.plan.refused).toBe(false);
      const state = yield* readState(options);
      expect(state.data.profileApplications?.[0]?.inventory).toEqual([]);
      expect(state.data.links).toEqual([]);
      expect(
        (yield* run(runBundleApply(options, { ...request, file }))).plan.findings[0]?.code,
      ).toBe("profile-existing-selection");
      expect(
        (yield* run(runBundleApply(options, { ...request, file, force: true }))).plan.refused,
      ).toBe(false);
      expect((yield* readState(options)).data.sources).toEqual(state.data.sources);
      expect(yield* fs.exists(path.join(root, "project/.agents/skills"))).toBe(false);
    }),
  );
  test.effect(
    "refuses editing or rebinding retained artifact projections before changing their bytes",
    () =>
      Effect.gen(function* () {
        const { fs, path, root, options, request, run, file } = yield* bundleFixture;
        yield* run(runBundleApply(options, { ...request, file }));
        const state = yield* readState(options);
        const source = state.data.sources.find((registration) => registration.bundle !== undefined);
        if (source === undefined) throw new Error("Missing bundle source");
        const before = yield* fs.readFileString(path.join(source.canonicalPath, "ci.yaml"));
        const saved = yield* saveProfile(options, {
          sourcePath: source.canonicalPath,
          profile: { version: 1, name: "ci", members: [] },
        });
        expect(saved.saved).toBe(false);
        expect(saved.report.findings.map((finding) => finding.code)).toContain(
          "profile-bundle-immutable",
        );
        expect(yield* fs.readFileString(path.join(source.canonicalPath, "ci.yaml"))).toBe(before);
        expect(
          (yield* Effect.result(
            relocateSource(options, {
              registrationId: source.id,
              sourcePath: path.join(root, "source"),
            }),
          ))["_tag"],
        ).toBe("Failure");
        expect(yield* readState(options)).toEqual(state);
        yield* mutateStateFixture(options, (current) => ({
          ...current,
          data: {
            ...current.data,
            sources: current.data.sources.map((registration) =>
              registration.id !== source.id || registration.bundle === undefined
                ? registration
                : {
                    ...registration,
                    bundle: {
                      ...registration.bundle,
                      bindings: {
                        ...registration.bundle.bindings,
                        team:
                          current.data.sources.find((candidate) => candidate.bundle === undefined)
                            ?.id ?? source.id,
                      },
                    },
                  },
            ),
          },
        }));
        const changed = yield* readState(options);
        expect(
          (yield* run(runBundleApply(options, { ...request, file, force: true }))).plan.findings[0]
            ?.code,
        ).toBe("profile-bundle-identity");
        expect(yield* readState(options)).toEqual(changed);
      }),
  );
  test.effect(
    "keeps an isolated user target fixed and refuses a shared context or redirected parents",
    () =>
      Effect.gen(function* () {
        const { fs, path, root, home, options, request, run, file } = yield* bundleFixture;
        const ordinary = path.join(root, "ordinary-home");
        yield* fs.makeDirectory(path.join(ordinary, ".agents/skills"), { recursive: true });
        const sentinel = path.join(ordinary, ".agents/skills/sentinel");
        yield* fs.writeFileString(sentinel, "ordinary bytes");
        yield* fs.symlink(path.join(ordinary, ".agents"), path.join(home, ".agents"));
        const user = {
          ...request,
          file,
          namespace: { _tag: "user" as const },
          targetRoots: [],
          targetHome: home,
        };
        const before = yield* readState(options);
        expect(
          (yield* run(runBundleApply(options, { ...user, force: true }))).plan.findings[0]?.code,
        ).toBe("profile-target-boundary");
        expect(yield* readState(options)).toEqual(before);
        expect(yield* fs.exists(path.join(options.stateDirectory, "bundles"))).toBe(false);
        yield* fs.rename(path.join(home, ".agents"), path.join(home, "redirected-agents"));
        const applied = yield* run(runBundleApply(options, user));
        expect(applied.plan.refused, JSON.stringify(applied.plan.findings)).toBe(false);
        expect(yield* fs.exists(path.join(home, ".agents/skills/review"))).toBe(true);
        const other = stateOptionsAt(options.stateDirectory, ordinary);
        const sync = yield* run(
          runSyncCommand(other, {
            apply: true,
            cwd: root,
            noDocs: false,
            selector: { _tag: "user" },
          }),
        );
        expect(sync.plan.resources?.causes.map((cause) => cause.code)).toContain(
          "profile-inventory-unresolved",
        );
        expect(
          (yield* run(runBundleApply(other, { ...user, targetHome: ordinary, force: true }))).plan
            .refused,
        ).toBe(true);
        expect(yield* fs.readFileString(sentinel)).toBe("ordinary bytes");
        expect(yield* fs.exists(path.join(ordinary, ".agents/skills/review"))).toBe(false);
      }),
  );
  test.effect(
    "retains registrations, bytes and exact intent after zero successful links, then retries without defaults",
    () =>
      Effect.gen(function* () {
        const { fs, path, project, options, request, run, file } = yield* bundleFixture;
        const failed = {
          ...fs,
          symlink: () =>
            Effect.fail(PlatformError.badArgument({ module: "bundle-test", method: "symlink" })),
        };
        const result = yield* run(
          provideTestFileSystem(runBundleApply(options, { ...request, file }), failed),
        );
        expect(
          result.applied?.resources?.units
            .flatMap((unit) => unit.actions)
            .filter((action) => action["_tag"] === "failed"),
          // The two members.
        ).toHaveLength(2);
        const state = yield* readState(options);
        expect(state.data.links).toEqual([]);
        expect(state.data.sources.filter((source) => source.bundle !== undefined)).toHaveLength(1);
        expect(state.data.profileApplications).toHaveLength(1);
        expect((yield* run(runBundleApply(options, { ...request, file }))).plan.refused).toBe(true);
        const payload = state.data.sources.find(
          (source) => source.bundle !== undefined,
        )?.canonicalPath;
        if (payload === undefined) throw new Error("Missing retained payload");
        expect(yield* fs.exists(payload)).toBe(true);
        yield* run(
          runSyncCommand(options, {
            apply: true,
            cwd: project,
            noDocs: false,
            selector: request.namespace,
          }),
        );
        expect((yield* fs.readDirectory(path.join(project, ".agents/skills"))).sort()).toEqual([
          "review",
          "style",
        ]);
        expect((yield* readState(options)).data.sources).toEqual(state.data.sources);
      }),
  );
  test.effect(
    "keeps foreign-only occupancy separate from selection and retains an incomplete application",
    () =>
      Effect.gen(function* () {
        const { fs, path, project, options, request, run, file } = yield* bundleFixture;
        yield* fs.makeDirectory(path.join(project, ".agents/skills"), { recursive: true });
        for (const name of ["review", "style"])
          yield* fs.writeFileString(path.join(project, ".agents/skills", name), "foreign");
        const applied = yield* run(runBundleApply(options, { ...request, file }));
        expect(applied.plan.existing).toEqual([]);
        expect(applied.plan.refused).toBe(false);
        expect(
          applied.plan.sync?.resources?.plan.units.reduce(
            (sum, unit) => sum + unit.summary.conflict,
            0,
          ),
        ).toBeGreaterThan(0);
        // A foreign entry occupies each member, and no source of the bundle declares guidance.
        expect(
          (yield* readState(options)).data.links.map((link) => link.resource.sourceRegistrationId),
        ).toEqual([]);
        const forced = yield* run(runBundleApply(options, { ...request, file, force: true }));
        expect(forced.plan.refused).toBe(false);
        for (const name of ["review", "style"])
          expect(yield* fs.readFileString(path.join(project, ".agents/skills", name))).toBe(
            "foreign",
          );
      }),
  );
  test.effect(
    "keeps revisions distinct and removes the earlier one once its links moved to the newer one",
    () =>
      Effect.gen(function* () {
        const { fs, path, root, options, request, run, file, exportAgain } = yield* bundleFixture;
        yield* run(runBundleApply(options, { ...request, file }));
        const oldState = yield* readState(options);
        const oldProjection = oldState.data.sources.find((source) => source.bundle !== undefined);
        if (oldProjection === undefined) throw new Error("Missing old projection");
        const skill = path.join(root, "source/skills/review/SKILL.md");
        yield* fs.writeFileString(skill, (yield* fs.readFileString(skill)) + "\nRevision two\n");
        const second = path.join(root, "revision-two.tar.gz");
        yield* exportAgain(second);
        // The earlier revision, in use until now, holds no name against the newer one.
        const newer = yield* run(
          runBundleApply(options, { ...request, file: second, force: true }),
        );
        expect(newer.plan.refused).toBe(false);
        expect(newer.plan.bundle?.identity).not.toBe(oldProjection.bundle?.identity);
        expect(yield* fs.exists(oldProjection.canonicalPath)).toBe(false);
        expect(
          yield* fs.readFileString(
            path.join(request.targetRoots[0], ".agents/skills/review/SKILL.md"),
          ),
        ).toContain("Revision two");
        expect(
          (yield* readState(options)).data.sources.flatMap(({ bundle }) =>
            bundle === undefined ? [] : [bundle.identity],
          ),
        ).toEqual([newer.plan.bundle?.identity]);
      }),
  );
  test.effect(
    "keeps projected defaults out of unrelated daily contexts until a daily context enables the bundle profile",
    () =>
      Effect.gen(function* () {
        const { root, options, request, run, file } = yield* bundleFixture;
        const applied = yield* run(runBundleApply(options, { ...request, file }));
        yield* mutateStateFixture(options, (state) => ({
          ...state,
          data: {
            ...state.data,
            projects: [
              ...state.data.projects,
              { name: "daily", gitCommonDirectory: root + "/daily-git", roots: [root + "/daily"] },
            ],
          },
        }));
        const daily = { _tag: "project" as const, projectName: "daily" };
        const before = yield* collectProfileInput(yield* readInvocationSnapshot(options), {
          user: false,
          projectName: "daily",
        });
        const ids = (yield* readState(options)).data.sources
          .filter((source) => source.bundle !== undefined)
          .map((source) => source.id);
        expect(
          before.members.some((member) => ids.includes(member.address.sourceRegistrationId)),
        ).toBe(false);
        yield* run(
          withCommandWriter(options, (writer, snapshot) =>
            enableProfileLayer(writer, snapshot, {
              reference: applied.plan.reference,
              namespace: daily,
            }),
          ),
        );
        const after = yield* collectProfileInput(yield* readInvocationSnapshot(options), {
          user: false,
          projectName: "daily",
        });
        expect(
          after.members.some((member) => ids.includes(member.address.sourceRegistrationId)),
        ).toBe(true);
      }),
  );
});
