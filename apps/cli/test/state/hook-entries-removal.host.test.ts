import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { commandSpecs } from "../../src/cli/commands/command-specs.ts";
import { decodeState } from "../../src/domain/state/state-codec.ts";
import { decodeEnvelope, expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { runGit } from "#test/support/git.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, hookText, write } from "#test/support/source-tree.ts";
import {
  addHookSource,
  flat,
  hostTack,
  humanTack,
  withTackWorld,
} from "#test/support/tack-world.ts";
import type { TackWorld } from "#test/support/tack-world.ts";

/** The matcher group the world's `review-batches` hook writes. */
const reviewGroup = { hooks: [{ type: "command", command: "tack-review" }] };
/** The operator's own hook, which Tack never touches. */
const theirGroup = { hooks: [{ type: "command", command: "say done" }] };
/** A settings file that holds the operator's hook alone, and one that holds Tack's beside it. */
const theirs = { hooks: { Stop: [theirGroup] } };
const both = { hooks: { Stop: [theirGroup], UserPromptSubmit: [reviewGroup] } };

/** The settings files Tack writes the hook to: Claude Code's and Codex's, for the user and a root. */
const settingsFiles = Effect.fnUntraced(function* (world: TackWorld, root = world.primaryRoot) {
  const path = yield* Path.Path;
  return {
    userClaude: path.join(world.homeDirectory, ".claude", "settings.json"),
    userCodex: path.join(world.homeDirectory, ".codex", "hooks.json"),
    projectClaude: path.join(root, ".claude", "settings.local.json"),
    projectCodex: path.join(root, ".codex", "hooks.json"),
  };
});

const readJson = Effect.fnUntraced(function* (file: string) {
  return JSON.parse(yield* (yield* FileSystem.FileSystem).readFileString(file)) as unknown;
});

/** The settings files that the state document still holds an entry record for, sorted. */
const recordedFiles = Effect.fnUntraced(function* (world: TackWorld) {
  const fs = yield* FileSystem.FileSystem;
  const state = (yield* Path.Path).join(world.stateDirectory, "state.json");
  if ((yield* fs.exists(state)) === false) return [];
  const document = yield* decodeState(yield* readJson(state));
  return (document.data.settingsEntries ?? []).map(({ settingsPath }) => settingsPath).toSorted();
});

/** The status diagnostics and the settings-entries check of doctor, which read the same report. */
const health = Effect.fnUntraced(function* (world: TackWorld) {
  const status = decodeEnvelope((yield* hostTack(world, ["status", "--all"])).stdout);
  const doctor = decodeEnvelope((yield* hostTack(world, ["doctor"])).stdout);
  const report = Schema.decodeUnknownSync(DoctorReportSchema)(doctor.result);
  return {
    status,
    check: report.checks.find(({ id }) => id === "settings-entries"),
    text: flat(yield* humanTack(world, ["status", "--all"])),
  };
});

/** The arguments that apply a fixed profile, or a bundle of one, to the world's project. */
const fixedTarget = (world: TackWorld) => [
  "--project",
  "workspace",
  "--target-root",
  world.primaryRoot,
  "--force",
  "--apply",
];

/**
 * Delivers the `review-batches` hook for the user and in the project, to Claude Code and to Codex,
 * beside a hook of the operator's own in each of the four files. Its source also declares the
 * profile `ci`, which holds the hook, `bare`, which does not, and `empty`, which holds nothing, so
 * a bundle of it takes no name that a registered source holds.
 */
const deliverHook = Effect.fnUntraced(function* (world: TackWorld) {
  yield* addHookSource(world, {
    "tack.yaml": declare(
      "team",
      "hooks: [{path: hooks}]",
      "profiles: [{name: ci, path: ci.yaml}, {name: bare, path: bare.yaml}, {name: empty, path: empty.yaml}]",
    ),
    "ci.yaml": "version: 1\nname: ci\nmembers: [team:hook:review-batches]\n",
    "bare.yaml": "version: 1\nname: bare\nmembers: [source:skill:valid]\n",
    "empty.yaml": "version: 1\nname: empty\nmembers: []\n",
  });
  const settings = yield* settingsFiles(world);
  for (const file of Object.values(settings)) yield* write(file, JSON.stringify(theirs));
  for (const args of [
    ["adapter", "enable", "claude", "codex", "--apply"],
    ["project", "hooks", "enable", "codex", "--project", "workspace"],
    ["pick", "include", "team:hook:review-batches", "--user"],
    ["pick", "include", "team:hook:review-batches", "--project", "workspace"],
    ["sync", "--all", "--apply"],
  ])
    expectSuccess(yield* hostTack(world, args));
  for (const file of Object.values(settings)) expect(yield* readJson(file), file).toEqual(both);
  return settings;
});

/**
 * Delivers a second hook, `twin`, whose handler equals the one `deliverHook` delivered, for the same
 * targets, and returns the settings files.
 */
const deliverTwin = Effect.fnUntraced(function* (world: TackWorld) {
  const path = yield* Path.Path;
  const settings = yield* deliverHook(world);
  yield* write(
    path.join(path.dirname(world.sourceDirectory), "team", "hooks", "twin.json"),
    hookText("tack-review"),
  );
  for (const args of [
    ["pick", "include", "team:hook:twin", "--user"],
    ["pick", "include", "team:hook:twin", "--project", "workspace"],
    ["sync", "--all", "--apply"],
  ])
    expectSuccess(yield* hostTack(world, args));
  return settings;
});

/**
 * What each command that writes does with the hook entries Tack recorded. A new command fails the
 * test below until it has its place here, and a test of what its run leaves in the settings files.
 */
const entriesAfter = {
  /** Writes, rewrites or takes out entries, so that its targets hold the hooks they select. */
  synced: [
    "init",
    "sync",
    "source-add",
    "project-add",
    "adapter-enable",
    "profile-apply",
    "bundle-apply",
    "explore",
  ],
  /** Takes out the entries of what it cleans up, then forgets their records. */
  takenOut: ["state-clean", "state-reset", "project-refresh"],
  /** Leaves the entries running with their records, and names them in its preview. */
  named: ["source-remove", "project-remove", "adapter-disable"],
  /** Changes what is selected or registered, never a record: the next sync settles the entries. */
  toTheNextSync: [
    "source-relocate",
    "project-rename",
    "project-hooks-enable",
    "project-hooks-disable",
    "pick-include",
    "pick-exclude",
    "pick-remove",
    "profile-enable",
    "profile-disable",
    "import-add",
    "import-remove",
  ],
  /** Has nothing to do with a hook. */
  unrelated: [
    "state-init",
    "extension-enable",
    "extension-disable",
    "profile-save",
    "bundle-export",
  ],
} as const;

it("gives every command that writes its place in the life of a hook entry", () => {
  const writing = commandSpecs.flatMap(({ tag, owner, writes }) =>
    owner === "core" && writes !== "nothing" ? [tag] : [],
  );
  expect(Object.values(entriesAfter).flat().toSorted()).toEqual(writing.toSorted());
});

type SettingsFile = keyof Effect.Success<ReturnType<typeof settingsFiles>>;

it.layer(LiveTestLayer)("hook entries when Tack cleans up", (hookIt) => {
  const userFiles = ["userClaude", "userCodex"] as const;
  const projectFiles = ["projectClaude", "projectCodex"] as const;

  hookIt.effect.each([
    { args: ["state", "clean", "--user"], removed: userFiles },
    { args: ["state", "clean", "--project", "workspace"], removed: projectFiles },
    { args: ["state", "clean", "--all"], removed: [...userFiles, ...projectFiles] },
    { args: ["state", "reset"], removed: [...userFiles, ...projectFiles] },
  ])("tack $args lists the entries of each settings file, then takes out only them", (row) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverHook(world);
        const removed = row.removed.map((name) => settings[name]);
        const preview = expectSuccess(yield* hostTack(world, row.args));
        const action = { _tag: "entry-remove", record: { resource: { name: "review-batches" } } };
        expect(preview.plan).toMatchObject({
          settingsEntries: removed
            .toSorted()
            .map((settingsPath) => ({ settingsPath, actions: [action], conflicts: [] })),
        });
        const text = flat(yield* humanTack(world, row.args));
        expect(text).toContain(
          `${removed.length} hook ${removed.length === 1 ? "entry" : "entries"} to remove`,
        );
        expect(text.match(/remove review-batches/gu)).toHaveLength(removed.length);
        expect(text).toContain("--apply");
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(both);

        const applied = expectSuccess(yield* hostTack(world, [...row.args, "--apply"]));
        expect(applied.plan).toEqual(preview.plan);
        expect(applied.applied).toMatchObject({
          settingsEntries: removed
            .toSorted()
            .map((settingsPath) => ({ _tag: "applied", settingsPath })),
        });
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(removed.includes(file) ? theirs : both);
        expect(yield* recordedFiles(world)).toEqual(
          Object.values(settings)
            .filter((file) => removed.includes(file) === false)
            .toSorted(),
        );
      }),
    ),
  );

  hookIt.effect.each([
    { runs: [["state", "clean", "--user", "--apply"]], emptied: userFiles },
    { runs: [["state", "reset", "--apply"]], emptied: [...userFiles, ...projectFiles] },
    {
      runs: [
        ["project", "hooks", "disable", "codex", "--project", "workspace"],
        ["sync", "--project", "workspace", "--apply"],
      ],
      emptied: ["projectCodex"] as const,
    },
  ])("$runs takes out the one copy left of a handler two hooks wrote", ({ runs, emptied }) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverTwin(world);
        // Someone deletes one of the two equal handlers in each file.
        for (const file of Object.values(settings)) yield* write(file, JSON.stringify(both));
        for (const args of runs) expectSuccess(yield* hostTack(world, args));
        const gone = emptied.map((name) => settings[name]);
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(gone.includes(file) ? theirs : both);
        expect(yield* recordedFiles(world)).toEqual(
          Object.values(settings)
            .filter((file) => gone.includes(file) === false)
            .flatMap((file) => [file, file])
            .toSorted(),
        );
      }),
    ),
  );

  hookIt.effect("project refresh, then its retry, take out the one copy two hooks wrote", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* runGit(world.primaryRoot, ["worktree", "add", "--detach", world.worktreeRoot]);
        const refresh = ["project", "refresh", "--project", "workspace", "--apply"];
        expectSuccess(yield* hostTack(world, refresh));
        const settings = yield* deliverTwin(world);
        const { projectClaude, projectCodex } = yield* settingsFiles(world, world.worktreeRoot);
        yield* write(projectCodex, JSON.stringify(both));
        yield* write(projectClaude, "{ broken");
        yield* fs.remove(path.join(world.primaryRoot, ".git", "worktrees"), { recursive: true });
        expectPartial(yield* hostTack(world, refresh));
        expect(yield* readJson(projectCodex)).toEqual(theirs);

        yield* write(projectClaude, JSON.stringify(both));
        expectSuccess(yield* hostTack(world, ["state", "clean", "--pending", "--all", "--apply"]));
        expect(yield* readJson(projectClaude)).toEqual(theirs);
        expect(yield* recordedFiles(world)).toEqual(
          Object.values(settings)
            .flatMap((file) => [file, file])
            .toSorted(),
        );
      }),
    ),
  );

  hookIt.effect.each(["clean", "reset"])(
    "state %s leaves an edited handler, names it, and forgets its record",
    (command) =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const settings = yield* deliverHook(world);
          const edited = {
            hooks: {
              UserPromptSubmit: [
                { hooks: [{ type: "command", command: "tack-review", timeout: 60 }] },
              ],
            },
          };
          yield* write(settings.userClaude, JSON.stringify(edited));
          const args = ["state", command, ...(command === "clean" ? ["--all"] : []), "--apply"];
          const run = expectPartial(yield* hostTack(world, args));
          expect(run.diagnostics).toMatchObject([
            {
              code: "settings-entry-left",
              message: expect.stringContaining(
                `Tack forgets the hook review-batches, but ${settings.userClaude} holds a changed copy of its handler`,
              ),
              details: {
                settingsPath: settings.userClaude,
                handlers: "`tack-review` under UserPromptSubmit",
              },
            },
          ]);
          expect(yield* readJson(settings.userClaude)).toEqual(edited);
          expect(yield* readJson(settings.userCodex)).toEqual(theirs);
          expect(yield* recordedFiles(world)).toEqual([]);
        }),
      ),
  );

  hookIt.effect(
    "a reset keeps the records of a settings file it cannot read, and a second one settles them",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const state = (yield* Path.Path).join(world.stateDirectory, "state.json");
          const settings = yield* deliverHook(world);
          yield* write(settings.userCodex, "{ broken");
          const warning = {
            code: "settings-file-unreadable",
            message: `Tack cannot take the hook entries of review-batches out of ${settings.userCodex}: it is not valid JSON. They stay there. Fix the file, then run this command again.`,
          };
          expect(
            expectPartial(yield* hostTack(world, ["state", "reset"])).diagnostics,
          ).toMatchObject([warning]);
          const run = expectPartial(yield* hostTack(world, ["state", "reset", "--apply"]));
          expect(run.diagnostics).toMatchObject([warning]);
          // Nothing else is left of the state, and status and doctor still show the entries.
          const left = yield* health(world);
          expect(left.text).toContain(
            "Hook entries left running ~/.codex/hooks.json: review-batches",
          );
          expect(left.check).toMatchObject({ outcome: "warning", subjects: [settings.userCodex] });
          expect(yield* fs.readFileString(settings.userCodex)).toBe("{ broken");
          expect(yield* recordedFiles(world)).toEqual([settings.userCodex]);
          // A retry of owed links has nothing to do with the record, and never deletes it.
          expectSuccess(
            yield* hostTack(world, ["state", "clean", "--pending", "--all", "--apply"]),
          );
          expect(yield* recordedFiles(world)).toEqual([settings.userCodex]);

          yield* write(settings.userCodex, JSON.stringify(both));
          const second = flat(yield* humanTack(world, ["state", "reset", "--apply"]));
          expect(second).toContain("1 hook entry removed, Tack state deleted");
          expect(yield* readJson(settings.userCodex)).toEqual(theirs);
          expect(yield* fs.exists(state)).toBe(false);
        }),
      ),
  );

  hookIt.effect("a reset keeps its state while a settings file cannot be written", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const settings = yield* deliverHook(world);
        yield* fs.chmod(settings.userClaude, 0o444);
        const run = expectPartial(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(run.diagnostics).toMatchObject([
          {
            code: "settings-file-unwritable",
            message: expect.stringContaining("it cannot be written. They stay there."),
          },
        ]);
        expect(yield* readJson(settings.userClaude)).toEqual(both);
        expect(yield* recordedFiles(world)).toEqual([settings.userClaude]);
        const text = flat(yield* humanTack(world, ["state", "reset", "--apply"]));
        expect(text).not.toContain("Tack state deleted");
        expect(text).toContain("1 settings file not written");
        expect(text).toContain("Next tack state reset --apply");
      }),
    ),
  );

  hookIt.effect("state clean --all takes out the entries a removed project left", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverHook(world);
        expectSuccess(yield* hostTack(world, ["project", "remove", "workspace", "--apply"]));
        expect(yield* readJson(settings.projectClaude)).toEqual(both);
        expectSuccess(yield* hostTack(world, ["state", "clean", "--all", "--apply"]));
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(theirs);
        expect(yield* recordedFiles(world)).toEqual([]);
      }),
    ),
  );

  hookIt.effect(
    "project refresh takes the entries out of a worktree that Git no longer lists",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* runGit(world.primaryRoot, ["worktree", "add", "--detach", world.worktreeRoot]);
          expectSuccess(
            yield* hostTack(world, ["project", "refresh", "--project", "workspace", "--apply"]),
          );
          const settings = yield* deliverHook(world);
          const worktree = yield* settingsFiles(world, world.worktreeRoot);
          const left = { hooks: { UserPromptSubmit: [reviewGroup] } };
          const stale = [worktree.projectClaude, worktree.projectCodex];
          for (const file of stale) expect(yield* readJson(file), file).toEqual(left);
          // Git forgets the worktree while its folder stays, so a harness still runs its hooks.
          yield* fs.remove(path.join(world.primaryRoot, ".git", "worktrees"), { recursive: true });
          const refresh = ["project", "refresh", "--project", "workspace"];
          const preview = flat(yield* humanTack(world, refresh));
          expect(preview).toContain("2 hook entries to remove");
          for (const file of stale) expect(preview).toContain(`${file} ·`);
          expectSuccess(yield* hostTack(world, [...refresh, "--apply"]));
          for (const file of stale) expect(yield* readJson(file), file).toEqual({});
          for (const file of Object.values(settings))
            expect(yield* readJson(file), file).toEqual(both);
          expect(yield* recordedFiles(world)).toEqual(Object.values(settings).toSorted());
        }),
      ),
  );

  hookIt.effect("project refresh forgets the records of a worktree whose folder is gone", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        yield* runGit(world.primaryRoot, ["worktree", "add", "--detach", world.worktreeRoot]);
        const refresh = ["project", "refresh", "--project", "workspace"];
        expectSuccess(yield* hostTack(world, [...refresh, "--apply"]));
        const settings = yield* deliverHook(world);
        yield* runGit(world.primaryRoot, ["worktree", "remove", "--force", world.worktreeRoot]);
        expect(flat(yield* humanTack(world, refresh))).toContain("2 hook entries to forget");
        expectSuccess(yield* hostTack(world, [...refresh, "--apply"]));
        expect(yield* recordedFiles(world)).toEqual(Object.values(settings).toSorted());
      }),
    ),
  );

  hookIt.effect("state clean --pending settles the entries a refresh could not take out", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* runGit(world.primaryRoot, ["worktree", "add", "--detach", world.worktreeRoot]);
        const refresh = ["project", "refresh", "--project", "workspace"];
        expectSuccess(yield* hostTack(world, [...refresh, "--apply"]));
        yield* deliverHook(world);
        const { projectClaude } = yield* settingsFiles(world, world.worktreeRoot);
        yield* write(projectClaude, "{ broken");
        yield* fs.remove(path.join(world.primaryRoot, ".git", "worktrees"), { recursive: true });
        const run = expectPartial(yield* hostTack(world, [...refresh, "--apply"]));
        expect(run.diagnostics).toMatchObject([
          {
            code: "settings-file-unreadable",
            message: expect.stringContaining(
              "They stay there. Fix the file, then run `tack state clean --pending --project workspace --apply`.",
            ),
          },
        ]);
        expect(yield* recordedFiles(world)).toContain(projectClaude);
        // Status and doctor name what is owed and its retry, long after the refresh said so.
        const owed = yield* health(world);
        const retry = "tack state clean --pending --project workspace";
        expect(owed.status.status).toBe("partial");
        expect(owed.status.diagnostics).toContainEqual(
          expect.objectContaining({
            code: "settings-entry-owed",
            message: expect.stringMatching(
              /it is not valid JSON\. Fix it, then run `tack state clean --pending --project workspace --apply`/u,
            ),
            details: { settingsPath: projectClaude, hooks: "review-batches" },
          }),
        );
        expect(owed.check?.outcome).toBe("failed");
        expect(owed.check?.next?.join(" ")).toBe(
          `tack --state-dir ${world.stateDirectory} state clean --pending --project workspace`,
        );
        expect(owed.check?.message).toContain(projectClaude);
        expect(flat(yield* humanTack(world, ["status", "--project", "workspace"]))).toContain(
          retry,
        );
        // The root stays owed, so each retry finds it until its file can be changed.
        const pending = ["state", "clean", "--pending"];
        const still = expectPartial(yield* hostTack(world, [...pending, "--all", "--apply"]));
        expect(still.diagnostics).toMatchObject(run.diagnostics);
        // Readable but not writable, it is still owed, and the retry names itself again.
        yield* write(projectClaude, JSON.stringify(both));
        yield* fs.chmod(projectClaude, 0o444);
        expect((yield* health(world)).text).toContain(
          `out of ${projectClaude} yet. Run \`${retry} --apply\`.`,
        );
        const unwritten = flat(yield* humanTack(world, [...pending, "--all", "--apply"]));
        expect(unwritten).toContain("1 settings file not written");
        expect(unwritten).toContain(`Next ${retry}`);
        yield* fs.chmod(projectClaude, 0o644);
        expect(flat(yield* humanTack(world, [...pending, "--project", "workspace"]))).toContain(
          "Project workspace lets go of the roots that left it",
        );
        expectSuccess(yield* hostTack(world, [...pending, "--project", "workspace", "--apply"]));
        expect(yield* readJson(projectClaude)).toEqual(theirs);
        expect(yield* recordedFiles(world)).not.toContain(projectClaude);
        const projects = expectSuccess(yield* hostTack(world, ["project"]));
        expect(JSON.stringify(projects.result)).not.toContain(world.worktreeRoot);
      }),
    ),
  );

  hookIt.effect("a project that lost its last root goes once its hook entries are out", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const git = path.join(path.dirname(world.stateDirectory), "solo.git");
        yield* runGit(world.primaryRoot, ["clone", "--bare", world.primaryRoot, git]);
        yield* runGit(git, ["worktree", "add", "--detach", world.worktreeRoot]);
        yield* deliverHook(world);
        for (const args of [
          ["project", "add", "solo", "--repository-cwd", world.worktreeRoot, "--apply"],
          ["pick", "include", "team:hook:review-batches", "--project", "solo"],
          ["sync", "--project", "solo", "--apply"],
        ])
          expectSuccess(yield* hostTack(world, args));
        const { projectClaude } = yield* settingsFiles(world, world.worktreeRoot);
        yield* write(projectClaude, "{ broken");
        yield* fs.remove(path.join(git, "worktrees"), { recursive: true });
        const refresh = ["project", "refresh", "--project", "solo", "--apply"];
        expectPartial(yield* hostTack(world, refresh));
        expect(yield* recordedFiles(world)).toContain(projectClaude);
        yield* write(projectClaude, JSON.stringify(both));
        // A plain clean takes the entries out and keeps the project, as its picks would go with it.
        expectSuccess(yield* hostTack(world, ["state", "clean", "--project", "solo", "--apply"]));
        expect(yield* readJson(projectClaude)).toEqual(theirs);
        const retry = ["state", "clean", "--pending", "--project", "solo"];
        const left = flat(yield* humanTack(world, retry));
        expect(left).toContain("Project solo has no active root left");
        expect(left).toContain("Next tack state clean --pending --project solo --apply");
        expectSuccess(yield* hostTack(world, [...retry, "--apply"]));
        expect(yield* readJson(projectClaude)).toEqual(theirs);
        expect(yield* recordedFiles(world)).not.toContain(projectClaude);
        const projects = expectSuccess(yield* hostTack(world, ["project"]));
        expect(JSON.stringify(projects.result)).not.toContain('"solo"');
      }),
    ),
  );

  hookIt.effect("a clean that settles a root that left its project finishes its handoff", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* runGit(world.primaryRoot, ["worktree", "add", "--detach", world.worktreeRoot]);
        const refresh = ["project", "refresh", "--project", "workspace", "--apply"];
        expectSuccess(yield* hostTack(world, refresh));
        yield* deliverHook(world);
        const { projectClaude } = yield* settingsFiles(world, world.worktreeRoot);
        yield* write(projectClaude, "{ broken");
        yield* fs.remove(path.join(world.primaryRoot, ".git", "worktrees"), { recursive: true });
        const refused = flat(yield* humanTack(world, refresh));
        expect(refused).toContain("1 settings file not readable");
        expect(refused).toContain("Next tack state clean --pending --project workspace");
        yield* write(projectClaude, JSON.stringify(both));
        // Run again without --pending, the clean covers the root and leaves nothing to retry.
        expectSuccess(
          yield* hostTack(world, ["state", "clean", "--project", "workspace", "--apply"]),
        );
        expect(yield* readJson(projectClaude)).toEqual(theirs);
        const projects = expectSuccess(yield* hostTack(world, ["project"]));
        expect(JSON.stringify(projects.result)).not.toContain(world.worktreeRoot);
      }),
    ),
  );

  hookIt.effect("a clean says which settings file it cannot use, and names its retry", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const settings = yield* deliverHook(world);
        yield* write(settings.userClaude, "{ broken");
        yield* fs.chmod(settings.userCodex, 0o444);
        const clean = ["state", "clean", "--user"];
        expect(flat(yield* humanTack(world, clean))).toContain("1 settings file not readable");
        const applied = flat(yield* humanTack(world, [...clean, "--apply"]));
        expect(applied).toContain("1 settings file not readable, 1 settings file not written");
        expect(applied).toContain("Next tack state clean --user --apply");
      }),
    ),
  );

  hookIt.effect("state clean --project reaches a root its project no longer holds", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* runGit(world.primaryRoot, ["worktree", "add", "--detach", world.worktreeRoot]);
        expectSuccess(
          yield* hostTack(world, ["project", "refresh", "--project", "workspace", "--apply"]),
        );
        yield* deliverHook(world);
        const { projectClaude } = yield* settingsFiles(world, world.worktreeRoot);
        expectSuccess(yield* hostTack(world, ["project", "remove", "workspace", "--apply"]));
        // Registered again after Git forgot the worktree, the project does not hold that root.
        yield* fs.remove(path.join(world.primaryRoot, ".git", "worktrees"), { recursive: true });
        for (const args of [
          ["project", "add", "workspace", "--repository-cwd", world.primaryRoot, "--apply"],
          ["state", "clean", "--project", "workspace", "--apply"],
        ])
          expectSuccess(yield* hostTack(world, args));
        expect(yield* readJson(projectClaude)).toEqual({});
        expect(yield* recordedFiles(world)).not.toContain(projectClaude);
      }),
    ),
  );

  hookIt.effect.each([{ target: "--user" }, { target: "--all" }])(
    "a $target retry of the links a reset still owes never deletes a record left",
    ({ target }) =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const settings = yield* deliverHook(world);
          const link = path.join(world.homeDirectory, ".claude", "skills", "use-tack");
          yield* fs.remove(link, { force: true });
          yield* write(link, "mine");
          yield* write(settings.userCodex, "{ broken");
          expectPartial(yield* hostTack(world, ["state", "reset", "--apply"]));
          yield* fs.remove(link);
          expectSuccess(yield* hostTack(world, ["state", "clean", "--pending", target, "--apply"]));
          expect(yield* recordedFiles(world)).toEqual([settings.userCodex]);
        }),
      ),
  );

  hookIt.effect("a retry that takes out the last hook entry and link of a reset ends it", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const settings = yield* deliverHook(world);
        const link = `${world.primaryRoot}/.claude/skills/valid`;
        yield* fs.remove(link, { force: true });
        yield* write(link, "mine");
        yield* write(settings.projectClaude, "{ broken");
        expectPartial(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(yield* recordedFiles(world)).toEqual([settings.projectClaude]);
        yield* fs.remove(link);
        yield* write(settings.projectClaude, JSON.stringify(both));

        const retry = ["state", "clean", "--pending", "--project", "workspace"];
        expect(expectSuccess(yield* hostTack(world, retry)).plan).toMatchObject({
          deletesState: true,
        });
        expect(expectSuccess(yield* hostTack(world, [...retry, "--apply"])).applied).toMatchObject({
          stateDeleted: true,
        });
        expect(yield* readJson(settings.projectClaude)).toEqual(theirs);
      }),
    ),
  );

  /**
   * The commands that forget a source, a project, an adapter or a fixed profile application and
   * leave its hook entries: each names every file it leaves them in, and keeps every record.
   */
  hookIt.effect.each<{
    readonly args: ReadonlyArray<string>;
    readonly named: ReadonlyArray<SettingsFile>;
    readonly until: string;
  }>([
    {
      args: ["source", "remove", "team"],
      named: [...userFiles, ...projectFiles],
      until: "The next `tack sync --all --apply` removes those that no other picked hook needs",
    },
    {
      args: ["project", "remove", "workspace"],
      named: projectFiles,
      until: "They stay until project workspace is registered again",
    },
    {
      args: ["adapter", "disable", "claude"],
      named: ["userClaude", "projectClaude"],
      until: "They stay until claude is enabled again and synced",
    },
    {
      args: ["adapter", "disable", "codex"],
      named: ["userCodex", "projectCodex"],
      until: "They stay until codex is enabled again and synced",
    },
  ])("tack $args names every settings file whose entries it leaves running", (row) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverHook(world);
        const named = row.named.map((name) => settings[name]).toSorted();
        const preview = expectSuccess(yield* hostTack(world, row.args));
        expect(preview.plan).toMatchObject({
          hookEntriesKept: named.map((settingsPath) => ({
            settingsPath,
            hooks: ["review-batches"],
          })),
        });
        expect(flat(yield* humanTack(world, row.args))).toContain(row.until);
        expectSuccess(yield* hostTack(world, [...row.args, "--apply"]));
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(both);
        expect(yield* recordedFiles(world)).toEqual(Object.values(settings).toSorted());
        // What no sync plans any more stays in sight: the entries a source remove left are pending.
        const { status, check, text } = yield* health(world);
        if (row.args[0] === "source") {
          expect(check?.next).toEqual([
            "tack",
            "--state-dir",
            world.stateDirectory,
            "sync",
            "--all",
          ]);
          expect(status.diagnostics).toContainEqual(
            expect.objectContaining({ code: "settings-entry-pending" }),
          );
          return;
        }
        expect(text).toContain("Hook entries left running");
        expect(text).toContain("tack state clean");
        expect(check).toMatchObject({ outcome: "warning", subjects: named });
        // Taken out by hand, as the preview also offers, they are no longer reported.
        for (const file of named) yield* write(file, JSON.stringify(theirs));
        const after = yield* health(world);
        expect(after.text).not.toContain("Hook entries left running");
        expect(after.check?.outcome).toBe("ok");
      }),
    ),
  );

  hookIt.effect("a source remove that ends a fixed profile names the entries it leaves", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverHook(world);
        expectSuccess(
          yield* hostTack(world, ["profile", "apply", "team:ci", ...fixedTarget(world)]),
        );
        const removal = expectSuccess(
          yield* hostTack(world, ["source", "remove", "team", "--apply"]),
        );
        expect(removal.plan).toMatchObject({
          profileApplications: [{ profileName: "ci", outcome: "dropped" }],
          hookEntriesKept: Object.values(settings)
            .toSorted()
            .map((settingsPath) => ({ settingsPath })),
        });
        expectSuccess(yield* hostTack(world, ["sync", "--all", "--apply"]));
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(theirs);
      }),
    ),
  );

  hookIt.effect.each([
    { runs: [["upgrade"]] },
    { runs: [["extension", "disable", "docs"]] },
    {
      runs: [
        ["extension", "disable", "scripts"],
        ["extension", "enable", "scripts"],
      ],
    },
    { runs: [["project", "rename", "workspace", "app", "--apply"]] },
    { runs: [["project", "hooks", "disable", "codex", "--project", "workspace"]] },
    { runs: [["project", "hooks", "enable", "codex", "--project", "workspace"]] },
    { runs: [["pick", "include", "team:hook:review-batches", "--user"]] },
    { runs: [["pick", "remove", "team:hook:review-batches", "--user"]] },
    { runs: [["pick", "exclude", "team:hook:review-batches", "--user"]] },
    {
      runs: [
        ["profile", "enable", "team:ci", "--project", "workspace"],
        ["profile", "disable", "team:ci", "--project", "workspace"],
      ],
    },
    { runs: [["sync", "--all", "--source", "source", "--apply"]] },
    { runs: [["sync", "--all", "--no-adapters", "--apply"]] },
    { runs: [["state", "clean", "--pending", "--all", "--apply"]] },
  ])("tack $runs keeps every entry and its record, which later syncs plan", ({ runs }) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverHook(world);
        for (const args of runs)
          expect(decodeEnvelope((yield* hostTack(world, args)).stdout).status).toBe("success");
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(both);
        expect(yield* recordedFiles(world)).toEqual(Object.values(settings).toSorted());
      }),
    ),
  );

  hookIt.effect(
    "a sync of one adapter leaves the entries of the others to the next full sync",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const settings = yield* deliverHook(world);
          const { userClaude, userCodex } = settings;
          expectSuccess(
            yield* hostTack(world, ["pick", "exclude", "team:hook:review-batches", "--user"]),
          );
          expectSuccess(
            yield* hostTack(world, ["sync", "--user", "--adapter", "claude", "--apply"]),
          );
          expect(yield* readJson(userClaude)).toEqual(theirs);
          expect(yield* readJson(userCodex)).toEqual(both);
          expect(yield* recordedFiles(world)).toContain(userCodex);
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(yield* readJson(userCodex)).toEqual(theirs);
          expect(yield* recordedFiles(world)).toEqual(
            [settings.projectClaude, settings.projectCodex].toSorted(),
          );
        }),
      ),
  );

  hookIt.effect("adapter enable settles the entries that adapter disable left", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { userCodex, projectCodex } = yield* deliverHook(world);
        for (const args of [
          ["adapter", "disable", "codex", "--apply"],
          ["pick", "exclude", "team:hook:review-batches", "--user"],
          ["adapter", "enable", "codex", "--apply"],
        ])
          expectSuccess(yield* hostTack(world, args));
        expect(yield* readJson(userCodex)).toEqual(theirs);
        expect(yield* readJson(projectCodex)).toEqual(both);
        expect(yield* recordedFiles(world)).not.toContain(userCodex);
      }),
    ),
  );

  hookIt.effect("init run again settles the user's entries, as its sync of the user does", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverHook(world);
        expectSuccess(
          yield* hostTack(world, ["pick", "exclude", "team:hook:review-batches", "--user"]),
        );
        expectSuccess(yield* hostTack(world, ["init"]));
        for (const file of [settings.userClaude, settings.userCodex])
          expect(yield* readJson(file), file).toEqual(theirs);
        expect(yield* recordedFiles(world)).toEqual(
          [settings.projectClaude, settings.projectCodex].toSorted(),
        );
      }),
    ),
  );

  hookIt.effect("source add leaves the entries of the source removed before to a full sync", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const settings = yield* deliverHook(world);
        const team = path.join(path.dirname(world.sourceDirectory), "team");
        expectSuccess(yield* hostTack(world, ["source", "remove", "team", "--apply"]));
        expectSuccess(yield* hostTack(world, ["source", "add", team, "--apply"]));
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(both);
        expect(yield* recordedFiles(world)).toEqual(Object.values(settings).toSorted());
        expectSuccess(yield* hostTack(world, ["sync", "--all", "--apply"]));
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(theirs);
      }),
    ),
  );

  hookIt.effect("project add settles the entries that project remove left", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverHook(world);
        expectSuccess(yield* hostTack(world, ["project", "remove", "workspace", "--apply"]));
        // The picks went with the project, so registered again it selects no hook.
        expectSuccess(
          yield* hostTack(world, [
            "project",
            "add",
            "workspace",
            "--repository-cwd",
            world.primaryRoot,
            "--apply",
          ]),
        );
        for (const file of [settings.projectClaude, settings.projectCodex])
          expect(yield* readJson(file), file).toEqual(theirs);
        expect(yield* recordedFiles(world)).toEqual(
          [settings.userClaude, settings.userCodex].toSorted(),
        );
      }),
    ),
  );

  hookIt.effect("profile apply takes out the entries of a hook its profile does not hold", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const settings = yield* deliverHook(world);
        const run = yield* hostTack(world, [
          "profile",
          "apply",
          "team:bare",
          ...fixedTarget(world),
        ]);
        expect(decodeEnvelope(run.stdout).applied).not.toBeNull();
        for (const file of [settings.projectClaude, settings.projectCodex])
          expect(yield* readJson(file), file).toEqual(theirs);
        expect(yield* recordedFiles(world)).toEqual(
          [settings.userClaude, settings.userCodex].toSorted(),
        );
      }),
    ),
  );

  hookIt.effect("bundle apply takes over the project's entries, and a reset ends them too", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const settings = yield* deliverHook(world);
        const bundle = path.join(path.dirname(world.sourceDirectory), "ci.tar.gz");
        expectSuccess(yield* hostTack(world, ["bundle", "export", "team:ci", bundle, "--apply"]));
        expectSuccess(yield* hostTack(world, ["bundle", "apply", bundle, ...fixedTarget(world)]));
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(both);
        expect(yield* recordedFiles(world)).toEqual(Object.values(settings).toSorted());
        expectSuccess(yield* hostTack(world, ["state", "reset", "--apply"]));
        for (const file of Object.values(settings))
          expect(yield* readJson(file), file).toEqual(theirs);
      }),
    ),
  );

  hookIt.effect("source relocate keeps the records, so the next sync still owns the entries", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const settings = yield* deliverHook(world);
        const team = path.join(path.dirname(world.sourceDirectory), "team");
        yield* fs.rename(team, `${team}-moved`);
        expectSuccess(yield* hostTack(world, ["source", "relocate", team, `${team}-moved`]));
        expect(yield* recordedFiles(world)).toEqual(Object.values(settings).toSorted());
        expect(expectSuccess(yield* hostTack(world, ["sync", "--all"])).diagnostics).toEqual([]);
      }),
    ),
  );

  /** A settings document's text with the operator's own numbers, each of which JavaScript rounds. */
  const withNumbers = (document: object) =>
    `${JSON.stringify({ numbers: [], ...document }, null, 2).replace("[]", "[\n    9007199254740993,\n    0.1234567890123456789,\n    1e400\n  ]")}\n`;

  const exclude = ["pick", "exclude", "team:hook:review-batches", "--user"];
  hookIt.effect.each<{
    readonly command: string;
    readonly runs: (world: TackWorld) => ReadonlyArray<ReadonlyArray<string>>;
    readonly rewritten: ReadonlyArray<SettingsFile>;
  }>([
    {
      command: "sync",
      runs: () => [exclude, ["sync", "--user", "--apply"]],
      rewritten: userFiles,
    },
    { command: "init", runs: () => [exclude, ["init"]], rewritten: userFiles },
    {
      command: "adapter enable",
      runs: () => [
        ["adapter", "disable", "codex", "--apply"],
        exclude,
        ["adapter", "enable", "codex", "--apply"],
      ],
      rewritten: ["userCodex"],
    },
    {
      command: "sync after project hooks disable",
      runs: () => [
        ["project", "hooks", "disable", "codex", "--project", "workspace"],
        ["sync", "--project", "workspace", "--apply"],
      ],
      rewritten: ["projectCodex"],
    },
    {
      command: "project add",
      runs: (world) => [
        ["project", "remove", "workspace", "--apply"],
        ["project", "add", "workspace", "--repository-cwd", world.primaryRoot, "--apply"],
      ],
      rewritten: projectFiles,
    },
    {
      command: "sync after source remove",
      runs: () => [
        ["source", "remove", "team", "--apply"],
        ["sync", "--all", "--apply"],
      ],
      rewritten: [...userFiles, ...projectFiles],
    },
    {
      command: "profile apply",
      runs: (world) => [["profile", "apply", "team:bare", ...fixedTarget(world)]],
      rewritten: projectFiles,
    },
    {
      command: "bundle apply",
      runs: (world) => [
        ["bundle", "export", "team:empty", `${world.stateDirectory}-empty.tar.gz`, "--apply"],
        ["bundle", "apply", `${world.stateDirectory}-empty.tar.gz`, ...fixedTarget(world)],
      ],
      rewritten: projectFiles,
    },
    {
      command: "state clean",
      runs: () => [["state", "clean", "--all", "--apply"]],
      rewritten: [...userFiles, ...projectFiles],
    },
    {
      command: "state reset",
      runs: () => [["state", "reset", "--apply"]],
      rewritten: [...userFiles, ...projectFiles],
    },
  ])("$command keeps every number of a settings file it rewrites", ({ runs, rewritten }) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const settings = yield* deliverHook(world);
        for (const file of Object.values(settings)) yield* write(file, withNumbers(both));
        for (const args of runs(world))
          expect(
            decodeEnvelope((yield* hostTack(world, args)).stdout).status,
            args.join(" "),
          ).not.toBe("failure");
        for (const name of [...userFiles, ...projectFiles])
          expect(yield* fs.readFileString(settings[name]), name).toBe(
            withNumbers(rewritten.includes(name) ? theirs : both),
          );
      }),
    ),
  );

  hookIt.effect(
    "project refresh keeps every number of the settings files of a root it lets go",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* runGit(world.primaryRoot, ["worktree", "add", "--detach", world.worktreeRoot]);
          const refresh = ["project", "refresh", "--project", "workspace", "--apply"];
          expectSuccess(yield* hostTack(world, refresh));
          yield* deliverHook(world);
          const { projectClaude, projectCodex } = yield* settingsFiles(world, world.worktreeRoot);
          const stale = [projectClaude, projectCodex];
          for (const file of stale) yield* write(file, withNumbers(both));
          yield* fs.remove(path.join(world.primaryRoot, ".git", "worktrees"), { recursive: true });
          expectSuccess(yield* hostTack(world, refresh));
          for (const file of stale)
            expect(yield* fs.readFileString(file), file).toBe(withNumbers(theirs));
        }),
      ),
  );
});
