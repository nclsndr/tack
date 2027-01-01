import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { decodeEnvelope, expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { StatusPayloadSchema } from "../../src/domain/status/status-schema.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { runGit } from "#test/support/git.ts";
import { declare, hookText, write } from "#test/support/source-tree.ts";
import {
  addHookSource,
  flat,
  hostTack,
  humanTack,
  withTackWorld,
} from "#test/support/tack-world.ts";

/** The matcher group the world's `review-batches` hook writes. */
const reviewGroup = { hooks: [{ type: "command", command: "tack-review" }] };
/** The operator's own hook, which Tack never touches. */
const theirGroup = { hooks: [{ type: "command", command: "say done" }] };

it.layer(LiveTestLayer)("hooks in harness settings", (hookIt) => {
  hookIt.effect(
    "writes a picked hook into Claude Code's and Codex's settings beside the operator's own, and removes only it",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world);
          expectSuccess(
            yield* hostTack(world, ["adapter", "enable", "claude", "codex", "cursor", "--apply"]),
          );
          // The operator keeps the user settings in a dotfiles folder and links them in.
          const dotfiles = yield* write(
            path.join(world.homeDirectory, "dotfiles", "claude-settings.json"),
            `${JSON.stringify({ model: "opus", hooks: { Stop: [theirGroup] } }, null, 4)}\n`,
          );
          yield* fs.chmod(dotfiles, 0o600);
          const settings = path.join(world.homeDirectory, ".claude", "settings.json");
          yield* fs.makeDirectory(path.dirname(settings), { recursive: true });
          yield* fs.symlink(dotfiles, settings);
          const before = yield* fs.readFileString(dotfiles);
          const codex = path.join(world.homeDirectory, ".codex", "hooks.json");

          // A hook is opt-in: until it is picked, a sync writes nothing.
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(yield* fs.readFileString(dotfiles)).toBe(before);

          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
          );
          const preview = flat(yield* humanTack(world, ["sync", "--user"]));
          expect(preview).toContain(
            "Hooks reach claude, codex only: Tack does not write hooks for cursor.",
          );
          expect(preview).toContain(
            "codex runs a new or changed hook only once you trust it in /hooks.",
          );
          expect(preview).toContain("write review-batches");
          // A sync of another source leaves the hook as it is.
          expectSuccess(
            yield* hostTack(world, ["sync", "--user", "--source", "source", "--apply"]),
          );
          expect(yield* fs.readFileString(dotfiles)).toBe(before);
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));

          // The link stays a link; the file it resolves to keeps its mode, layout and keys.
          expect(yield* fs.readLink(settings)).toBe(dotfiles);
          expect((yield* fs.stat(dotfiles)).mode & 0o777).toBe(0o600);
          const written = yield* fs.readFileString(dotfiles);
          expect(written).toBe(
            `${JSON.stringify(
              { model: "opus", hooks: { Stop: [theirGroup], UserPromptSubmit: [reviewGroup] } },
              null,
              4,
            )}\n`,
          );
          // Codex gets the same group in its own hooks file.
          expect(JSON.parse(yield* fs.readFileString(codex))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup] },
          });
          const status = expectSuccess(yield* hostTack(world, ["status", "--user"]));
          expect(status.result).toMatchObject({
            namespaces: [
              {
                undelivered: [
                  {
                    adapter: "cursor",
                    address: { kind: "hook", name: "review-batches" },
                    reason: "capability-unsupported",
                  },
                ],
              },
            ],
          });

          // Someone gives Tack's handler a timeout in both files: Tack keeps it and says so, until --force.
          const changed = { hooks: [{ type: "command", command: "tack-review", timeout: 60 }] };
          yield* fs.writeFileString(
            dotfiles,
            JSON.stringify({
              model: "opus",
              hooks: { Stop: [theirGroup], UserPromptSubmit: [changed] },
            }),
          );
          yield* fs.writeFileString(
            codex,
            JSON.stringify({ hooks: { UserPromptSubmit: [changed], Stop: [theirGroup] } }),
          );
          const drift = expectPartial(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(drift.diagnostics).toMatchObject([
            {
              code: "settings-entry-drift",
              message: expect.stringContaining(
                "its handler `tack-review` under UserPromptSubmit is no longer as Tack wrote it",
              ),
              details: { settingsPath: settings, hook: "review-batches" },
            },
            {
              code: "settings-entry-drift",
              message: expect.stringContaining("`tack sync --user --force --apply`"),
            },
          ]);
          // The hint of a sync of one source names that source.
          const scoped = expectPartial(
            yield* hostTack(world, ["sync", "--user", "--source", "team", "--apply"]),
          );
          expect(scoped.diagnostics).toMatchObject([
            {
              code: "settings-entry-drift",
              message: expect.stringMatching(
                /`tack sync --user --source [\da-f-]{36} --force --apply`/u,
              ),
            },
            { code: "settings-entry-drift" },
          ]);
          // --force writes the hook again in place of the edited handler, and says so.
          expect(flat(yield* humanTack(world, ["sync", "--user", "--force"]))).toContain(
            "rewrite review-batches · replaces `tack-review` under UserPromptSubmit",
          );
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--force", "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(dotfiles))).toEqual({
            model: "opus",
            hooks: { Stop: [theirGroup], UserPromptSubmit: [reviewGroup] },
          });
          expect(JSON.parse(yield* fs.readFileString(codex))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup], Stop: [theirGroup] },
          });

          // Excluded, the hook leaves; the operator's groups and keys stay.
          expectSuccess(
            yield* hostTack(world, ["pick", "exclude", "team:hook:review-batches", "--user"]),
          );
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(dotfiles))).toEqual({
            model: "opus",
            hooks: { Stop: [theirGroup] },
          });
          expect(JSON.parse(yield* fs.readFileString(codex))).toEqual({
            hooks: { Stop: [theirGroup] },
          });
          expect(
            yield* fs.readFileString(path.join(world.stateDirectory, "state.json")),
          ).not.toContain('"entries"');
        }),
      ),
  );

  hookIt.effect(
    "enabling an adapter after the pick previews its hook entries, then writes them",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world);
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
          );
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          const codex = path.join(world.homeDirectory, ".codex", "hooks.json");
          const preview = flat(yield* humanTack(world, ["adapter", "enable", "codex"]));
          expect(preview).toContain(
            "Hook entries ~/.codex/hooks.json · codex write review-batches",
          );
          expect(preview).toContain("tack adapter enable codex --apply");
          expect(yield* fs.exists(codex)).toBe(false);
          const applied = flat(yield* humanTack(world, ["adapter", "enable", "codex", "--apply"]));
          expect(applied).toContain(
            "Hook entries ~/.codex/hooks.json · codex wrote review-batches",
          );
          expect(JSON.parse(yield* fs.readFileString(codex))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup] },
          });
        }),
      ),
  );

  hookIt.effect(
    "writes a project's hooks into each root's personal settings, never the committed ones",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world);
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
          expectSuccess(
            yield* hostTack(world, [
              "pick",
              "include",
              "team:hook:review-batches",
              "--project",
              "workspace",
            ]),
          );
          expectSuccess(yield* hostTack(world, ["sync", "--project", "workspace", "--apply"]));
          const claude = path.join(world.primaryRoot, ".claude");
          expect(
            JSON.parse(yield* fs.readFileString(path.join(claude, "settings.local.json"))),
          ).toEqual({ hooks: { UserPromptSubmit: [reviewGroup] } });
          expect(yield* fs.exists(path.join(claude, "settings.json"))).toBe(false);
        }),
      ),
  );

  // JavaScript holds none of these numbers exactly, so a plain parse and write rounds each one.
  hookIt.effect.each([
    "12345678901234567890",
    "9007199254740993",
    "0.1234567890123456789",
    "1.2345678901234567890e5",
    "1e400",
  ])("keeps the operator's number %s in every settings file, and in its own edited handler", (id) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const pick = (operation: string, ...target: ReadonlyArray<string>) =>
          hostTack(world, ["pick", operation, "team:hook:review-batches", ...target]);
        yield* addHookSource(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "codex", "--apply"]));
        expectSuccess(
          yield* hostTack(world, ["project", "hooks", "enable", "codex", "--project", "workspace"]),
        );
        const textOf = (hooks: object) =>
          `${JSON.stringify({ account: { id: "ID" }, hooks }, null, 2).replace('"ID"', id)}\n`;
        const before = textOf({ Stop: [theirGroup] });
        const files = [
          path.join(world.homeDirectory, ".claude", "settings.json"),
          path.join(world.homeDirectory, ".codex", "hooks.json"),
          path.join(world.primaryRoot, ".claude", "settings.local.json"),
          path.join(world.primaryRoot, ".codex", "hooks.json"),
        ];
        for (const file of files) yield* write(file, before);
        expectSuccess(yield* pick("include", "--user"));
        expectSuccess(yield* pick("include", "--project", "workspace"));
        expectSuccess(yield* hostTack(world, ["sync", "--all", "--apply"]));
        const both = { Stop: [theirGroup], UserPromptSubmit: [reviewGroup] };
        for (const file of files) expect(yield* fs.readFileString(file), file).toBe(textOf(both));
        // Nothing is left to write.
        expect(expectSuccess(yield* hostTack(world, ["sync", "--all"])).diagnostics).toEqual([]);

        // --force names the copy someone edited with its own number, and takes it out.
        const [settings = ""] = files;
        const edited = { hooks: [{ type: "command", command: "tack-review", timeout: "ID" }] };
        yield* write(settings, textOf({ ...both, UserPromptSubmit: [edited] }).replace('"ID"', id));
        const preview = yield* hostTack(world, ["sync", "--user", "--force"]);
        expect(preview.stdout).toContain(`"timeout":${id}`);
        expectSuccess(yield* hostTack(world, ["sync", "--user", "--force", "--apply"]));
        expect(yield* fs.readFileString(settings)).toBe(textOf(both));

        expectSuccess(yield* pick("exclude", "--user"));
        expectSuccess(yield* pick("exclude", "--project", "workspace"));
        expectSuccess(yield* hostTack(world, ["sync", "--all", "--apply"]));
        for (const file of files) expect(yield* fs.readFileString(file), file).toBe(before);
      }),
    ),
  );

  hookIt.effect("reads past a handler whose type or command is a number, and keeps it", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* addHookSource(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        expectSuccess(
          yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
        );
        expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        // Tack's own handler is gone, so each command compares it with the ones in its place.
        const settings = path.join(world.homeDirectory, ".claude", "settings.json");
        const numbers =
          '{"type":"command","command":1e400},{"type":12345678901234567890,"command":"x"}';
        yield* write(settings, `{"hooks":{"UserPromptSubmit":[{"hooks":[${numbers}]}]}}`);
        for (const command of ["sync", "status"])
          expect(
            expectPartial(yield* hostTack(world, [command, "--user"])).diagnostics,
          ).toMatchObject([{ code: "settings-entry-drift" }]);
        const doctor = decodeEnvelope((yield* hostTack(world, ["doctor"])).stdout);
        expect(doctor.diagnostics).not.toContainEqual(
          expect.objectContaining({ code: "internal-error" }),
        );
        const force = ["sync", "--user", "--force"];
        expect(flat(yield* humanTack(world, force))).toContain(
          "writes beside `1e400` under UserPromptSubmit",
        );
        expectSuccess(yield* hostTack(world, [...force, "--apply"]));
        expect((yield* fs.readFileString(settings)).replaceAll(/\s+/gu, "")).toBe(
          `{"hooks":{"UserPromptSubmit":[{"hooks":[${numbers}]},${JSON.stringify(reviewGroup)}]}}`,
        );
      }),
    ),
  );

  hookIt.effect(
    "never replaces with --force a handler Tack never wrote, in the place of one someone deleted",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world, {
            "hooks/guard.json": JSON.stringify({
              description: "Checks the work before the agent stops.",
              hooks: { Stop: [{ hooks: [{ type: "command", command: "lab-guard stop" }] }] },
            }),
          });
          expectSuccess(
            yield* hostTack(world, ["adapter", "enable", "claude", "codex", "--apply"]),
          );
          // The user's own Stop handler predates Tack, in both harnesses.
          const own = { hooks: [{ type: "command", command: "user-own-stop" }] };
          const guard = { hooks: [{ type: "command", command: "lab-guard stop" }] };
          const files = [
            path.join(world.homeDirectory, ".claude", "settings.json"),
            path.join(world.homeDirectory, ".codex", "hooks.json"),
          ];
          for (const file of files) yield* write(file, JSON.stringify({ hooks: { Stop: [own] } }));
          expectSuccess(yield* hostTack(world, ["pick", "include", "team:hook:guard", "--user"]));
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          // The user deletes Tack's group, which leaves their own handler alone in its place.
          for (const file of files) yield* write(file, JSON.stringify({ hooks: { Stop: [own] } }));
          const preview = flat(yield* humanTack(world, ["sync", "--user", "--force"]));
          expect(preview).toContain(
            "writes beside `user-own-stop` under Stop, which does not run Tack's command",
          );
          expect(preview).not.toContain("replaces `user-own-stop`");
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--force", "--apply"]));
          for (const file of files)
            expect(JSON.parse(yield* fs.readFileString(file)), file).toEqual({
              hooks: { Stop: [own, guard] },
            });
        }),
      ),
  );

  hookIt.effect(
    "never replaces with --force a handler that runs another command, whatever else it shares with Tack's",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fmt = { type: "command", command: "lab-fmt --changed", timeout: 30 };
          yield* addHookSource(world, {
            "hooks/fmt.json": JSON.stringify({
              description: "Formats each file the agent writes.",
              hooks: { PostToolUse: [{ matcher: "Edit|Write", hooks: [fmt] }] },
            }),
          });
          expectSuccess(
            yield* hostTack(world, ["adapter", "enable", "claude", "codex", "--apply"]),
          );
          // The user's own formatter shares the event, the matcher, the type and the timeout.
          const own = {
            matcher: "Edit|Write",
            hooks: [{ type: "command", command: "user-prettier", timeout: 30 }],
          };
          const files = [
            path.join(world.homeDirectory, ".claude", "settings.json"),
            path.join(world.homeDirectory, ".codex", "hooks.json"),
          ];
          for (const file of files)
            yield* write(file, JSON.stringify({ hooks: { PostToolUse: [own] } }));
          expectSuccess(yield* hostTack(world, ["pick", "include", "team:hook:fmt", "--user"]));
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          // The user deletes Tack's group: only their own formatter is left in its place.
          for (const file of files)
            yield* write(file, JSON.stringify({ hooks: { PostToolUse: [own] } }));
          const preview = flat(yield* humanTack(world, ["sync", "--user", "--force"]));
          expect(preview).toContain(
            "writes beside `user-prettier` under PostToolUse `Edit|Write`, which does not run Tack's command",
          );
          expect(preview).not.toContain("replaces `user-prettier`");
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--force", "--apply"]));
          for (const file of files)
            expect(JSON.parse(yield* fs.readFileString(file)), file).toEqual({
              hooks: { PostToolUse: [own, { matcher: "Edit|Write", hooks: [fmt] }] },
            });
        }),
      ),
  );

  hookIt.effect(
    "writes a project's hooks into Codex's .codex/hooks.json only while the project's hooks are on, beside the team's",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world);
          expectSuccess(
            yield* hostTack(world, ["adapter", "enable", "claude", "codex", "--apply"]),
          );
          const project = ["--project", "workspace"];
          const shared = path.join(world.primaryRoot, ".codex", "hooks.json");
          const local = path.join(world.primaryRoot, ".claude", "settings.local.json");
          // The team commits its own Codex hooks.
          const teamGroup = { hooks: [{ type: "command", command: "team-lint" }] };
          const committed = JSON.stringify({ hooks: { Stop: [teamGroup] } });
          yield* write(shared, committed);
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", ...project]),
          );

          // Enabling Codex is not the opt-in: the committed file stays as the team wrote it.
          const hint = flat(yield* humanTack(world, ["sync", ...project]));
          expect(hint).toContain(
            "`tack project hooks enable codex --project workspace` writes the hooks of project workspace for codex into the file its team may commit.",
          );
          // The command the preview prints, which turns the hooks on below exactly as printed.
          const printed = /`tack (project hooks enable [^`]*)`/u.exec(hint)?.[1]?.split(" ") ?? [];
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
          /** Whether status lists the hook as one Codex does not get in the project. */
          const undeliveredForCodex = Effect.fnUntraced(function* () {
            const status = decodeEnvelope((yield* hostTack(world, ["status", ...project])).stdout);
            const report = Schema.decodeUnknownSync(StatusPayloadSchema)(status.result);
            return report.namespaces
              .flatMap(({ undelivered }) => undelivered)
              .some(
                ({ adapter, address, reason }) =>
                  adapter === "codex" &&
                  address.kind === "hook" &&
                  reason === "capability-unsupported",
              );
          });
          expect(yield* undeliveredForCodex()).toBe(true);
          expect(yield* fs.readFileString(shared)).toBe(committed);
          expect(JSON.parse(yield* fs.readFileString(local))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup] },
          });

          // Claude Code has no such file Tack writes, its project hooks stay per person, and an
          // adapter that takes no hook in a project has none either. The project is always named.
          const refusal = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
            const run = decodeEnvelope(
              (yield* hostTack(world, ["project", "hooks", "enable", ...args])).stdout,
            );
            return run.diagnostics.map(({ code, message }) => [code, message]);
          });
          expect(yield* refusal(["claude", ...project])).toEqual([
            [
              "project-hooks-unsupported",
              "claude has no hook file a team commits that Tack writes. Its hooks for a project go to each root's .claude/settings.local.json, which stays out of commits.",
            ],
          ]);
          expect(yield* refusal(["cursor", ...project])).toEqual([
            [
              "project-hooks-unsupported",
              "cursor has no hook file a team commits that Tack writes. Tack writes no hook for cursor in a project.",
            ],
          ]);
          expect(yield* refusal(["codex"])).toEqual([
            [
              "invalid-selector",
              "Project hooks are turned on or off for one project: name it with --project.",
            ],
          ]);

          /** What `project hooks`, status and doctor say of the project's setting. */
          const reported = Effect.fnUntraced(function* () {
            const hooks = expectSuccess(yield* hostTack(world, ["project", "hooks"]));
            const status = decodeEnvelope((yield* hostTack(world, ["status", ...project])).stdout);
            const { projects } = Schema.decodeUnknownSync(StatusPayloadSchema)(status.result);
            const doctor = decodeEnvelope((yield* hostTack(world, ["doctor"])).stdout);
            const { checks } = Schema.decodeUnknownSync(DoctorReportSchema)(doctor.result);
            const check = checks.find(({ id }) => id === "project-hooks");
            return {
              hooks: hooks.result,
              projectHookAdapters: projects.map(({ projectHookAdapters }) => projectHookAdapters),
              doctor: [check?.outcome, check?.message, check?.subjects],
              details: flat(yield* humanTack(world, ["status", ...project, "--details"])),
            };
          });
          const setting = {
            projectName: "workspace",
            adapter: "codex",
            adapterEnabled: true,
            files: [shared],
          };
          const before = yield* reported();
          expect(before).toMatchObject({
            hooks: { kind: "project-hooks", settings: [{ ...setting, enabled: false }] },
            projectHookAdapters: [undefined],
            doctor: [
              "ok",
              "Project hooks in files your team may commit: codex off for workspace.",
              undefined,
            ],
          });
          expect(before.details).toContain("Project hooks codex off for workspace");

          const on = expectSuccess(yield* hostTack(world, printed));
          expect(on.applied).toEqual({
            kind: "project-hooks-change",
            ...setting,
            enabled: true,
            changed: true,
          });
          const again = expectSuccess(
            yield* hostTack(world, ["project", "hooks", "enable", "codex", ...project]),
          );
          expect(again.applied).toMatchObject({ enabled: true, changed: false });
          // Every report of the project says that its hooks are on.
          const after = yield* reported();
          expect(after).toMatchObject({
            hooks: { kind: "project-hooks", settings: [{ ...setting, enabled: true }] },
            projectHookAdapters: [["codex"]],
            doctor: [
              "ok",
              "Project hooks in files your team may commit: codex on for workspace.",
              ["workspace"],
            ],
          });
          expect(after.details).toContain("Project hooks codex on for workspace");
          // The project list says where Tack writes the project's hooks.
          const listed = expectSuccess(yield* hostTack(world, ["project"]));
          expect(listed.result).toMatchObject({
            projects: [{ project: { name: "workspace" }, projectHookAdapters: ["codex"] }],
          });
          expect(flat(yield* humanTack(world, ["project"]))).toContain(
            "hooks ! on Tack writes codex hooks into the file your team may commit",
          );
          // The preview says the file may be committed, before anything is written.
          const preview = flat(yield* humanTack(world, ["sync", ...project]));
          expect(preview).toContain(
            `${shared} · codex Your team may commit this file: the hooks Tack writes there reach every teammate who commits it. write review-batches`,
          );
          expect(yield* fs.readFileString(shared)).toBe(committed);
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(shared))).toEqual({
            hooks: { Stop: [teamGroup], UserPromptSubmit: [reviewGroup] },
          });
          expect(JSON.parse(yield* fs.readFileString(local))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup] },
          });
          expect(yield* fs.exists(path.join(world.primaryRoot, ".claude", "settings.json"))).toBe(
            false,
          );
          expect(yield* undeliveredForCodex()).toBe(false);

          // The same ownership rules hold: an edited handler is drift, and --force replaces it.
          const edited = { hooks: [{ type: "command", command: "tack-review", timeout: 60 }] };
          yield* fs.writeFileString(
            shared,
            JSON.stringify({ hooks: { Stop: [teamGroup], UserPromptSubmit: [edited] } }),
          );
          const drift = expectPartial(yield* hostTack(world, ["sync", ...project, "--apply"]));
          expect(drift.diagnostics).toMatchObject([
            { code: "settings-entry-drift", details: { settingsPath: shared } },
          ]);
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--force", "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(shared))).toEqual({
            hooks: { Stop: [teamGroup], UserPromptSubmit: [reviewGroup] },
          });

          // A renamed project keeps its hooks on, and Tack keeps owning what it wrote there.
          expectSuccess(
            yield* hostTack(world, ["project", "rename", "workspace", "app", "--apply"]),
          );
          const renamed = ["--project", "app"];
          expect(expectSuccess(yield* hostTack(world, ["sync", ...renamed])).diagnostics).toEqual(
            [],
          );

          // Turned off, the next sync takes out only Tack's handlers and keeps the team's.
          const off = expectSuccess(
            yield* hostTack(world, ["project", "hooks", "disable", "codex", ...renamed]),
          );
          expect(off.applied).toMatchObject({ enabled: false, changed: true });
          expect(flat(yield* humanTack(world, ["sync", ...renamed]))).toContain(
            `${shared} · codex Your team may commit this file: the hooks Tack writes there reach every teammate who commits it. remove review-batches`,
          );
          expectSuccess(yield* hostTack(world, ["sync", ...renamed, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(shared))).toEqual({
            hooks: { Stop: [teamGroup] },
          });
          expect(JSON.parse(yield* fs.readFileString(local))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup] },
          });
          expect(expectSuccess(yield* hostTack(world, ["sync", ...renamed])).diagnostics).toEqual(
            [],
          );
        }),
      ),
  );

  hookIt.effect(
    "writes no hook for a disabled adapter whose links another harness keeps, and keeps its entries",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world);
          expectSuccess(
            yield* hostTack(world, ["adapter", "enable", "claude", "cursor", "--apply"]),
          );
          const project = ["--project", "workspace"];
          const local = path.join(world.primaryRoot, ".claude", "settings.local.json");
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", ...project]),
          );
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
          // Cursor reads Claude Code's skills folder, so disabling Claude Code keeps its links.
          expectSuccess(yield* hostTack(world, ["adapter", "disable", "claude", "--apply"]));
          const kept = decodeEnvelope((yield* hostTack(world, ["sync", ...project])).stdout);
          expect(JSON.stringify(kept.plan)).toContain('"keptBy":["cursor"]');
          // Claude Code is off: a deselected hook's entries stay, as adapter disable says.
          expectSuccess(
            yield* hostTack(world, ["pick", "exclude", "team:hook:review-batches", ...project]),
          );
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(local))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup] },
          });
        }),
      ),
  );

  hookIt.effect(
    "never lets a project rooted at the home folder take the user's own Codex hook file",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world, {
            "hooks/guard.json": JSON.stringify({
              description: "Checks the work before the agent stops.",
              hooks: { Stop: [{ hooks: [{ type: "command", command: "lab-guard stop" }] }] },
            }),
          });
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "codex", "--apply"]));
          // The operator keeps the home folder in Git, and registers it as a project.
          yield* runGit(world.homeDirectory, ["init", "-q"]);
          expectSuccess(
            yield* hostTack(world, [
              "project",
              "add",
              "home",
              "--repository-cwd",
              world.homeDirectory,
              "--apply",
            ]),
          );
          // The world names its own state folder, as --state-dir and TACK_STATE_DIR do.
          const enable = ["project", "hooks", "enable", "codex", "--project", "home"];
          const refused = decodeEnvelope((yield* hostTack(world, enable)).stdout);
          const userFile = path.join(world.homeDirectory, ".codex", "hooks.json");
          expect(refused.diagnostics).toMatchObject([
            {
              code: "project-hooks-user-file",
              message: expect.stringContaining(`${userFile} is your own codex hook file`),
            },
          ]);
          // An empty HOME is refused as an unset one is, and writes nothing.
          const statePath = path.join(world.stateDirectory, "state.json");
          const stored = yield* fs.readFileString(statePath);
          const homeless = decodeEnvelope(
            (yield* hostTack({ ...world, homeDirectory: "" }, enable)).stdout,
          );
          expect(homeless.diagnostics).toMatchObject([{ code: "home-directory-unavailable" }]);
          expect(yield* fs.readFileString(statePath)).toBe(stored);

          // Even a state with them on, as a Tack without the refusal left, never lets the
          // project own the user's file: syncs leave the user's own hooks alone, run after run.
          const document = JSON.parse(stored);
          document.data.projects = document.data.projects.map(
            (project: { readonly name: string }) =>
              project.name === "home" ? { ...project, projectHookAdapters: ["codex"] } : project,
          );
          yield* fs.writeFileString(statePath, JSON.stringify(document));
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
          );
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:guard", "--project", "home"]),
          );
          for (const run of ["first", "second", "third"]) {
            yield* hostTack(world, ["sync", "--all", "--apply"]);
            expect(JSON.parse(yield* fs.readFileString(userFile)), run).toEqual({
              hooks: { UserPromptSubmit: [reviewGroup] },
            });
          }
        }),
      ),
  );

  hookIt.effect(
    "keeps a project's hooks out of the user's own Codex hook file when the home folder joins the project later",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          // The home folder is a worktree of the project, which holds it only once refreshed.
          yield* runGit(world.primaryRoot, [
            "worktree",
            "add",
            "-q",
            "--detach",
            world.homeDirectory,
          ]);
          const team = yield* addHookSource(world, { "hooks/guard.json": hookText("lab-guard") });
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "codex", "--apply"]));
          const project = ["--project", "workspace"];
          expectSuccess(
            yield* hostTack(world, ["project", "hooks", "enable", "codex", ...project]),
          );
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", ...project]),
          );
          expectSuccess(yield* hostTack(world, ["project", "refresh", ...project, "--apply"]));

          const shared = path.join(world.primaryRoot, ".codex", "hooks.json");
          const userFile = path.join(world.homeDirectory, ".codex", "hooks.json");
          const statePath = path.join(world.stateDirectory, "state.json");
          const skipped =
            "~/.codex/hooks.json · codex · project workspace skip review-batches · codex reads your own hooks from this project's root at your home folder";
          const preview = flat(yield* humanTack(world, ["sync", ...project]));
          expect(preview).toContain(skipped);
          expect(preview).toContain(
            `${shared} · codex Your team may commit this file: the hooks Tack writes there reach every teammate who commits it. write review-batches`,
          );
          expect(flat(yield* humanTack(world, ["sync", "--all"]))).toContain(skipped);

          // An earlier Tack wrote the project's hook there: only a sync that covers the user, whose
          // file it is, takes it out.
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
          const [sharedRecord] = JSON.parse(yield* fs.readFileString(statePath)).data
            .settingsEntries;
          const own = { hooks: { Stop: [theirGroup] } };
          const both = { hooks: { ...own.hooks, UserPromptSubmit: [reviewGroup] } };
          const writtenByEarlierTack = Effect.fnUntraced(function* () {
            const document = JSON.parse(yield* fs.readFileString(statePath));
            document.data.settingsEntries = [
              ...(document.data.settingsEntries ?? []),
              {
                ...sharedRecord,
                settingsPath: userFile,
                target: { ...sharedRecord.target, canonicalPath: world.homeDirectory },
              },
            ];
            yield* fs.writeFileString(statePath, JSON.stringify(document));
            yield* write(userFile, JSON.stringify(both));
          });
          yield* writtenByEarlierTack();
          const takesOut = "tack sync --user --apply";
          const left = "stays review-batches · recorded for this project";
          const upToDate = flat(yield* humanTack(world, ["sync", ...project, "--apply"]));
          expect(upToDate).toContain(left);
          expect(upToDate).toContain(takesOut);
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(both);
          const again = flat(yield* humanTack(world, ["sync", ...project]));
          expect(again).toContain("Nothing was written. No change is planned.");
          expect(again).not.toContain("Everything is up to date");
          // A sync of another source says nothing of it, as the command it names would not help.
          expect(
            flat(yield* humanTack(world, ["sync", ...project, "--source", "source"])),
          ).not.toContain(left);
          // A sync that takes it out itself has nothing to suggest.
          const everywhere = flat(yield* humanTack(world, ["sync", "--all"]));
          expect(everywhere).toContain("remove review-batches");
          expect(everywhere).not.toContain(left);
          expect(everywhere).not.toContain(takesOut);
          // Status shows the same: the project's says what stays and what takes it out, and the one
          // that covers the user reports a change the next sync makes.
          const projectStatus = flat(yield* humanTack(world, ["status", ...project]));
          expect(projectStatus).toContain(skipped);
          expect(projectStatus).toContain(left);
          expect(projectStatus).toContain(takesOut);
          const fullStatus = flat(yield* humanTack(world, ["status", "--all"]));
          expect(fullStatus).toContain("`tack sync --all --apply` writes or removes them");
          expect(fullStatus).not.toContain(left);
          // The project's other root takes the hook, so Codex gets it.
          expect(
            expectSuccess(yield* hostTack(world, ["status", ...project])).result,
          ).toMatchObject({ namespaces: [{ undelivered: [] }] });
          expectSuccess(yield* hostTack(world, ["sync", "--all", "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(own);

          // A HOME spelled through a symbolic link names the same file, so its records are found.
          yield* writtenByEarlierTack();
          const linkedHome = path.join(path.dirname(world.homeDirectory), "linked-home");
          yield* fs.symlink(world.homeDirectory, linkedHome);
          const linked = { ...world, homeDirectory: linkedHome };
          // The project's row names the file as the user's rows do, not by the link's target.
          expect(flat(yield* humanTack(linked, ["sync", ...project]))).toContain(skipped);
          expectSuccess(yield* hostTack(linked, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(both);
          expectSuccess(yield* hostTack(linked, ["sync", "--user", "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(own);
          expect(JSON.parse(yield* fs.readFileString(statePath)).data.settingsEntries).toEqual([
            sharedRecord,
          ]);

          // A file the project's sync only skips is not read: its faults are for the user's sync.
          yield* fs.writeFileString(userFile, "{ not json");
          const codesOf = (scope: ReadonlyArray<string>) =>
            hostTack(world, ["sync", ...scope]).pipe(
              Effect.map((run) => decodeEnvelope(run.stdout).diagnostics.map(({ code }) => code)),
            );
          expect(yield* codesOf(project)).not.toContain("settings-file-unreadable");
          expect(yield* codesOf(["--user"])).toContain("settings-file-unreadable");
          yield* fs.writeFileString(userFile, JSON.stringify(own));

          // From then on, syncs of any scope and in any order change nothing.
          const settled = yield* fs.readFileString(statePath);
          for (const scope of [["--all"], project, ["--user"], ["--all"], project]) {
            expectSuccess(yield* hostTack(world, ["sync", ...scope, "--apply"]));
            expect(JSON.parse(yield* fs.readFileString(userFile)), scope.join(" ")).toEqual(own);
            expect(yield* fs.readFileString(statePath), scope.join(" ")).toBe(settled);
          }
          expect(JSON.parse(yield* fs.readFileString(shared))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup] },
          });
          // The list names only the files Tack writes the project's hooks into.
          expect(
            expectSuccess(yield* hostTack(world, ["project", "hooks", ...project])).result,
          ).toMatchObject({ settings: [{ enabled: true, files: [shared] }] });

          // Once the user picks the hook, the entry stays through every sync.
          yield* writtenByEarlierTack();
          const user = ["team:hook:review-batches", "--user"];
          expectSuccess(yield* hostTack(world, ["pick", "include", ...user]));
          for (const scope of [["--user"], project, ["--all"], project]) {
            expectSuccess(yield* hostTack(world, ["sync", ...scope, "--apply"]));
            expect(JSON.parse(yield* fs.readFileString(userFile)), scope.join(" ")).toEqual(both);
          }
          // It is the user's now, so the project's sync does not offer to take it out.
          expect(flat(yield* humanTack(world, ["sync", ...project]))).not.toContain(takesOut);
          // Edited by the user, it is drift to the user's sync, and still nothing to the project's.
          const edited = {
            hooks: { ...own.hooks, UserPromptSubmit: [{ ...reviewGroup, matcher: "edited" }] },
          };
          yield* write(userFile, JSON.stringify(edited));
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(edited);
          yield* write(userFile, JSON.stringify(both));
          // A pick of a hook Codex no longer runs whole does not keep the entry: the user's sync
          // takes it out, so the project's sync says so.
          const hookFile = path.join(team, "hooks", "review-batches.json");
          const whole = yield* fs.readFileString(hookFile);
          yield* fs.writeFileString(
            hookFile,
            JSON.stringify({
              description: "Reviews each batch.",
              hooks: { UserPromptSubmit: [reviewGroup], Notification: [reviewGroup] },
            }),
          );
          expect(flat(yield* humanTack(world, ["sync", ...project]))).toContain(left);
          expect(flat(yield* humanTack(world, ["sync", "--user"]))).toContain(
            "remove review-batches",
          );
          yield* fs.writeFileString(hookFile, whole);
          expectSuccess(yield* hostTack(world, ["pick", "remove", ...user]));
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(own);

          // Without a home folder to compare with, no root's file is written or cleaned.
          const homeless = { ...world, homeDirectory: "" };
          const undelivered =
            "Project hooks were not delivered to codex, because HOME is not set: those already written stay as they are. Set HOME, then sync again.";
          const unknownHome = flat(yield* humanTack(homeless, ["sync", ...project]));
          expect(unknownHome).toContain(
            `${shared} · codex · project workspace skip review-batches · codex may read your own hooks from this project's root, which Tack cannot tell without your home folder`,
          );
          // The hook is still picked and its entry still runs, but it no longer follows its source.
          expect(unknownHome).toContain(
            `Nothing was written. No change is planned. ${undelivered}`,
          );
          expect(unknownHome).not.toContain("Everything is up to date");
          expect(flat(yield* humanTack(homeless, ["sync", ...project, "--apply"]))).toContain(
            `Nothing was applied: no change was planned. ${undelivered}`,
          );
          expect(flat(yield* humanTack(world, ["sync", ...project]))).not.toContain(undelivered);
          expectSuccess(
            yield* hostTack(world, ["pick", "exclude", "team:hook:review-batches", ...project]),
          );
          // The cost of not knowing: a hook no longer picked stays, and the preview says what to do.
          expect(flat(yield* humanTack(homeless, ["sync", ...project]))).toContain(
            "stays review-batches · no longer selected, but codex may read your own hooks from this project's root, which Tack cannot tell without your home folder: set HOME, then sync again",
          );
          expectSuccess(yield* hostTack(homeless, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(shared))).toEqual({
            hooks: { UserPromptSubmit: [reviewGroup] },
          });
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(shared))).toEqual({});

          // With the project's hooks off, the user's file is still the user's sync's alone.
          yield* writtenByEarlierTack();
          expectSuccess(
            yield* hostTack(world, ["project", "hooks", "disable", "codex", ...project]),
          );
          expectSuccess(yield* hostTack(world, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(both);
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(own);

          // Nor does an unknown home folder then keep a project from taking out what it recorded.
          yield* writtenByEarlierTack();
          expectSuccess(yield* hostTack(homeless, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(own);
          // A file that holds the user's entries too is left as it is.
          expectSuccess(yield* hostTack(world, ["pick", "include", "team:hook:guard", "--user"]));
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          yield* writtenByEarlierTack();
          expectSuccess(yield* hostTack(homeless, ["sync", ...project, "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(userFile))).toEqual(both);

          // Removing the project leaves that entry to the user's sync, as its preview says.
          const remove = ["project", "remove", "workspace"];
          expect(flat(yield* humanTack(world, remove))).toContain(
            "Hook entries stay in ~/.codex/hooks.json and keep running: review-batches. They stay until `tack sync --user --apply` or `tack sync --all --apply` takes them out",
          );
          expectSuccess(yield* hostTack(world, [...remove, "--apply"]));
          // A sync of the user plans that entry, so status never says that no sync does.
          const removed = flat(yield* humanTack(world, ["status", "--all"]));
          expect(removed).toContain("The hook entries of review-batches in");
          expect(removed).not.toContain("No sync plans them");
          const doctor = Schema.decodeUnknownSync(DoctorReportSchema)(
            decodeEnvelope((yield* hostTack(world, ["doctor"])).stdout).result,
          ).checks.find(({ id }) => id === "settings-entries");
          expect(doctor?.message).toContain("with hook entries a sync would change");
          expect(doctor?.message).not.toContain("no sync plans");
          // Once Codex is off, no sync plans it any more.
          expectSuccess(yield* hostTack(world, ["adapter", "disable", "codex", "--apply"]));
          expect(flat(yield* humanTack(world, ["status", "--all"]))).toContain(
            "No sync plans them: no registered project holds its root.",
          );
          yield* hostTack(world, ["adapter", "enable", "codex", "--apply"]);
          yield* hostTack(world, ["sync", "--user", "--apply"]);
          expect(JSON.parse(yield* fs.readFileString(userFile)).hooks).not.toHaveProperty(
            "UserPromptSubmit",
            [reviewGroup],
          );
        }),
      ),
  );

  hookIt.effect("writes for Codex only a hook whose every event and handler Codex runs", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        // Notification is Claude Code's alone, and Codex skips a prompt handler: Codex gets none of
        // either hook, Claude Code all of both.
        const judgeGroup = { hooks: [{ type: "prompt", prompt: "Is the task done?" }] };
        yield* addHookSource(world, {
          "hooks/notify.json": JSON.stringify({
            description: "Says when the agent waits.",
            hooks: { Notification: [theirGroup], Stop: [theirGroup] },
          }),
          "hooks/judge.json": JSON.stringify({
            description: "Asks a model whether the task is done.",
            hooks: { Stop: [judgeGroup] },
          }),
        });
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "codex", "--apply"]));
        expectSuccess(
          yield* hostTack(world, [
            "pick",
            "include",
            "team:hook:notify",
            "team:hook:judge",
            "--user",
          ]),
        );
        const codex = path.join(world.homeDirectory, ".codex", "hooks.json");
        const preview = flat(yield* humanTack(world, ["sync", "--user"]));
        expect(preview).toContain(
          "~/.codex/hooks.json · codex skip judge · codex runs no prompt handler " +
            "skip notify · codex runs no Notification hook",
        );
        expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        expect(yield* fs.exists(codex)).toBe(false);
        expect(
          JSON.parse(
            yield* fs.readFileString(path.join(world.homeDirectory, ".claude", "settings.json")),
          ),
        ).toEqual({
          hooks: { Stop: [judgeGroup, theirGroup], Notification: [theirGroup] },
        });
        // Status says so after the sync too: both are undelivered to Codex, each with its reason.
        expect(expectSuccess(yield* hostTack(world, ["status", "--user"])).result).toMatchObject({
          namespaces: [
            {
              undelivered: ["judge", "notify"].map((name) => ({
                adapter: "codex",
                address: { kind: "hook", name },
                reason: "hook-skipped",
              })),
            },
          ],
        });
        expect(flat(yield* humanTack(world, ["status", "--user"]))).toContain(
          "Hook entries ~/.codex/hooks.json · codex skip judge · codex runs no prompt handler " +
            "skip notify · codex runs no Notification hook",
        );
        expect(flat(yield* humanTack(world, ["status", "--user", "--details"]))).toContain(
          "not delivered hook judge → codex (skipped, as Hook entries says)",
        );
      }),
    ),
  );

  hookIt.effect("keeps its hook through a rewrite of the settings by Claude Code or a person", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* addHookSource(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        const settings = path.join(world.primaryRoot, ".claude", "settings.local.json");
        const namespace = ["--project", "workspace"];
        expectSuccess(
          yield* hostTack(world, ["pick", "include", "team:hook:review-batches", ...namespace]),
        );
        expectSuccess(yield* hostTack(world, ["sync", ...namespace, "--apply"]));
        // Claude Code saves a permission rule and re-serializes the whole file, keys reordered; the
        // operator then merges Tack's handler into a group of their own.
        yield* fs.writeFileString(
          settings,
          `${JSON.stringify(
            {
              permissions: { allow: ["Bash(npm test)"] },
              hooks: {
                UserPromptSubmit: [
                  {
                    hooks: [
                      { command: "say hi", type: "command" },
                      { command: "tack-review", type: "command" },
                    ],
                  },
                ],
              },
            },
            null,
            2,
          )}\n`,
        );
        const after = expectSuccess(yield* hostTack(world, ["sync", ...namespace]));
        expect(after.diagnostics).toEqual([]);
        expect(flat(yield* humanTack(world, ["sync", ...namespace]))).not.toContain("Hook entries");
        // Excluding the hook takes out its handler only, and keeps the operator's in their group.
        expectSuccess(
          yield* hostTack(world, ["pick", "exclude", "team:hook:review-batches", ...namespace]),
        );
        expectSuccess(yield* hostTack(world, ["sync", ...namespace, "--apply"]));
        expect(JSON.parse(yield* fs.readFileString(settings))).toEqual({
          permissions: { allow: ["Bash(npm test)"] },
          hooks: { UserPromptSubmit: [{ hooks: [{ command: "say hi", type: "command" }] }] },
        });
      }),
    ),
  );

  hookIt.effect(
    "keeps its hook when its group gets an empty matcher, and removes it once deselected",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world);
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
          const settings = path.join(world.homeDirectory, ".claude", "settings.json");
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
          );
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          // An editor writes `"matcher": ""`, which Claude Code reads as no matcher.
          yield* fs.writeFileString(
            settings,
            JSON.stringify({
              hooks: { UserPromptSubmit: [{ matcher: "", ...reviewGroup }, theirGroup] },
            }),
          );
          const clean = expectSuccess(yield* hostTack(world, ["sync", "--user"]));
          expect(clean.diagnostics).toEqual([]);
          expectSuccess(
            yield* hostTack(world, ["pick", "exclude", "team:hook:review-batches", "--user"]),
          );
          expect(flat(yield* humanTack(world, ["sync", "--user"]))).toContain(
            "remove review-batches",
          );
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(JSON.parse(yield* fs.readFileString(settings))).toEqual({
            hooks: { UserPromptSubmit: [theirGroup] },
          });
        }),
      ),
  );

  hookIt.effect(
    "forgets a deselected hook whose handler someone edited, and warns that the edit keeps running",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world);
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
          const settings = path.join(world.homeDirectory, ".claude", "settings.json");
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
          );
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          const edited = { hooks: [{ type: "command", command: "tack-review", timeout: 60 }] };
          const document = { hooks: { UserPromptSubmit: [edited] } };
          yield* fs.writeFileString(settings, JSON.stringify(document));
          expectSuccess(
            yield* hostTack(world, ["pick", "exclude", "team:hook:review-batches", "--user"]),
          );
          const left = expectPartial(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(left.diagnostics).toMatchObject([
            {
              code: "settings-entry-left",
              details: { hook: "review-batches", handlers: "`tack-review` under UserPromptSubmit" },
            },
          ]);
          expect(JSON.parse(yield* fs.readFileString(settings))).toEqual(document);
          // The record is gone, so the next sync has nothing to say.
          expect(expectSuccess(yield* hostTack(world, ["sync", "--user"])).diagnostics).toEqual([]);
        }),
      ),
  );

  hookIt.effect(
    "status and doctor report a pending, foreign, drifted or unreadable settings file as sync does",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(world);
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
          const settings = path.join(world.homeDirectory, ".claude", "settings.json");
          /** The settings-entries check of a doctor run, which reads the same plan. */
          const doctorCheck = Effect.fnUntraced(function* () {
            const run = yield* hostTack(world, ["doctor"]);
            const envelope = decodeEnvelope(run.stdout);
            const report = Schema.decodeUnknownSync(DoctorReportSchema)(envelope.result);
            return report.checks.find((check) => check.id === "settings-entries");
          });
          /** The warnings status gives for the user target, and those a sync preview gives. */
          const warnings = Effect.fnUntraced(function* (code: string) {
            const status = expectPartial(yield* hostTack(world, ["status", "--user"]));
            expect(status.diagnostics.map((diagnostic) => diagnostic.code)).toContain(code);
            const sync = decodeEnvelope((yield* hostTack(world, ["sync", "--user"])).stdout);
            const doctor = yield* doctorCheck();
            expect(doctor?.outcome).toBe("failed");
            expect(doctor?.next).toEqual([
              "tack",
              "--state-dir",
              world.stateDirectory,
              "sync",
              "--all",
            ]);
            expect(doctor?.message).toContain(
              code === "settings-entry-pending" ? "settings file" : code,
            );
            return {
              status: status.diagnostics.find((diagnostic) => diagnostic.code === code),
              sync: sync.diagnostics.find((diagnostic) => diagnostic.code === code),
            };
          });

          // A picked hook not yet written is pending work, as a link not yet created is.
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
          );
          const pending = yield* warnings("settings-entry-pending");
          expect(pending.status?.message).toBe(
            `The hook entries of review-batches in ${settings} are not as selected yet. \`tack sync --user --apply\` writes or removes them.`,
          );

          // Someone wrote the hook's group by hand first: it is foreign, worded as sync words it.
          yield* write(settings, JSON.stringify({ hooks: { UserPromptSubmit: [reviewGroup] } }));
          const foreign = yield* warnings("settings-entry-foreign");
          expect(foreign.status).toEqual(foreign.sync);
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--force", "--apply"]));
          expect(expectSuccess(yield* hostTack(world, ["status", "--user"])).diagnostics).toEqual(
            [],
          );
          expect(yield* doctorCheck()).toMatchObject({ outcome: "ok" });

          // A hand edit is drift.
          yield* fs.writeFileString(
            settings,
            JSON.stringify({
              hooks: {
                UserPromptSubmit: [{ hooks: [{ type: "command", command: "tack-review --all" }] }],
              },
            }),
          );
          const drift = yield* warnings("settings-entry-drift");
          expect(drift.status).toEqual(drift.sync);

          // A file that is no JSON is unreadable.
          yield* fs.writeFileString(settings, "{ broken");
          const unreadable = yield* warnings("settings-file-unreadable");
          expect(unreadable.status).toEqual(unreadable.sync);
        }),
      ),
  );

  hookIt.effect("adapter disable says which hook entries stay running in its files", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        yield* addHookSource(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "codex", "--apply"]));
        expectSuccess(
          yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
        );
        expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        const kept =
          "Hook entries stay in ~/.codex/hooks.json and keep running: review-batches. They stay until codex is enabled again and synced, until `tack state clean --all --apply` takes them out with every managed link, or until you remove them by hand.";
        expect(flat(yield* humanTack(world, ["adapter", "disable", "codex"]))).toContain(kept);
        expect(flat(yield* humanTack(world, ["adapter", "disable", "codex", "--apply"]))).toContain(
          kept,
        );
      }),
    ),
  );

  hookIt.effect("project remove says which hook entries stay running in its roots", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        yield* addHookSource(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        const namespace = ["--project", "workspace"];
        expectSuccess(
          yield* hostTack(world, ["pick", "include", "team:hook:review-batches", ...namespace]),
        );
        expectSuccess(yield* hostTack(world, ["sync", ...namespace, "--apply"]));
        const removal = expectSuccess(yield* hostTack(world, ["project", "remove", "workspace"]));
        const settings = path.join(world.primaryRoot, ".claude", "settings.local.json");
        expect(removal.plan).toMatchObject({
          hookEntriesKept: [
            { settingsPath: settings, adapter: "claude", hooks: ["review-batches"] },
          ],
        });
        expect(flat(yield* humanTack(world, ["project", "remove", "workspace"]))).toContain(
          "and keep running: review-batches. They stay until project workspace is registered again, until `tack state clean --all --apply` takes them out with every managed link, or until you remove them by hand.",
        );
      }),
    ),
  );

  hookIt.effect("source remove says which hook entries stay until a sync removes them", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* addHookSource(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        expectSuccess(
          yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
        );
        expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
        const removed = flat(yield* humanTack(world, ["source", "remove", "team", "--apply"]));
        expect(removed).toContain(
          "Hook entries stay in ~/.claude/settings.json and keep running: review-batches. The next `tack sync --all --apply` removes those that no other picked hook needs.",
        );
        expect(removed).toContain("Next tack sync --all --apply");
        expectSuccess(yield* hostTack(world, ["sync", "--all", "--apply"]));
        expect(
          JSON.parse(
            yield* fs.readFileString(path.join(world.homeDirectory, ".claude", "settings.json")),
          ),
        ).toEqual({});
      }),
    ),
  );

  hookIt.effect("a profile's preview names the hooks it would write, and writes nothing", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* addHookSource(world, {
          "tack.yaml": declare(
            "team",
            "hooks: [{path: hooks}]",
            "profiles: [{name: ci, path: ci.yaml}]",
          ),
          "ci.yaml": "version: 1\nname: ci\nmembers: [team:hook:review-batches]\n",
        });
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        const settings = path.join(world.primaryRoot, ".claude", "settings.local.json");
        const target = ["--project", "workspace", "--target-root", world.primaryRoot, "--force"];
        const writes = `Hook entries ${settings} · claude write review-batches`;
        // A hook is opt-in, so a profile is how a configuration carries it. A fixed application
        // previews the hook it would write, and so does the sync that follows enabling the layer.
        expect(flat(yield* humanTack(world, ["profile", "apply", "team:ci", ...target]))).toContain(
          writes,
        );
        const enabled = expectSuccess(
          yield* hostTack(world, ["profile", "enable", "team:ci", "--project", "workspace"]),
        );
        expect(enabled.next).toEqual(["tack sync --project workspace"]);
        expect(flat(yield* humanTack(world, ["sync", "--project", "workspace"]))).toContain(writes);
        expect(yield* fs.exists(settings)).toBe(false);
        expectSuccess(yield* hostTack(world, ["sync", "--project", "workspace", "--apply"]));
        expect(JSON.parse(yield* fs.readFileString(settings))).toEqual({
          hooks: { UserPromptSubmit: [reviewGroup] },
        });
      }),
    ),
  );

  hookIt.effect("a profile applies a hook member and warns as a sync does", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* addHookSource(world, {
          "tack.yaml": declare(
            "team",
            "hooks: [{path: hooks}]",
            "profiles: [{name: ci, path: ci.yaml}]",
          ),
          "ci.yaml": "version: 1\nname: ci\nmembers: [team:hook:review-batches]\n",
        });
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        // Someone already wrote the hook's group by hand: the profile leaves it theirs.
        const settings = yield* write(
          path.join(world.primaryRoot, ".claude", "settings.local.json"),
          JSON.stringify({ hooks: { UserPromptSubmit: [reviewGroup] } }),
        );
        const before = yield* fs.readFileString(settings);
        const applied = expectPartial(
          yield* hostTack(world, [
            "profile",
            "apply",
            "team:ci",
            "--project",
            "workspace",
            "--target-root",
            world.primaryRoot,
            // The world's project has picks of its own; this --force replaces them, and leaves the
            // settings file's groups as a sync without --force would.
            "--force",
            "--apply",
          ]),
        );
        expect(applied.diagnostics).toMatchObject([
          { code: "settings-entry-foreign", severity: "warning" },
        ]);
        expect(yield* fs.readFileString(settings)).toBe(before);
      }),
    ),
  );

  hookIt.effect("writes nothing into a settings file its owner made read-only", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* addHookSource(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        const settings = yield* write(
          path.join(world.homeDirectory, ".claude", "settings.json"),
          '{ "model": "opus" }\n',
        );
        yield* fs.chmod(settings, 0o444);
        expectSuccess(
          yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
        );
        const sync = expectPartial(yield* hostTack(world, ["sync", "--user", "--apply"]));
        expect(sync.diagnostics).toMatchObject([
          {
            code: "settings-file-unwritable",
            message: `Tack wrote nothing to ${settings}: it cannot be written.`,
          },
        ]);
        expect(yield* fs.readFileString(settings)).toBe('{ "model": "opus" }\n');
        expect((yield* fs.stat(settings)).mode & 0o777).toBe(0o444);
        expect(
          yield* fs.readFileString(path.join(world.stateDirectory, "state.json")),
        ).not.toContain('"entries"');
      }),
    ),
  );

  hookIt.effect("writes nothing into a settings file Claude Code could not read either", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* addHookSource(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        const settings = yield* write(
          path.join(world.homeDirectory, ".claude", "settings.json"),
          '{\n  // my model\n  "model": "opus"\n}\n',
        );
        expectSuccess(
          yield* hostTack(world, ["pick", "include", "team:hook:review-batches", "--user"]),
        );
        const sync = expectPartial(yield* hostTack(world, ["sync", "--user", "--apply"]));
        expect(sync.diagnostics).toMatchObject([
          {
            code: "settings-file-unreadable",
            message: `Tack writes no hook into ${settings}: it is not valid JSON. Fix the file, then sync again.`,
          },
        ]);
        expect(yield* fs.readFileString(settings)).toBe('{\n  // my model\n  "model": "opus"\n}\n');

        // A settings path Tack cannot read at all is reported the same way, and left alone.
        yield* fs.remove(settings);
        yield* fs.makeDirectory(settings);
        const unreadable = expectPartial(yield* hostTack(world, ["sync", "--user", "--apply"]));
        expect(unreadable.diagnostics).toMatchObject([
          {
            code: "settings-file-unreadable",
            message: expect.stringContaining("it cannot be read"),
          },
        ]);
        expect((yield* fs.stat(settings)).type).toBe("Directory");
      }),
    ),
  );
});
