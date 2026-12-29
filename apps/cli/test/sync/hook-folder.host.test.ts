import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { runSettingsHooks } from "#test/support/process.ts";
import { declare, hookText, seedSource, write } from "#test/support/source-tree.ts";
import {
  flat,
  hostTack,
  humanTack,
  withTackWorld,
  type TackWorld,
} from "#test/support/tack-world.ts";

/** A matcher group that runs one command, with the handler's other keys. */
const group = (command: string, fields: Readonly<Record<string, unknown>> = {}) => ({
  hooks: [{ type: "command", command, ...fields }],
});
/** The text of a hook that runs each group on `Stop`. */
const stopHook = (...groups: ReadonlyArray<ReturnType<typeof group>>) =>
  hookText("guard", { hooks: { Stop: groups } });

/**
 * Registers the source `team` at `folder` beside the world's own, with the hook `guard` and an
 * executable `check.sh` beside it that prints its arguments, turns on Claude Code and Codex, and
 * returns the source's folder, the user's settings files and the steps of a sequence.
 */
const guardSource = Effect.fnUntraced(function* (world: TackWorld, folder: string, hook: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const team = yield* seedSource(path.join(path.dirname(world.sourceDirectory), folder), {
    "tack.yaml": declare("team", "hooks: [{path: hooks}]"),
    "hooks/guard.json": hook,
    "hooks/check.sh": '#!/bin/sh\nprintf "ran:%s" "$*"\n',
  });
  yield* fs.chmod(path.join(team, "hooks", "check.sh"), 0o755);
  expectSuccess(yield* hostTack(world, ["source", "add", team, "--apply"]));
  expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "codex", "--apply"]));
  const claude = path.join(world.homeDirectory, ".claude", "settings.json");
  const codex = path.join(world.homeDirectory, ".codex", "hooks.json");
  return {
    team,
    claude,
    codex,
    pick: (verb: "include" | "remove", ...scope: ReadonlyArray<string>) =>
      hostTack(world, ["pick", verb, "team:hook:guard", ...scope]).pipe(Effect.map(expectSuccess)),
    held: (file: string) =>
      Effect.map(fs.readFileString(file), (text) => JSON.parse(text) as unknown),
  };
});

