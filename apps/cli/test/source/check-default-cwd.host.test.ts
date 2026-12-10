import { expect, it } from "vitest";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { declare, skillText } from "#test/support/source-tree.ts";
import { testFolder } from "@tackup/test-kit/folders";

it("checks the source of the current folder when source check names no target, exactly as source check .", async () => {
  const root = await testFolder({
    "source/tack.yaml": declare("source", "skills:", "  - path: skills"),
    "source/skills/alpha/SKILL.md": skillText("alpha", {
      description: "Use when checking the default folder.",
      body: "\n# Alpha\n",
    }),
  });
  const home = join(root, "home");
  const source = join(root, "source");
  const plain = join(root, "plain");
  await mkdir(home);
  await mkdir(plain);

  const run = (cwd: string, args: ReadonlyArray<string>) =>
    Effect.runPromise(runTackInProcess(args, { cwd, home }));

  // A folder inside a source checks that source, as its tack.yaml lies above it.
  for (const cwd of [source, join(source, "skills")]) {
    const bareJson = await run(cwd, ["--json", "source", "check"]);
    const dotJson = await run(cwd, ["--json", "source", "check", "."]);
    expect(JSON.stringify(decodeEnvelope(bareJson.stdout).diagnostics)).not.toContain(
      "missing-argument",
    );
    expect(bareJson).toEqual(dotJson);
    expect(bareJson.exitCode).toBe(0);
    expect(decodeEnvelope(bareJson.stdout).result).toMatchObject({
      kind: "check-report",
      checks: [{ kind: "source", path: source }],
      summary: { errors: 0 },
    });
    const bare = await run(cwd, ["source", "check"]);
    const dot = await run(cwd, ["source", "check", "."]);
    expect(bare).toEqual(dot);
    expect(bare.exitCode).toBe(0);
    expect(bare.stdout).toContain(`source ${source}`);
  }

  // A folder in no source is no source to check.
  const outside = await run(plain, ["--json", "source", "check"]);
  expect(outside.exitCode).toBe(1);
  expect(decodeEnvelope(outside.stdout).result).toMatchObject({
    findings: [{ code: "check-not-a-source", severity: "error", file: plain }],
  });
});
