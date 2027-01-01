import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { faultyFileSystem, platformTestError } from "#test/support/faults.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import type { SettingsFilePlan } from "../../domain/settings-entries/plan-schema.ts";
import type { SettingsEntryRecord } from "../../domain/settings-entries/record-schema.ts";
import { emptyState } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import {
  applyHookEntries,
  observeUnsyncedHookEntries,
  planHookEntryRemoval,
} from "./hook-entries.ts";

/** A writer that counts its checkpoints and always holds the state of the given records. */
const countingWriter = (settingsEntries: ReadonlyArray<SettingsEntryRecord> = []) => {
  const checkpoints: Array<unknown> = [];
  const held = emptyState();
  const current = () => ({ ...held, data: { ...held.data, settingsEntries } });
  const writer: StateCheckpointWriter = {
    current,
    checkpoint: (mutate) =>
      Effect.map(mutate(current()), ({ state, value }) => {
        checkpoints.push(state.data.settingsEntries);
        return value;
      }),
    deleteState: () => Effect.void,
    stateExists: () => true,
    stateDirectory: "/home/ada/.tack",
  };
  return { writer, checkpoints };
};

const settingsPlan = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "tack-hooks-" }));
  const settingsPath = path.join(home, ".claude", "settings.json");
  const target = { _tag: "user", canonicalPath: home } as const;
  const resource = {
    kind: "hook",
    name: "review",
    sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
  } as const;
  const entries = [{ event: "Stop", group: reviewGroup }];
  const plan: SettingsFilePlan = {
    settingsPath,
    adapter: "claude",
    target,
    actions: [{ _tag: "entry-add", resource, entries }],
    conflicts: [],
    skipped: [],
  };
  const record: SettingsEntryRecord = {
    settingsPath,
    adapter: "claude",
    target,
    resource,
    entries,
  };
  return { fs, path, settingsPath, plan, record };
});

/** The matcher group the planned hook writes. */
const reviewGroup = { hooks: [{ type: "command", command: "review" }] };

/**
 * A settings file that two targets write, as a project rooted at the home folder shares Codex's
 * `.codex/hooks.json` with the user: it holds one copy of the handler a hook of each recorded.
 */
const sharedFile = Effect.gen(function* () {
  const { fs, path, settingsPath, record } = yield* settingsPlan;
  const other: SettingsEntryRecord = {
    ...record,
    target: {
      _tag: "project-root",
      canonicalPath: path.dirname(path.dirname(settingsPath)),
      projectName: "home",
    },
    resource: { ...record.resource, name: "twin" },
  };
  yield* fs.makeDirectory(path.dirname(settingsPath), { recursive: true });
  const text = JSON.stringify({ hooks: { Stop: [reviewGroup] } });
  yield* fs.writeFileString(settingsPath, text);
  return { fs, settingsPath, record, other, text };
});

