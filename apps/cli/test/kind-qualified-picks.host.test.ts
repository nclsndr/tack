import { skillText } from "#test/support/source-tree.ts";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { compareCodeUnits } from "@tackup/definitions";

const roots: Array<string> = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const decodeChoices = Schema.decodeUnknownSync(
  Schema.Struct({
    choices: Schema.Array(
      Schema.Struct({
        address: Schema.Struct({ kind: Schema.String, name: Schema.String }),
        decision: Schema.String,
      }),
    ),
  }),
);

/**
 * A throwaway HOME and state directory with two sources: `tools` declares a skill and a command
 * that are both named `review`, `more` declares another `review` skill. Tack runs in process.
 */
const fixture = async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tack-kind-qualified-picks-test-")));
  roots.push(root);
  const home = join(root, "home");
  const stateDirectory = join(root, "state");
  mkdirSync(home);
  for (const label of ["tools", "more"]) {
    mkdirSync(join(root, label, "skills", "review"), { recursive: true });
    writeFileSync(
      join(root, label, "skills", "review", "SKILL.md"),
      skillText("review", { description: `The ${label} review skill.` }),
    );
  }
  writeFileSync(
    join(root, "tools", "tack.yaml"),
    "version: 1\nname: tools\nskills:\n  - path: skills\ncommands:\n  - path: review.md\n",
  );
  writeFileSync(join(root, "tools", "review.md"), "Review the change\n");
  writeFileSync(
    join(root, "more", "tack.yaml"),
    "version: 1\nname: more\nskills:\n  - path: skills\n",
  );

  const run = async (args: ReadonlyArray<string>, json = true) =>
    Effect.runPromise(
      runTackInProcess([...(json ? ["--json"] : []), "--state-dir", stateDirectory, ...args], {
        cwd: root,
        home,
      }),
    );
  expect((await run(["state", "init"])).exitCode).toBe(0);
  for (const label of ["tools", "more"])
    expect((await run(["source", "add", join(root, label), "--apply"])).exitCode).toBe(0);
  const picks = async () =>
    decodeChoices(decodeEnvelope((await run(["pick", "--user"])).stdout).result).choices.map(
      ({ address, decision }) => `${decision} ${address.kind} ${address.name}`,
    );
  return { run, picks };
};

describe("kind-qualified picks", () => {
  it("picks every reference the catalog prints, a skill and a command of one name included", async () => {
    const { run, picks } = await fixture();
    const catalog = (await run(["catalog"], false)).stdout;
    // The built-in skills of the `tack` source are listed too, and stay locked.
    const references = [...catalog.matchAll(/^ {2}((?:tools|more):(?:skill|command):\S+) /gm)].map(
      ([, reference]) => reference ?? "",
    );
    expect(catalog).toMatch(/^ {2}tack:skill:use-tack /m);
    expect(references.toSorted(compareCodeUnits)).toEqual([
      "more:skill:review",
      "tools:command:review",
      "tools:skill:review",
    ]);

    for (const reference of references) {
      const picked = await run(["pick", "include", reference, "--user"]);
      expect(picked.exitCode, picked.stdout).toBe(0);
    }
    expect((await picks()).toSorted(compareCodeUnits)).toEqual([
      "include command review",
      "include skill review",
      "include skill review",
    ]);

    const removed = await run(["pick", "remove", "tools:command:review", "--user"]);
    expect(removed.exitCode, removed.stdout).toBe(0);
    expect((await picks()).toSorted(compareCodeUnits)).toEqual([
      "include skill review",
      "include skill review",
    ]);
  });

  it("refuses a reference without its source and its kind, and writes nothing", async () => {
    const { run, picks } = await fixture();
    for (const reference of ["review", "tools:review", "skill:review"]) {
      const result = await run(["pick", "include", reference, "--user"]);
      expect(result.exitCode).not.toBe(0);
      expect(decodeEnvelope(result.stdout).diagnostics).toMatchObject([
        { code: "resource-reference-invalid" },
      ]);
    }
    expect(await picks()).toEqual([]);
  });

  it("has no --kind flag on pick", async () => {
    const { run } = await fixture();
    for (const operation of ["include", "exclude", "remove"]) {
      const result = await run(
        ["pick", operation, "tools:skill:review", "--kind", "skill", "--user"],
        false,
      );
      expect(result.exitCode).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).not.toContain("source:kind:name");
    }
    const help = await run(["pick", "include", "--help"], false);
    expect(help.stdout).not.toContain("--kind");
    expect(help.stdout).toContain("source:kind:name");
  });
});