it.layer(LiveTestLayer)("a hook that names its folder", (test) => {
  test.effect("runs the script beside it from a folder with spaces and shell characters", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const shell = stopHook(
          group("${TACK_HOOK_DIR}/check.sh plain"),
          group('"${TACK_HOOK_DIR}/check.sh" double'),
          group("'${TACK_HOOK_DIR}/check.sh' single"),
          group('echo "$(${TACK_HOOK_DIR}/check.sh nested)"'),
          group(
            "cat <<'END' >/dev/null\ndon't\nEND\nif cd ${TACK_HOOK_DIR}/..; then hooks/check.sh above; fi",
          ),
        );
        const user = yield* guardSource(world, `it's $HOME "team" & co`, shell);
        yield* user.pick("include", "--user");
        expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        expect(yield* user.held(user.codex)).toEqual(yield* user.held(user.claude));
        expect(yield* runSettingsHooks(user.claude, world.homeDirectory)).toEqual([
          "ran:plain",
          "ran:double",
          "ran:single",
          "ran:nested",
          "ran:above",
        ]);
      }),
    ),
  );

  test.effect("starts it as it is with args, for Claude Code alone, which runs args", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const user = yield* guardSource(
          world,
          "my team",
          stopHook(group("${TACK_HOOK_DIR}/check.sh", { args: ["${TACK_HOOK_DIR}"] })),
        );
        yield* user.pick("include", "--user");
        const sync = expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        const folder = path.join(user.team, "hooks");
        expect(yield* user.held(user.claude)).toEqual({
          hooks: { Stop: [group(`${folder}/check.sh`, { args: [folder] })] },
        });
        expect(sync.plan).toMatchObject({
          settingsEntries: expect.arrayContaining([
            expect.objectContaining({
              adapter: "codex",
              skipped: [expect.objectContaining({ handlerKeys: ["args"] })],
            }),
          ]),
        });
      }),
    ),
  );

  test.effect("keeps every byte of a hook without the placeholder", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const theirs = {
          matcher: "Edit|Write",
          hooks: [
            {
              timeout: 5,
              command: `lint "$TACK_HOOK_DIR" '\${TACK_OTHER}' \\\${TACK_HOOK_DIR} # it's`,
              type: "command",
            },
          ],
        };
        const user = yield* guardSource(
          world,
          "my team",
          hookText("guard", { hooks: { PostToolUse: [theirs] } }),
        );
        yield* user.pick("include", "--user");
        expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        const expected = `${JSON.stringify({ hooks: { PostToolUse: [theirs] } }, null, 2)}\n`;
        expect(yield* fs.readFileString(user.claude)).toBe(expected);
        expect(yield* fs.readFileString(user.codex)).toBe(expected);
      }),
    ),
  );

  test.effect(
    "is found again after its source moves, its command changes and someone edits it",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const user = yield* guardSource(
            world,
            "team",
            stopHook(group("${TACK_HOOK_DIR}/check.sh")),
          );
          yield* user.pick("include", "--user");
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          const holds = (command: string, fields = {}) => ({
            hooks: { Stop: [group(command, fields)] },
          });
          expect(yield* user.held(user.claude)).toEqual(holds(`${user.team}/hooks/check.sh`));

          // The source moves: until a sync, the entry names the old folder and Tack says it is behind.
          const moved = `${user.team}-moved`;
          yield* fs.rename(user.team, moved);
          expectSuccess(yield* hostTack(world, ["source", "relocate", user.team, moved]));
          const behind = expectPartial(yield* hostTack(world, ["status", "--user"]));
          expect(behind.diagnostics).toMatchObject([
            { code: "settings-entry-pending" },
            { code: "settings-entry-pending" },
          ]);
          expect(behind.result).toMatchObject({
            settingsEntries: [
              { conflicts: [], actions: [{ _tag: "entry-replace", replaces: [] }] },
              { conflicts: [], actions: [{ _tag: "entry-replace", replaces: [] }] },
            ],
          });
          expect(flat(yield* humanTack(world, ["doctor"]))).toContain(
            "2 settings files with hook entries a sync would change",
          );
          expect(flat(yield* humanTack(world, ["sync", "--user"]))).toContain("rewrite guard");
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(yield* user.held(user.claude)).toEqual(holds(`${moved}/hooks/check.sh`));
          expect(yield* user.held(user.codex)).toEqual(holds(`${moved}/hooks/check.sh`));
          expect(expectSuccess(yield* hostTack(world, ["status", "--user"])).diagnostics).toEqual(
            [],
          );

          // Its command changes in the source.
          yield* write(
            path.join(moved, "hooks", "guard.json"),
            stopHook(group("${TACK_HOOK_DIR}/check.sh --fix")),
          );
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          const fixing = `${moved}/hooks/check.sh --fix`;
          expect(yield* user.held(user.claude)).toEqual(holds(fixing));

          // Someone edits the entry: it is drift, and --force repairs it.
          yield* write(user.claude, JSON.stringify(holds(fixing, { timeout: 60 })));
          expect(
            expectPartial(yield* hostTack(world, ["sync", "--user", "--apply"])).diagnostics,
          ).toMatchObject([{ code: "settings-entry-drift", details: { hook: "guard" } }]);
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--force", "--apply"]));
          expect(yield* user.held(user.claude)).toEqual(holds(fixing));
        }),
      ),
  );

  test.effect.each([
    {
      way: "a sync once it is not picked",
      runs: [["pick", "remove", "team:hook:guard", "--user"]],
    },
    { way: "a sync once its source is removed", runs: [["source", "remove", "team", "--apply"]] },
    { way: "a state clean", runs: [["state", "clean", "--user", "--apply"]], cleaned: true },
    { way: "a state reset", runs: [["state", "reset", "--apply"]], cleaned: true },
  ])("is taken out by $way, though its folder is gone", ({ runs, cleaned }) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const user = yield* guardSource(
          world,
          "my team",
          stopHook(group("${TACK_HOOK_DIR}/check.sh")),
        );
        yield* user.pick("include", "--user");
        expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        yield* fs.rename(`${user.team}/hooks/check.sh`, `${user.team}/check.sh`);
        for (const run of runs) expectSuccess(yield* hostTack(world, run));
        if (cleaned !== true) expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        expect(yield* user.held(user.claude)).toEqual({});
        expect(yield* user.held(user.codex)).toEqual({});
        // Tack never touches the script: it is the source's.
        expect(yield* fs.exists(`${user.team}/check.sh`)).toBe(true);
      }),
    ),
  );

  test.effect("stays out of the file a team may commit, and the preview says why", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const user = yield* guardSource(world, "team", stopHook(group("team-lint")));
        const project = ["--project", "workspace"];
        const shared = path.join(world.primaryRoot, ".codex", "hooks.json");
        const local = path.join(world.primaryRoot, ".claude", "settings.local.json");
        expectSuccess(yield* hostTack(world, ["project", "hooks", "enable", "codex", ...project]));
        yield* user.pick("include", ...project);
        expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
        expect(yield* user.held(shared)).toEqual({ hooks: { Stop: [group("team-lint")] } });

        // The hook starts to name its folder: its entry leaves the shared file, whose preview says so.
        yield* write(
          path.join(user.team, "hooks", "guard.json"),
          stopHook(group("${TACK_HOOK_DIR}/check.sh")),
        );
        const preview = flat(yield* humanTack(world, ["sync", ...project]));
        expect(preview).toContain(
          "remove guard skip guard · codex reads this project's hooks from a file your team may commit, and this hook holds the path of its folder on this machine: pick it with --user instead",
        );
        const sync = expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
        expect(sync.plan).toMatchObject({
          settingsEntries: expect.arrayContaining([
            expect.objectContaining({
              settingsPath: shared,
              skipped: [expect.objectContaining({ hookFolder: true, events: [] })],
            }),
          ]),
        });
        expect(yield* user.held(shared)).toEqual({});
        const command = `${user.team}/hooks/check.sh`;
        expect(yield* user.held(local)).toEqual({ hooks: { Stop: [group(command)] } });

        // Picked for the user, it reaches Codex in a file nobody else reads.
        yield* user.pick("include", "--user");
        expectSuccess(yield* hostTack(world, ["sync", "--all", "--apply"]));
        expect(yield* user.held(user.codex)).toEqual({ hooks: { Stop: [group(command)] } });
        expect(yield* user.held(shared)).toEqual({});
      }),
    ),
  );
});