it.layer(LiveTestLayer)("applying hook entries", (test) => {
  test.effect("writes nothing and records nothing when the file broke after the plan", () =>
    Effect.gen(function* () {
      const { fs, path, settingsPath, plan } = yield* settingsPlan;
      yield* fs.makeDirectory(path.dirname(settingsPath), { recursive: true });
      yield* fs.writeFileString(settingsPath, "{ broken");
      const { writer, checkpoints } = countingWriter();
      expect(yield* applyHookEntries(writer, [plan])).toEqual([
        {
          settingsPath,
          target: plan.target,
          _tag: "failed",
          issue: "not-json",
        },
      ]);
      expect(yield* fs.readFileString(settingsPath)).toBe("{ broken");
      expect(checkpoints).toEqual([]);
    }),
  );

  test.effect("records nothing and leaves no staged file when the file cannot be written", () =>
    Effect.gen(function* () {
      const { fs, settingsPath, plan } = yield* settingsPlan;
      const { writer, checkpoints } = countingWriter();
      const failing = yield* faultyFileSystem({
        rename: (_from, to) => (to === settingsPath ? platformTestError("rename", to) : undefined),
      });
      const applied = yield* applyHookEntries(writer, [plan]).pipe(
        Effect.provideService(FileSystem.FileSystem, failing),
      );
      expect(applied).toEqual([
        {
          settingsPath,
          target: plan.target,
          _tag: "failed",
          issue: "cannot-write",
        },
      ]);
      expect(checkpoints).toEqual([]);
      expect(yield* fs.exists(`${settingsPath}.tack-new`)).toBe(false);
    }),
  );

  test.effect("writes nothing and records nothing into a settings file that is read-only", () =>
    Effect.gen(function* () {
      const { fs, path, settingsPath, plan } = yield* settingsPlan;
      yield* fs.makeDirectory(path.dirname(settingsPath), { recursive: true });
      yield* fs.writeFileString(settingsPath, '{ "model": "opus" }\n');
      // Someone makes the file read-only to keep tools from rewriting it; its folder stays writable.
      yield* fs.chmod(settingsPath, 0o444);
      const { writer, checkpoints } = countingWriter();
      expect(yield* applyHookEntries(writer, [plan])).toEqual([
        { settingsPath, target: plan.target, _tag: "failed", issue: "cannot-write" },
      ]);
      expect(yield* fs.readFileString(settingsPath)).toBe('{ "model": "opus" }\n');
      expect((yield* fs.stat(settingsPath)).mode & 0o777).toBe(0o444);
      expect(checkpoints).toEqual([]);
    }),
  );

  test.effect("writes through a settings link whose target does not exist yet", () =>
    Effect.gen(function* () {
      const { fs, path, settingsPath, plan } = yield* settingsPlan;
      const target = path.join(path.dirname(path.dirname(settingsPath)), "dotfiles", "claude.json");
      yield* fs.makeDirectory(path.dirname(settingsPath), { recursive: true });
      yield* fs.symlink(target, settingsPath);
      const { writer } = countingWriter();
      expect(yield* applyHookEntries(writer, [plan])).toEqual([
        { _tag: "applied", settingsPath, target: plan.target },
      ]);
      expect(yield* fs.readLink(settingsPath)).toBe(target);
      expect(JSON.parse(yield* fs.readFileString(target))).toEqual({
        hooks: { Stop: [reviewGroup] },
      });
    }),
  );

  test.effect("writes through a settings link to a link, and keeps both links", () =>
    Effect.gen(function* () {
      const { fs, path, settingsPath, plan } = yield* settingsPlan;
      const dotfiles = path.join(path.dirname(path.dirname(settingsPath)), "dotfiles");
      const real = path.join(dotfiles, "claude.json");
      const hop = path.join(dotfiles, "current.json");
      yield* fs.makeDirectory(dotfiles, { recursive: true });
      yield* fs.writeFileString(real, '{ "model": "opus" }\n');
      yield* fs.symlink(real, hop);
      yield* fs.makeDirectory(path.dirname(settingsPath), { recursive: true });
      yield* fs.symlink(hop, settingsPath);
      const { writer } = countingWriter();
      expect(yield* applyHookEntries(writer, [plan])).toEqual([
        { _tag: "applied", settingsPath, target: plan.target },
      ]);
      expect(yield* fs.readLink(settingsPath)).toBe(hop);
      expect(yield* fs.readLink(hop)).toBe(real);
      expect(JSON.parse(yield* fs.readFileString(real))).toEqual({
        model: "opus",
        hooks: { Stop: [reviewGroup] },
      });
    }),
  );

  test.effect("forgets a record without creating the settings file it no longer finds", () =>
    Effect.gen(function* () {
      const { fs, path, settingsPath, plan, record } = yield* settingsPlan;
      const { writer, checkpoints } = countingWriter();
      const retire: SettingsFilePlan = {
        ...plan,
        actions: [{ _tag: "entry-retire", record, reason: "absent", left: [] }],
      };
      expect(yield* applyHookEntries(writer, [retire])).toEqual([
        { _tag: "applied", settingsPath, target: plan.target },
      ]);
      expect(yield* fs.exists(path.dirname(settingsPath))).toBe(false);
      // With its last record gone, the state has no list of records, as one that never held any.
      expect(checkpoints).toEqual([undefined]);
    }),
  );

  test.effect("adopts a hook and leaves the file's bytes as they were", () =>
    Effect.gen(function* () {
      const { fs, path, settingsPath, plan, record } = yield* settingsPlan;
      yield* fs.makeDirectory(path.dirname(settingsPath), { recursive: true });
      // Laid out on one line: a rewrite would indent it.
      const text = JSON.stringify({ model: "opus", hooks: { Stop: [reviewGroup] } });
      yield* fs.writeFileString(settingsPath, text);
      const { writer, checkpoints } = countingWriter();
      const adopt: SettingsFilePlan = {
        ...plan,
        actions: [{ _tag: "entry-adopt", resource: record.resource, entries: record.entries }],
      };
      expect(yield* applyHookEntries(writer, [adopt])).toEqual([
        { _tag: "applied", settingsPath, target: plan.target },
      ]);
      expect(yield* fs.readFileString(settingsPath)).toBe(text);
      expect(checkpoints).toEqual([[record]]);
    }),
  );

  test.effect(
    "reports the one copy left for each hook that no sync plans, whatever the reason",
    () =>
      Effect.gen(function* () {
        const { record, other } = yield* sharedFile;
        const state = emptyState();
        const unsynced = yield* observeUnsyncedHookEntries(
          { ...state, data: { ...state.data, settingsEntries: [record, other] } },
          () => true,
          undefined,
        );
        expect(unsynced).toMatchObject([
          { hooks: ["twin"], reason: "root-unregistered", target: { _tag: "project-root" } },
          { hooks: ["review"], reason: "adapter-disabled", target: { _tag: "user" } },
        ]);
      }),
  );

  test.effect("a cleanup keeps the copy that a hook of another target claims", () =>
    Effect.gen(function* () {
      const { fs, settingsPath, record, other, text } = yield* sharedFile;
      const plans = yield* planHookEntryRemoval(
        [record, other],
        ({ target }) => target._tag === "user",
      );
      expect(plans).toMatchObject([{ actions: [{ _tag: "entry-retire", reason: "absent" }] }]);
      const { writer, checkpoints } = countingWriter([record, other]);
      yield* applyHookEntries(writer, plans);
      expect(yield* fs.readFileString(settingsPath)).toBe(text);
      expect(checkpoints).toEqual([[other]]);

      // The file lost a copy after the plan: applying still takes none that the other hook claims.
      const removal = plans.map((plan): SettingsFilePlan => ({
        ...plan,
        actions: [{ _tag: "entry-remove", record, left: [] }],
      }));
      yield* applyHookEntries(writer, removal);
      expect(yield* fs.readFileString(settingsPath)).toBe(text);
    }),
  );

  test.effect("writes a new file, then records what it wrote", () =>
    Effect.gen(function* () {
      const { fs, settingsPath, plan } = yield* settingsPlan;
      const { writer, checkpoints } = countingWriter();
      expect(yield* applyHookEntries(writer, [plan])).toEqual([
        { _tag: "applied", settingsPath, target: plan.target },
      ]);
      expect(JSON.parse(yield* fs.readFileString(settingsPath))).toEqual({
        hooks: { Stop: [{ hooks: [{ type: "command", command: "review" }] }] },
      });
      expect(checkpoints).toHaveLength(1);
    }),
  );
});
