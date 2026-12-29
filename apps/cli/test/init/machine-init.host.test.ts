import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { outsideRepositoryGit } from "#test/support/fake-git.ts";
import { runHost } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import type { TerminalContextShape } from "../../src/cli/human/terminal-context.ts";
import {
  InitApplicationSchema,
  InitPlanSchema,
} from "../../src/domain/setup/machine-init-schema.ts";
import type { PublicEnvelope } from "../../src/cli/envelope/public-outcome.ts";
import { Source } from "../../src/features/sources/source.ts";
import { builtInSources } from "../../src/release.ts";

const pipe: TerminalContextShape = {
  columns: 120,
  environment: { TERM: "dumb" },
  stdinIsTerminal: false,
  stdoutIsTerminal: false,
};

const builtIns = [
  "author-tack-profiles",
  "manage-tack-sources",
  "prepare-tack-checkout",
  "use-tack",
];

/**
 * What `init` links for each adapter: the built-in skills and the guidance skill of the built-in
 * source, `tack-guidance-tk`. The user links only built-in skills, so no `tack-user-resources`.
 */
const linkedPerAdapter = builtIns.length + 1;

const planOf = (envelope: PublicEnvelope) =>
  Schema.decodeUnknownSync(InitPlanSchema)(envelope.plan);
const appliedOf = (envelope: PublicEnvelope) =>
  Schema.decodeUnknownSync(InitApplicationSchema)(envelope.applied);

/**
 * A temporary machine whose home holds the given folders and no Tack state yet. `json` and `text`
 * run `tack` against it from its home, with an explicit state directory.
 */
const machine = Effect.fnUntraced(function* (folders: ReadonlyArray<string>) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.realPath(
    yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-init-" }),
  );
  const home = path.join(root, "home");
  const state = path.join(root, "state");
  const at = (...parts: ReadonlyArray<string>) => path.join(home, ...parts);
  yield* fileSystem.makeDirectory(home, { recursive: true });
  yield* Effect.forEach(folders, (folder) =>
    fileSystem.makeDirectory(at(folder), { recursive: true }),
  );
  const source = yield* Source;
  // The release's own built-in skills, which init links, as the installed CLI does.
  const run = (arguments_: ReadonlyArray<string>, terminal?: TerminalContextShape) =>
    runHost({
      args: ["--state-dir", state, ...arguments_],
      git: outsideRepositoryGit,
      env: { HOME: home },
      ...(terminal === undefined ? {} : { terminal }),
    }).pipe(
      Effect.provideService(Source, {
        ...source,
        builtInSources: Effect.sync(() => builtInSources().slice(0, 1)),
      }),
    );
  return {
    at,
    root,
    fileSystem,
    state,
    json: (arguments_: ReadonlyArray<string>) =>
      run(["--json", ...arguments_]).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout))),
    text: (arguments_: ReadonlyArray<string>) =>
      run(arguments_, pipe).pipe(Effect.map(({ stdout }) => stdout)),
  };
});

