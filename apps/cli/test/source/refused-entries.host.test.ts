import { declare, skillText, writeUnder } from "#test/support/source-tree.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";

/**
 * Every command that reads the catalog, after one entry of the source `odd` is refused, with the
 * exit status of a source that has a finding.
 */
const commands: ReadonlyArray<readonly [exitCode: number, ...arguments_: ReadonlyArray<string>]> = [
  [1, "catalog"],
  [0, "doctor"],
  [1, "status", "--all"],
  [1, "sync", "--all"],
  [0, "pick", "include", "healthy:skill:lint", "--user"],
];

it.layer(LiveTestLayer)("a source with a refused entry", (test) => {
  test.effect.each([
    { entry: "skills: [{ path: skills/ }]", code: "declaration-path-invalid", at: "skills" },
    {
      entry: "docs: [{ name: manual, path: manual/ }]",
      code: "declaration-path-invalid",
      at: "manual",
    },
    {
      entry: 'skills: [{ path: skills, include: [""] }]',
      code: "declaration-entry-invalid",
      at: "skills",
    },
    {
      entry: 'skills: [{ path: skills, exclude: [""] }]',
      code: "declaration-entry-invalid",
      at: "skills",
    },
  ])("reports $entry and stops no command", ({ entry, code, at }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "tack-odd-" }));
      const write = writeUnder(root);
      yield* write("odd/tack.yaml", declare("odd", "skills: [{ path: other }]"));
      yield* write("odd/other/review/SKILL.md", skillText("review"));
      yield* write("odd/skills/ship/SKILL.md", skillText("ship"));
      yield* write("odd/manual/index.md", "# Manual\n");
      yield* write("healthy/tack.yaml", declare("healthy", "skills: [{ path: skills }]"));
      yield* write("healthy/skills/lint/SKILL.md", skillText("lint"));
      const tack = (...arguments_: ReadonlyArray<string>) =>
        runTackInProcess(["--json", ...arguments_], {
          cwd: root,
          home: root,
          state: path.join(root, "state"),
        });
      yield* tack("state", "init");
      yield* tack("source", "add", path.join(root, "odd"), "--apply");
      yield* tack("source", "add", path.join(root, "healthy"), "--apply");
      const [key] = entry.split(":");
      yield* write(
        "odd/tack.yaml",
        key === "docs"
          ? declare("odd", "skills: [{ path: other }]", entry)
          : declare("odd", entry.replace("[{", "[{ path: other }, {")),
      );

      for (const [exitCode, ...arguments_] of commands)
        expect((yield* tack(...arguments_)).exitCode, arguments_.join(" ")).toBe(exitCode);
      const { result } = decodeEnvelope((yield* tack("catalog")).stdout);
      expect(result).toMatchObject({
        issues: [{ code, subject: { candidatePath: path.join(root, "odd", at) } }],
        resources: expect.arrayContaining(
          ["review", "lint"].map((name) =>
            expect.objectContaining({ address: expect.objectContaining({ name }) }),
          ),
        ),
      });
    }),
  );
});
