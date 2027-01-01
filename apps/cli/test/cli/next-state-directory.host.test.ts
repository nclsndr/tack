import { decodeEnvelope } from "#test/support/envelope.ts";
import { runGit } from "#test/support/git.ts";
import { hintsIn } from "#test/support/hints.ts";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";
import { flat } from "#test/support/tack-world.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";

/** A machine with an initialized state outside its home, a source and a project folder. */
const machine = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "tack-next-state-" }),
  );
  const at = (name: string) => path.join(root, name);
  const [home, state, project] = [at("home"), at("state"), at("project")];
  yield* fs.makeDirectory(home);
  yield* fs.makeDirectory(project);
  yield* runGit(project, ["init", "--quiet"]);
  const source = yield* seedSource(at("team"), {
    "tack.yaml": declare(
      "team",
      "skills: [{path: skills}]",
      "docs: [{name: handbook, path: handbook}]",
    ),
    "skills/review/SKILL.md": skillText("review"),
    "handbook/start.md": "# Start\n",
  });
  const run = (arguments_: ReadonlyArray<string>, environmentState?: string) =>
    runTackInProcess(arguments_, { cwd: project, home, state: environmentState });
  yield* run(["--state-dir", state, "state", "init"]);
  return { state, project, source, run };
});

it.layer(LiveTestLayer)("the commands a run with --state-dir suggests", (test) => {
  test.effect.each([
    {
      case: "a source preview",
      command: ["source", "add", "SOURCE"],
      next: ["source add SOURCE --apply"],
    },
    {
      case: "a project preview",
      command: ["project", "add", "demo", "--repository-cwd", "PROJECT"],
      next: ["project add demo --repository-cwd PROJECT --apply"],
    },
    {
      case: "an adapter preview",
      command: ["adapter", "enable", "claude"],
      next: ["adapter enable claude --apply"],
    },
    {
      // The refusal comes from parsing, before any route reads the state.
      case: "a command of an extension that is off",
      command: ["docs", "list"],
      next: ["extension enable docs"],
    },
  ])("name that directory after $case, in the text view as in JSON", (row) =>
    Effect.gen(function* () {
      const { state, project, source, run } = yield* machine;
      const placed = (word: string) =>
        word.replaceAll("SOURCE", source).replaceAll("PROJECT", project);
      const words = ["--state-dir", state, ...row.command.map(placed)];
      const expected = row.next.map((line) => `tack --state-dir ${state} ${placed(line)}`);
      expect(decodeEnvelope((yield* run(["--json", ...words])).stdout).next).toEqual(expected);
      expect(hintsIn((yield* run(words)).stdout)).toEqual(expected);
    }),
  );

  test.effect("name it in the command a diagnostic carries as data", () =>
    Effect.gen(function* () {
      const { state, source, run } = yield* machine;
      const { stdout } = yield* run(["--json", "--state-dir", state, "source", "add", source]);
      expect(decodeEnvelope(stdout).diagnostics).toMatchObject([
        {
          code: "extension-needed",
          details: { next: ["tack", "--state-dir", state, "extension", "enable", "docs"] },
        },
      ]);
    }),
  );

  test.effect("name it in the command line a diagnostic carries as data", () =>
    Effect.gen(function* () {
      const { state, project, source, run } = yield* machine;
      const json = (...words: ReadonlyArray<string>) =>
        run(["--json", "--state-dir", state, ...words]).pipe(
          Effect.map(({ stdout }) => decodeEnvelope(stdout)),
        );
      for (const setup of [
        ["extension", "enable", "docs"],
        ["source", "add", source, "--apply"],
        ["project", "add", "demo", "--repository-cwd", project, "--apply"],
      ])
        // No adapter is enabled, so a step may be partial, yet it applied its change.
        expect((yield* json(...setup)).status).not.toBe("failure");
      expect(
        (yield* json("docs", "search", "start", "--project", "demo")).diagnostics,
      ).toMatchObject([
        {
          code: "docs-setup-incomplete",
          details: {
            next: `tack --state-dir ${state} docs attach handbook --project demo`,
          },
        },
      ]);
    }),
  );

  test.effect("name it where a message or a finding of a result says what to run", () =>
    Effect.gen(function* () {
      const { state, project, run } = yield* machine;
      const words = (...command: ReadonlyArray<string>) => ["--state-dir", state, ...command];
      const check = words("source", "check", project);
      const guide = `tack --state-dir ${state} guide tack-yaml lists every key.`;
      const report = decodeEnvelope((yield* run(["--json", ...check])).stdout);
      expect(report.result).toMatchObject({
        findings: [{ remedy: `Declare the source in a tack.yaml at its root; ${guide}` }],
      });
      expect(flat((yield* run(check)).stdout)).toContain(guide);

      const add = words("source", "add", project);
      const refused = decodeEnvelope((yield* run(["--json", ...add])).stdout);
      expect(refused.diagnostics[0]?.message).toContain(
        `preview it with tack --state-dir ${state} source add ${project} --config`,
      );
      expect(refused.diagnostics[0]?.message).toContain(guide);
      expect(flat((yield* run(add)).stdout)).toContain(guide);
    }),
  );

  test.effect("leave it out when TACK_STATE_DIR named it, which the next command reads too", () =>
    Effect.gen(function* () {
      const { state, source, run } = yield* machine;
      const { stdout } = yield* run(["--json", "source", "add", source], state);
      expect(decodeEnvelope(stdout).next).toEqual([`tack source add ${source} --apply`]);
    }),
  );
});