it.layer(LiveTestLayer)("tack init", (initIt) => {
  initIt.effect(
    "links the user's resources skill only while the user links a resource that is not built in",
    () =>
      Effect.gen(function* () {
        const { at, root, fileSystem, state, json } = yield* machine([".claude"]);
        const succeeds = (arguments_: ReadonlyArray<string>) =>
          json(arguments_).pipe(
            Effect.map((envelope) => expect(envelope.classification).toBe("success")),
          );
        const link = at(".claude/skills/tack-user-resources");
        const folder = `${state}/generated/user/tack-user-resources`;
        // The built-in skills alone are on every machine: they call for no list.
        yield* succeeds(["init"]);
        expect(yield* fileSystem.exists(link)).toBe(false);
        expect(yield* fileSystem.exists(folder)).toBe(false);
        // A personal skill linked for the user brings the list, which names the built-ins too.
        const personal = yield* seedSource(`${root}/personal`, {
          "tack.yaml": declare("personal", "skills: [{path: skills}]"),
          "skills/standup/SKILL.md": skillText("standup", { description: "Write the standup." }),
        });
        yield* succeeds(["source", "add", personal, "--apply"]);
        yield* succeeds(["pick", "include", "personal:skill:standup", "--user"]);
        yield* succeeds(["sync", "--user", "--apply"]);
        const listed = yield* fileSystem.readFileString(`${link}/SKILL.md`);
        expect(listed).toContain("## personal");
        expect(listed).toContain("- `standup` (skill): Write the standup.");
        expect(listed).toContain("## tack");
        expect(listed).toContain("- `use-tack` (skill)");
        // Without it, the next sync removes the link and the folder.
        yield* succeeds(["pick", "remove", "personal:skill:standup", "--user"]);
        yield* succeeds(["sync", "--user", "--apply"]);
        expect(yield* fileSystem.exists(link)).toBe(false);
        expect(yield* fileSystem.exists(folder)).toBe(false);
      }),
  );

  initIt.effect("sets up a new machine at once and says what it wrote", () =>
    Effect.gen(function* () {
      const { at, fileSystem, state, text } = yield* machine([".claude/skills/my-own", ".agents"]);
      const output = yield* text(["init"]);
      expect(output.replaceAll(/\s+/g, " ")).toContain(
        `Created ${state}. Enabled claude, codex. Linked ${linkedPerAdapter * 2} skills at user scope.`,
      );
      expect(output).toContain("applied  create  .claude/skills/use-tack");
      expect(output).toContain("Hand-made, left untouched\n");
      // The path of the entry never breaks, so how the rest of its row wraps depends on its length.
      expect(output.replaceAll(/\s+/g, " ")).toContain("folder · claude skill Next");
      expect(output.endsWith("Next\n  tack guide onboarding\n  tack source add PATH\n")).toBe(true);
      expect(yield* fileSystem.exists(`${state}/.env`)).toBe(true);
      for (const name of builtIns) {
        expect(yield* fileSystem.readLink(at(".claude/skills", name))).toContain(name);
        expect(yield* fileSystem.readLink(at(".agents/skills", name))).toContain(name);
      }
      // A hand-made entry is left as it was.
      expect(yield* fileSystem.readDirectory(at(".claude/skills/my-own"))).toEqual([]);
    }),
  );

  initIt.effect("reports the plan and its application, then has nothing left to write", () =>
    Effect.gen(function* () {
      const { at, fileSystem, json, state, text } = yield* machine([
        ".claude/skills/my-own",
        ".agents",
      ]);
      const envelope = yield* json(["init"]);
      expect(envelope).toMatchObject({
        command: "init",
        status: "success",
        next: ["tack guide onboarding", "tack source add PATH"],
      });
      expect(planOf(envelope)).toMatchObject({
        stateDirectory: state,
        state: "create",
        adapters: {
          enabled: [],
          toEnable: ["claude", "codex"],
          // Codex is found by its skill folder when it has no `.codex` of its own.
          detection: [
            { adapter: "claude", home: at(".claude"), found: true },
            { adapter: "cline", home: at(".cline"), found: false },
            { adapter: "codex", home: at(".agents"), found: true },
            { adapter: "copilot", home: at(".copilot"), found: false },
            { adapter: "cursor", home: at(".cursor"), found: false },
            { adapter: "gemini", home: at(".gemini"), found: false },
            { adapter: "opencode", home: at(".config/opencode"), found: false },
            { adapter: "pi", home: at(".pi"), found: false },
          ],
          source: "detected",
        },
        handMade: [
          {
            adapter: "claude",
            kind: "skill",
            path: at(".claude/skills/my-own"),
            entry: "directory",
          },
        ],
      });
      expect(appliedOf(envelope)).toMatchObject({
        state: "created",
        adaptersEnabled: ["claude", "codex"],
        user: { kind: "sync-application" },
      });
      const plan = planOf(envelope);
      // The user part is the plan `sync --user` makes once the adapters are enabled.
      expect(
        plan.user.resources?.units.map(({ adapter, summary }) => [adapter, summary.create]),
      ).toEqual([
        ["claude", linkedPerAdapter],
        ["codex", linkedPerAdapter],
      ]);
      // The guide is a command in `next`, not a path an agent must find outside its project.
      expect(envelope.plan).not.toHaveProperty("guide");

      // A rerun is safe: it writes nothing and leaves the hand-made entry alone.
      const rerun = yield* json(["init"]);
      expect(rerun).toMatchObject({ status: "success", next: ["tack doctor"] });
      expect(planOf(rerun)).toMatchObject({
        state: "exists",
        adapters: { enabled: ["claude", "codex"], toEnable: [] },
        handMade: [{ path: at(".claude/skills/my-own") }],
      });
      expect(appliedOf(rerun)).toMatchObject({ state: "existed", adaptersEnabled: [] });
      expect(yield* text(["init"])).toContain(
        "Nothing was written: Tack was already set up on this machine.",
      );
      expect(yield* fileSystem.readDirectory(at(".claude/skills/my-own"))).toEqual([]);
    }),
  );

  initIt.effect("has no --apply flag", () =>
    Effect.gen(function* () {
      const { fileSystem, json, state } = yield* machine([".claude"]);
      expect(yield* json(["init", "--apply"])).toMatchObject({
        classification: "invalid-invocation",
      });
      expect(yield* fileSystem.exists(state)).toBe(false);
    }),
  );

  initIt.effect("names each agent a first setup enables, with the links it made for it", () =>
    Effect.gen(function* () {
      const { at, text } = yield* machine([".claude", ".agents", ".config/opencode"]);
      const output = (yield* text(["init"])).replaceAll(/\s+/g, " ");
      const now = `· enabled now, ${linkedPerAdapter} links`;
      expect(output).toContain(
        `enabled claude ${at(".claude")} ${now} codex ${at(".agents")} ${now} opencode ${at(".config/opencode")} ${now} not found cline ${at(".cline")},`,
      );
      expect(output).not.toContain("not enabled");
    }),
  );

  initIt.effect("follows only --adapter: it runs no detection and never disables one", () =>
    Effect.gen(function* () {
      const { at, json, text } = yield* machine([".claude"]);
      const named = yield* json(["init", "--adapter", "cursor"]);
      expect(named).toMatchObject({ status: "success", diagnostics: [] });
      expect(planOf(named).adapters).toEqual({
        enabled: [],
        toEnable: ["cursor"],
        notEnabled: [],
        detection: [],
        source: "requested",
      });
      expect(appliedOf(named)).toMatchObject({ adaptersEnabled: ["cursor"] });
      const output = yield* text(["init", "--adapter", "codex"]);
      expect(output.replaceAll(/\s+/g, " ")).toContain(
        `enabled codex · enabled now, ${linkedPerAdapter} links cursor codex → user`,
      );
      expect(output).not.toContain("found");
      expect(output).not.toContain(at(".claude"));
      // The harness found beside the requested ones stays off: the machine is set up.
      expect(planOf(yield* json(["init"])).adapters).toMatchObject({
        enabled: ["codex", "cursor"],
        toEnable: [],
        notEnabled: ["claude"],
      });
    }),
  );

  initIt.effect("reports an agent found on a set-up machine and leaves it off", () =>
    Effect.gen(function* () {
      const { at, fileSystem, json, text } = yield* machine([".claude"]);
      yield* json(["init"]);
      yield* fileSystem.makeDirectory(at(".cursor"), { recursive: true });
      yield* fileSystem.makeDirectory(at(".pi"), { recursive: true });
      const rerun = yield* json(["init"]);
      expect(rerun).toMatchObject({
        status: "success",
        classification: "success",
        diagnostics: [
          {
            code: "harness-found-not-enabled",
            severity: "info",
            details: {
              adapters: ["cursor", "pi"],
              next: ["tack", "adapter", "enable", "cursor", "pi"],
            },
          },
        ],
        next: ["tack adapter enable cursor pi", "tack doctor"],
      });
      expect(rerun.diagnostics[0]?.message).toContain("tack adapter enable cursor pi");
      expect(planOf(rerun).adapters).toMatchObject({
        enabled: ["claude"],
        toEnable: [],
        notEnabled: ["cursor", "pi"],
        source: "detected",
      });
      expect(appliedOf(rerun)).toMatchObject({ adaptersEnabled: [] });
      expect(yield* fileSystem.exists(at(".cursor/skills"))).toBe(false);
      const output = (yield* text(["init"])).replaceAll(/\s+/g, " ");
      expect(output).toContain("Nothing was written: Tack was already set up on this machine.");
      expect(output).toContain(
        `enabled claude ${at(".claude")} not enabled cursor ${at(".cursor")}, pi ${at(".pi")} not found cline ${at(".cline")},`,
      );
    }),
  );

  initIt.effect("leaves off an agent that adapter disable turned off", () =>
    Effect.gen(function* () {
      const { at, fileSystem, json } = yield* machine([".claude", ".cursor"]);
      expect(appliedOf(yield* json(["init"]))).toMatchObject({
        adaptersEnabled: ["claude", "cursor"],
      });
      expect(yield* json(["adapter", "disable", "cursor", "--apply"])).toMatchObject({
        status: "success",
      });
      const rerun = yield* json(["init"]);
      expect(planOf(rerun).adapters).toMatchObject({
        enabled: ["claude"],
        toEnable: [],
        notEnabled: ["cursor"],
      });
      expect(appliedOf(rerun)).toMatchObject({ adaptersEnabled: [] });
      expect(yield* fileSystem.exists(at(".cursor/skills/use-tack"))).toBe(false);
    }),
  );

  initIt.effect.each([
    {
      name: "OpenCode by its config folder and Pi by its home folder",
      homes: [".config/opencode", ".pi"],
      adapters: ["opencode", "pi"],
      skills: [".config/opencode/skills", ".pi/agent/skills"],
    },
    {
      name: "Cline, Copilot CLI and Gemini CLI by their home folders",
      homes: [".cline", ".copilot", ".gemini"],
      adapters: ["cline", "copilot", "gemini"],
      skills: [".cline/skills", ".copilot/skills", ".gemini/skills"],
    },
    {
      name: "the Cline extension by the Documents folder it keeps workflows and rules in",
      homes: ["Documents/Cline"],
      adapters: ["cline"],
      skills: [".cline/skills"],
    },
  ])("finds $name and links the built-in skills there", (agent) =>
    Effect.gen(function* () {
      const { at, fileSystem, json } = yield* machine(agent.homes);
      const envelope = yield* json(["init"]);
      expect(planOf(envelope).adapters).toMatchObject({
        toEnable: agent.adapters,
        source: "detected",
      });
      expect(appliedOf(envelope)).toMatchObject({ adaptersEnabled: agent.adapters });
      for (const skills of agent.skills)
        expect(yield* fileSystem.readLink(at(`${skills}/use-tack`))).toContain("use-tack");
    }),
  );

  initIt.effect("sets up only the state when it finds no agent", () =>
    Effect.gen(function* () {
      const { fileSystem, json, state } = yield* machine([]);
      const envelope = yield* json(["init"]);
      expect(envelope).toMatchObject({
        status: "partial",
        next: ["tack guide onboarding", "tack init --adapter claude"],
        diagnostics: [{ code: "harness-home-not-found", severity: "warning" }],
      });
      expect(envelope.diagnostics[0]?.message).toContain(
        "it looks for .claude, .cline, Documents/Cline, .codex, .agents, .copilot, .cursor, .gemini, .config/opencode, .pi",
      );
      expect(envelope.diagnostics[0]?.message).toContain(
        "Name yours with --adapter claude, cline, codex, copilot, cursor, gemini, opencode or pi.",
      );
      expect(appliedOf(envelope)).toMatchObject({ state: "created", adaptersEnabled: [] });
      expect(yield* fileSystem.exists(`${state}/state.json`)).toBe(true);
    }),
  );

  initIt.effect("links everything else around a hand-made entry at a built-in's path", () =>
    Effect.gen(function* () {
      const { at, fileSystem, json, text } = yield* machine([".claude/skills/use-tack"]);
      yield* fileSystem.writeFileString(at(".claude/skills/use-tack/SKILL.md"), "mine\n");
      expect(yield* json(["init"])).toMatchObject({
        status: "partial",
        diagnostics: [{ code: "foreign-destination" }],
        next: ["tack guide onboarding", "tack status --user", "tack source add PATH"],
      });
      expect(
        yield* fileSystem.readLink(at(".claude/skills/use-tack/../manage-tack-sources")),
      ).toContain("manage-tack-sources");
      expect(yield* fileSystem.readFileString(at(".claude/skills/use-tack/SKILL.md"))).toBe(
        "mine\n",
      );
      // Set up, but the one conflict still needs the operator.
      expect(yield* json(["init"])).toMatchObject({
        status: "partial",
        next: ["tack status --user", "tack doctor"],
      });
      expect(yield* text(["init"])).toContain(
        "Nothing was written: Tack was already set up on this machine. 1 item needs attention.",
      );
    }),
  );

  initIt.effect("writes nothing when this release cannot read the state", () =>
    Effect.gen(function* () {
      const { fileSystem, json, state } = yield* machine([".claude"]);
      yield* fileSystem.makeDirectory(state, { recursive: true });
      yield* fileSystem.writeFileString(`${state}/state.json`, '{"format":99,"data":{}}\n');
      expect(yield* json(["init"])).toMatchObject({
        status: "failure",
        diagnostics: [{ code: "state-format-unsupported" }],
      });
      expect(yield* fileSystem.readFileString(`${state}/state.json`)).toBe(
        '{"format":99,"data":{}}\n',
      );
    }),
  );
});
