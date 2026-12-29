import { expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";
import { flat, hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";

it.layer(LiveTestLayer)("links whose source edits its patterns", (test) => {
  test.effect.each([
    { pattern: "git", expectRun: expectSuccess, removed: ["commit"], stays: ["lint"] },
    // The refused entry loads nothing until its author fixes it, like any other invalid entry.
    { pattern: "!git", expectRun: expectPartial, removed: ["commit", "lint"], stays: [] },
  ])(
    "exclude: [$pattern] removes $removed at the next whole sync, which the preview names",
    ({ pattern, expectRun, removed, stays }) =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const team = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "team"), {
            "tack.yaml": declare("team", "skills: [{ path: skills }]"),
            "skills/lint/SKILL.md": skillText("lint"),
            "skills/git/commit/SKILL.md": skillText("commit"),
          });
          const project = ["--project", "workspace"];
          const linked = Effect.map(
            fs.readDirectory(path.join(fixture.primaryRoot, ".claude/skills")),
            (names) => names.filter((name) => ["commit", "lint"].includes(name)).sort(),
          );
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
          expectSuccess(yield* hostTack(fixture, ["source", "add", team, "--apply"]));
          expect(yield* linked).toEqual(["commit", "lint"]);

          yield* fs.writeFileString(
            path.join(team, "tack.yaml"),
            declare("team", `skills: [{ path: skills, exclude: ["${pattern}"] }]`),
          );
          expectSuccess(
            yield* hostTack(fixture, ["sync", ...project, "--source", "source", "--apply"]),
          );
          expect(yield* linked, "a sync of another source").toEqual(["commit", "lint"]);

          const preview = flat(yield* humanTack(fixture, ["sync", ...project]));
          for (const name of removed)
            expect(preview).toContain(
              `remove .claude/skills/${name} skill team:${name} · deselected`,
            );
          expectRun(yield* hostTack(fixture, ["sync", ...project, "--apply"]));
          expect(yield* linked).toEqual(stays);
        }),
      ),
  );
});
