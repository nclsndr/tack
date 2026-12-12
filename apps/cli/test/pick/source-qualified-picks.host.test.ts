import { skillText } from "#test/support/source-tree.ts";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { git } from "#test/support/git.ts";

const roots: Array<string> = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const decodeRegistration = Schema.decodeUnknownSync(
  Schema.Struct({ registration: Schema.Struct({ id: Schema.String }) }),
);
const AddressSchema = Schema.Struct({
  kind: Schema.String,
  name: Schema.String,
  sourceRegistrationId: Schema.optionalKey(Schema.String),
});
const decodeChoices = Schema.decodeUnknownSync(
  Schema.Struct({
    choices: Schema.Array(
      Schema.Struct({ address: AddressSchema, decision: Schema.String, namespace: Schema.Unknown }),
    ),
  }),
);

type Address = {
  readonly kind: string;
  readonly name: string;
  readonly sourceRegistrationId?: string | undefined;
};

const skill = (directory: string, name: string) => {
  mkdirSync(join(directory, "skills", name), { recursive: true });
  writeFileSync(
    join(directory, "skills", name, "SKILL.md"),
    skillText(name, { description: `The ${name} skill.` }),
  );
};

/**
 * A throwaway HOME and state directory with two sources that both declare `review`, and one that
 * alone declares `solo`. State is initialized and the sources are registered with the real CLI.
 * State holds only picks that name their source. Tack runs in process.
 */
const fixture = async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tack-source-qualified-picks-test-")));
  roots.push(root);
  const home = join(root, "home");
  const stateDirectory = join(root, "state");
  mkdirSync(home);
  const sources = { alpha: join(root, "alpha"), beta: join(root, "beta") };
  for (const [label, directory] of Object.entries(sources)) {
    mkdirSync(directory);
    writeFileSync(
      join(directory, "tack.yaml"),
      `version: 1\nname: ${label}\nskills:\n  - path: skills\n`,
    );
  }
  skill(sources.alpha, "review");
  skill(sources.alpha, "solo");
  skill(sources.beta, "beta-only");

  const run = async (args: ReadonlyArray<string>) => {
    const result = await Effect.runPromise(
      runTackInProcess(["--json", "--state-dir", stateDirectory, ...args], { cwd: root, home }),
    );
    return { envelope: decodeEnvelope(result.stdout), exitCode: result.exitCode };
  };

  expect((await run(["state", "init"])).exitCode).toBe(0);
  const ids: Record<string, string> = {};
  for (const [label, directory] of Object.entries(sources)) {
    const added = await run(["source", "add", directory, "--apply"]);
    expect(added.exitCode).toBe(0);
    ids[label] = decodeRegistration(added.envelope.applied).registration.id;
  }
  // A later edit gives beta alpha's review, a name `source add` refuses to share.
  skill(sources.beta, "review");

  const statePath = join(stateDirectory, "state.json");
  const picks = async (): Promise<ReadonlyArray<{ address: Address; decision: string }>> =>
    decodeChoices((await run(["pick", "--user"])).envelope.result).choices;

  return { ids, picks, root, run, statePath, stateDirectory, home };
};

const userPick = (id: string | undefined, name: string, decision = "include") => ({
  address: { kind: "skill", name, ...(id === undefined ? {} : { sourceRegistrationId: id }) },
  decision,
  namespace: { _tag: "user" },
});

describe("source-qualified picks", () => {
  it("refuses a bare name and keeps each source's pick of a shared name apart", async () => {
    const { ids, picks, run } = await fixture();

    // Even a name only one source declares must name its source and kind.
    const bare = await run(["pick", "include", "solo", "--user"]);
    expect(bare.exitCode).not.toBe(0);
    expect(bare.envelope.diagnostics).toMatchObject([{ code: "resource-reference-invalid" }]);
    expect(await picks()).toEqual([]);

    expect((await run(["pick", "include", "alpha:skill:solo", "--user"])).exitCode).toBe(0);
    expect((await run(["pick", "include", "alpha:skill:review", "--user"])).exitCode).toBe(0);
    expect((await run(["pick", "exclude", "beta:skill:review", "--user"])).exitCode).toBe(0);

    // The order follows the source registration IDs, which are random, so the picks are unordered.
    expect(await picks()).toHaveLength(3);
    expect(await picks()).toEqual(
      expect.arrayContaining([
        userPick(ids["alpha"], "review"),
        userPick(ids["beta"], "review", "exclude"),
        userPick(ids["alpha"], "solo"),
      ]),
    );
  });

  it("replaces the decision of the same source's pick", async () => {
    const { ids, picks, run } = await fixture();
    expect((await run(["pick", "include", "alpha:skill:review", "--user"])).exitCode).toBe(0);

    expect((await run(["pick", "exclude", "alpha:skill:review", "--user"])).exitCode).toBe(0);

    expect(await picks()).toEqual([userPick(ids["alpha"], "review", "exclude")]);
  });

  it("removes only the named source's pick when two picks share a name", async () => {
    const { ids, picks, run } = await fixture();
    for (const label of ["alpha", "beta"]) {
      expect((await run(["pick", "include", `${label}:skill:review`, "--user"])).exitCode).toBe(0);
    }

    expect((await run(["pick", "remove", "alpha:skill:review", "--user"])).exitCode).toBe(0);
    expect((await picks()).map(({ address }) => address.sourceRegistrationId)).toEqual([
      ids["beta"],
    ]);

    // The pick is gone, so a second remove finds nothing to remove.
    const again = await run(["pick", "remove", "alpha:skill:review", "--user"]);
    expect(again.exitCode).not.toBe(0);
    expect(again.envelope.diagnostics).toMatchObject([
      {
        code: "resource-not-found",
        message: expect.stringContaining("No stored pick matches alpha:skill:review."),
      },
    ]);
  });
});

describe("release-owned picks", () => {
  it("allows a registered skill with a built-in name to keep its own picks", async () => {
    const { root, run } = await fixture();
    skill(join(root, "alpha"), "use-tack");
    for (const operation of ["include", "exclude", "remove"]) {
      expect((await run(["pick", operation, "alpha:skill:use-tack", "--user"])).exitCode).toBe(0);
    }
  });

  it("refuses include, exclude and remove at user and project scope without writing picks", async () => {
    const { root, run, statePath } = await fixture();
    const repository = join(root, "demo");
    mkdirSync(repository);
    await git(repository, ["init", "--quiet"]);
    // No adapter is enabled, so the sync of the project links nothing and the run is partial.
    expect(
      (await run(["project", "add", "demo", "--repository-cwd", repository, "--apply"])).exitCode,
    ).toBe(1);
    const before = readFileSync(statePath, "utf8");
    const references = [
      "tack:skill:use-tack",
      "tack:skill:manage-tack-sources",
      "98a032d9-b6da-4f82-89ed-782fcd821af6:skill:prepare-tack-checkout",
      "98a032d9-b6da-4f82-89ed-782fcd821af6:skill:author-tack-profiles",
    ];
    for (const scope of [["--user"], ["--project", "demo"]]) {
      for (const operation of ["include", "exclude", "remove"]) {
        for (const reference of references) {
          const result = await run(["pick", operation, reference, ...scope]);
          expect(result.exitCode).not.toBe(0);
          expect(result.envelope.diagnostics).toMatchObject([
            {
              code: "builtin-skill-locked",
              message: expect.stringContaining("managed by the release"),
            },
          ]);
          expect(readFileSync(statePath, "utf8")).toBe(before);
        }
      }
    }
  });
});
