import { afterEach, expect, it, vi } from "vitest";
import { chmod, mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TrialResult } from "./campaign.ts";
import { evalPerson } from "./machine.ts";
import { plannedTrialFixture } from "./plan.test-support.ts";

const mock = vi.hoisted(() => ({ runProcess: vi.fn() }));
vi.mock("./process.ts", async (original) => ({
  ...(await original<typeof import("./process.ts")>()),
  runProcess: mock.runProcess,
}));
import { identityCheck } from "./private-identity.ts";

afterEach(() => mock.runProcess.mockReset());
/** This machine's Git configuration, as `git config --get` answers for each key. */
const gitConfig = (values: Readonly<Record<string, string>>) =>
  mock.runProcess.mockImplementation(async (argv: string[]) => {
    const value = values[argv.at(-1) ?? ""];
    return value === undefined
      ? { exitCode: 1, stdout: "", stderr: "", stopped: null }
      : { exitCode: 0, stdout: `${value}\n`, stderr: "", stopped: null };
  });
const trial = (id: string, fixtureDirectory: string | null): TrialResult => ({
  ...plannedTrialFixture({ id }),
  outcome: fixtureDirectory === null ? "unstarted" : "completed",
  score: null,
  pass: false,
  excluded: fixtureDirectory === null,
  grade: null,
  execution:
    fixtureDirectory === null
      ? null
      : {
          outcome: "completed",
          finalAnswer: "",
          commands: [],
          costUsd: null,
          metadata: { fixtureDirectory },
        },
  error: null,
});
/** Write campaign files, by their path in the campaign directory. */
const campaign = async (files: Readonly<Record<string, string>>) => {
  const directory = await mkdtemp(join(tmpdir(), "tack-eval-identity-"));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), text);
  }
  return directory;
};

it("names each trial whose evidence holds the operator's Git name or email, and where", async () => {
  gitConfig({ "user.name": "Ada Lovelace", "user.email": "ada@example.com" });
  const directory = await campaign({
    "leaky.json": '{"finalAnswer":"Committed as Ada Lovelace"}',
    "leaky-fixture/commands.jsonl": '{"argv":["git","-c","user.email=ADA@example.com","commit"]}',
    "leaky-fixture/world/app/.git/logs/HEAD": "0 1 Ada Lovelace <ada@example.com> commit: Add\n",
    "leaky-fixture/world/home/.npm-global/node_modules/pkg/README.md": "By ada@example.com",
    "clean.json": '{"finalAnswer":"Committed"}',
    "clean-fixture/stdout.jsonl": `{"text":"${evalPerson.name} <${evalPerson.email}>"}`,
    "removed.json": '{"finalAnswer":"Ada Lovelace"}',
    "outside.txt": "ada@example.com",
  });
  await symlink(join(directory, "outside.txt"), join(directory, "clean-fixture/linked.txt"));

  const section = await identityCheck(directory, [
    trial("leaky", join(directory, "leaky-fixture")),
    trial("clean", join(directory, "clean-fixture")),
    trial("removed", join(directory, "removed-fixture")),
    trial("unstarted", null),
  ]);

  expect(section).toContain("in the evidence of 2 trials.");
  expect(section).toContain(
    "- leaky: leaky-fixture/commands.jsonl, leaky-fixture/world/app/.git/logs/HEAD, leaky.json\n- removed: removed.json\n",
  );
  expect(section).not.toContain("clean");
  expect(section).not.toContain("node_modules");
  expect(section.toLowerCase()).not.toContain("ada");
});

it.each([
  ["{}", "No trial evidence holds the operator's Git name or email.\n"],
  [
    '{"by":"ada@example.com"}',
    "**The operator's Git name or email is in the evidence of 1 trial.** Replace it before this directory leaves this machine:\n\n- trial: trial.json\n",
  ],
])(
  "reads only the record of a trial whose fixture lies outside the campaign: %s",
  async (record, section) => {
    gitConfig({ "user.email": "ada@example.com" });
    const outside = await campaign({ "stdout.jsonl": "ada@example.com" });
    const directory = await campaign({ "trial.json": record });

    expect(await identityCheck(directory, [trial("trial", outside)])).toBe(section);
  },
);

it.each(["fixture/world", "fixture/stdout.jsonl"])(
  "refuses to call evidence clean when it cannot read %s",
  async (unreadable) => {
    gitConfig({ "user.email": "ada@example.com" });
    const directory = await campaign({ "fixture/world/notes.txt": "", "fixture/stdout.jsonl": "" });
    await chmod(join(directory, unreadable), 0o000);

    await expect(
      identityCheck(directory, [trial("trial", join(directory, "fixture"))]),
    ).rejects.toThrow("EACCES");
    await chmod(join(directory, unreadable), 0o700);
  },
);

it.each([
  ["names no user", {}],
  ["names only the eval person", { "user.name": evalPerson.name, "user.email": evalPerson.email }],
])("skips the check when this machine's Git configuration %s", async (_case, values) => {
  gitConfig(values);
  const directory = await campaign({ "trial.json": `{"email":"${evalPerson.email}"}` });

  expect(await identityCheck(directory, [trial("trial", null)])).toBe(
    "Operator identity check skipped: this machine's Git configuration names no user.\n",
  );
  expect(mock.runProcess.mock.calls.map(([argv]) => argv)).toEqual([
    ["git", "config", "--get", "user.name"],
    ["git", "config", "--get", "user.email"],
  ]);
});