it.layer(LiveTestLayer)("source check of a hook that names its folder", (test) => {
  test.effect("reports a script that is missing or not executable, and other placeholders", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const team = yield* seedSource(path.join(path.dirname(world.sourceDirectory), "team"), {
          "tack.yaml": declare("team", "hooks: [{path: hooks}]"),
          "hooks/guard.json": stopHook(
            group("${TACK_HOOK_DIR}/gone.sh"),
            group("bash ${TACK_HOOK_DIR}/unread.sh"),
            group("${TACK_HOOK_DIR}/plain.sh"),
            group("${TACK_HOOK_DIR}/folder"),
            group("${TACK_HOOK_DIR}/check.sh && bash ${TACK_HOOK_DIR}/plain.sh"),
            group("${TACK_HOOK_FOLDER}/check.sh"),
            group("& ${TACK_HOOK_DIR}/check.ps1", { shell: "powershell" }),
          ),
          "hooks/check.ps1": "Write-Output checked\n",
          "hooks/plain.sh": "echo plain\n",
          "hooks/folder/keep.txt": "",
          "hooks/check.sh": "#!/bin/sh\n",
        });
        yield* fs.chmod(path.join(team, "hooks", "check.sh"), 0o755);
        const file = path.join(team, "hooks", "guard.json");
        const beside = (name: string) => path.join(team, "hooks", name);
        const checked = yield* hostTack(world, ["source", "check", team]);
        expect(checked.exitCode).toBe(1);
        expect(JSON.parse(checked.stdout)).toMatchObject({
          result: {
            findings: [
              {
                code: "hook-placeholder-unknown",
                severity: "warning",
                message: expect.stringContaining("holds ${TACK_HOOK_FOLDER}, which Tack does not"),
              },
              {
                code: "hook-script-missing",
                severity: "warning",
                candidatePath: beside("unread.sh"),
              },
              {
                code: "hook-script-missing",
                severity: "error",
                field: "hooks[0]",
                file,
                candidatePath: beside("gone.sh"),
                message:
                  "The hook guard starts ${TACK_HOOK_DIR}/gone.sh, which does not exist. Add the file, or correct the path.",
              },
              {
                code: "hook-script-not-executable",
                severity: "error",
                candidatePath: beside("folder"),
              },
              {
                code: "hook-script-not-executable",
                severity: "error",
                candidatePath: beside("plain.sh"),
              },
            ],
          },
        });
        // The hook stays in the catalog, so the source still counts it.
        expectSuccess(yield* hostTack(world, ["source", "add", team, "--apply"]));

        yield* write(file, stopHook(group("${TACK_HOOK_DIR}/check.sh")));
        expect(
          expectSuccess(yield* hostTack(world, ["source", "check", team])).result,
        ).toMatchObject({ findings: [] });
      }),
    ),
  );
});
