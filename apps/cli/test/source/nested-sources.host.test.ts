import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { CheckReportSchema } from "../../src/domain/check/check-schema.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";

/**
 * A team source with a member's source in `personal/ada`, and a draft source in `_drafts/old` and
 * a link to a source outside it, which every walk of a source folder passes over, a source four
 * folders down, below the search's depth, a `tack.yaml` inside a skill, and a built-in source.
 */
const teamSource = Effect.fnUntraced(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.realPath(
    yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-nested-" }),
  );
  const team = path.join(root, "team");
  yield* seedSource(team, {
    "tack.yaml": declare("team", "skills: [{path: skills}]"),
    "skills/review/SKILL.md": skillText("review"),
    "personal/ada/tack.yaml": declare("ada", "skills: [{path: skills}]"),
    "personal/ada/skills/notes/SKILL.md": skillText("notes"),
    "_drafts/old/tack.yaml": declare("old", "skills: []"),
    // Deeper than the search goes.
    "vendor/pack/lib/deep/tack.yaml": declare("deep", "skills: []"),
    // A skill's own example, which is the skill's content.
    "skills/review/example/tack.yaml": declare("example", "skills: []"),
    // A built-in source Tack ships itself, which a path check refuses.
    "extension/builtin/tack.yaml": declare("tack-docs", "skills: []"),
  });
  // A link to a source outside the team's folder is not the team's to report.
  yield* seedSource(path.join(root, "elsewhere"), {
    "tack.yaml": declare("elsewhere", "skills: []"),
  });
  yield* fileSystem.symlink(path.join(root, "elsewhere"), path.join(team, "linked"));
  yield* fileSystem.makeDirectory(path.join(root, "home"));
  return { home: path.join(root, "home"), team };
});

it.layer(LiveTestLayer)("a source check and the sources nested in it", (checkIt) => {
  checkIt.effect.each([
    { targets: [], nested: [["tack", "source", "check", ".", "personal/ada"]] },
    { targets: [".", "personal/ada"], nested: [] },
  ])("names the nested sources that `source check $targets` does not read", ({ targets, nested }) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { home, team } = yield* teamSource();
      const run = yield* runTackInProcess(["--json", "source", "check", ...targets], {
        cwd: team,
        home,
      });
      expect(run.exitCode).toBe(0);
      const envelope = decodeEnvelope(run.stdout);
      expect(envelope.classification).toBe("success");
      expect(envelope.next).toEqual(nested.map((argv) => argv.join(" ")));
      const findings = Schema.decodeUnknownSync(CheckReportSchema)(envelope.result).findings.filter(
        ({ code }) => code === "nested-source-not-read",
      );
      expect(findings.map(({ file }) => file)).toEqual(
        nested.length === 0 ? [] : [path.join(team, "personal", "ada", "tack.yaml")],
      );
    }),
  );

  checkIt.effect("asks for no file fix when the only finding is a nested source", () =>
    Effect.gen(function* () {
      const { home, team } = yield* teamSource();
      const run = yield* runTackInProcess(["source", "check"], { cwd: team, home });
      expect(run.stdout).toContain("nested-source-not-read");
      expect(run.stdout).not.toContain("repeat until clean");
    }),
  );
});
