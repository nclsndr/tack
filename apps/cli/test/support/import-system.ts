import { skillText } from "./source-tree.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect } from "effect";
import { mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeRemoteFixture, type FixtureCommit } from "./git-remote-fixture.ts";
import { runTackInProcess } from "./host-runner.ts";
import { git } from "./git.ts";
import { decodeEnvelope } from "./envelope.ts";
import type { PublicEnvelope } from "../../src/cli/envelope/public-outcome.ts";
import { runTack, type TackRun } from "./tack-process.ts";

/** A run whose stdout is one public JSON envelope. */
type TackJson = TackRun & { readonly envelope: PublicEnvelope };

/** Extra process settings for one run. */
type RunOptions = {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Kill the process after this long, in milliseconds. */
  readonly timeoutMillis?: number;
};

/** One isolated world: a state directory, a home, a destination source and a fixture remote. */
export type SystemWorld = {
  readonly root: string;
  readonly home: string;
  readonly state: string;
  readonly remotes: string;
  /** The destination source root. */
  readonly brain: string;
  readonly revisions: ReadonlyArray<string>;
  readonly run: (args: ReadonlyArray<string>, options?: RunOptions) => Promise<TackRun>;
  readonly json: (args: ReadonlyArray<string>, options?: RunOptions) => Promise<TackJson>;
};

/**
 * Runs Tack with the world's isolated home and state and its fixture remotes, in the world's root
 * unless told otherwise: as a process, or in the test process when `inProcess` is set. A run that
 * must be killed needs a process.
 */
const runIn = async (
  world: Pick<SystemWorld, "home" | "state" | "remotes" | "root">,
  inProcess: boolean,
  args: ReadonlyArray<string>,
  options: RunOptions = {},
): Promise<TackRun> => {
  const isolation = {
    home: world.home,
    state: world.state,
    cwd: options.cwd ?? world.root,
    env: { TACK_IMPORT_FIXTURE_REMOTES: world.remotes, ...options.env },
  };
  if (inProcess === false)
    return runTack(args, {
      ...isolation,
      ...(options.timeoutMillis === undefined ? {} : { timeoutMillis: options.timeoutMillis }),
    });
  if (options.timeoutMillis !== undefined) throw new Error("A run with a timeout needs a process.");
  return Effect.runPromise(runTackInProcess(args, isolation));
};

/** Creates a git repository with one commit, for registering a project. */
const makeRepository = async (parent: string, name: string): Promise<string> => {
  const directory = join(parent, name);
  await mkdir(directory, { recursive: true });
  await git(directory, ["init", "--quiet", "--initial-branch=main"]);
  await writeFile(join(directory, "README.md"), "fixture\n");
  await git(directory, ["add", "README.md"]);
  await git(directory, ["commit", "--quiet", "-m", "init"]);
  return realpath(directory);
};

/**
 * Builds an isolated world: an initialized state, a destination source from the given declaration
 * and files (registered unless told not to), and a fixture remote at `acme/skills`. Temporary
 * directories are left behind on purpose.
 */
export const makeSystemWorld = async (input: {
  readonly declaration?: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly commits: ReadonlyArray<FixtureCommit>;
  readonly register?: boolean;
  /**
   * Runs every `tack` in the test process, one at a time, in place of a child process. A test
   * that asserts only envelopes, exit statuses and files sets it; a kill or a held lock needs a
   * process.
   */
  readonly inProcess?: boolean;
}): Promise<SystemWorld> => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tack-import-system-")));
  const home = join(root, "home");
  const state = join(root, "state");
  const remotes = join(root, "remotes");
  const brain = join(root, "personal-brain");
  await Promise.all([mkdir(home), mkdir(brain)]);
  await writeFile(
    join(brain, "tack.yaml"),
    input.declaration ?? "version: 1\nname: personal-brain\nskills:\n  - path: skills\n",
  );
  for (const [relative, content] of Object.entries(
    input.files ?? { "skills/mine/SKILL.md": skillText("mine") },
  )) {
    await mkdir(join(brain, relative, ".."), { recursive: true });
    await writeFile(join(brain, relative), content);
  }
  const fixture = await Effect.runPromise(
    makeRemoteFixture(remotes, "acme", "skills", input.commits).pipe(
      Effect.scoped,
      Effect.provide(BunServices.layer),
    ),
  );
  const base = { root, home, state, remotes };
  const run = (args: ReadonlyArray<string>, options?: RunOptions) =>
    runIn(base, input.inProcess === true, args, options);
  const json = async (args: ReadonlyArray<string>, options?: RunOptions): Promise<TackJson> => {
    const result = await run(["--json", ...args], options);
    return { ...result, envelope: decodeEnvelope(result.stdout) };
  };
  const initialized = await run(["state", "init"]);
  if (initialized.exitCode !== 0) throw new Error(initialized.stderr);
  if (input.register !== false) {
    const registered = await run(["source", "add", brain, "--apply"]);
    if (registered.exitCode !== 0) throw new Error(registered.stdout + registered.stderr);
  }
  return { ...base, brain, revisions: fixture.revisions, run, json };
};

/** Registers a project backed by a fresh git repository and enables the codex adapter. */
export const addProject = async (world: SystemWorld, name: string): Promise<string> => {
  const repository = await makeRepository(join(world.root, "projects"), name);
  const added = await world.json([
    "project",
    "add",
    name,
    "--repository-cwd",
    repository,
    "--apply",
  ]);
  // No adapter is enabled yet, so the sync of the project links nothing and reports it as partial.
  const onlyNoAdapters =
    added.exitCode === 1 &&
    added.envelope.diagnostics.every((diagnostic) => diagnostic.code === "no-adapters-enabled");
  if (added.exitCode !== 0 && onlyNoAdapters === false)
    throw new Error(added.stdout + added.stderr);
  return repository;
};

/** Every file under a directory, relative, with its bytes as text, sorted; for tree comparisons. */
export const treeSnapshot = async (
  directory: string,
): Promise<Readonly<Record<string, string>>> => {
  const out: Record<string, string> = {};
  const walk = async (relative: string): Promise<void> => {
    const entries = await readdir(join(directory, relative), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const child = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        out[`${child}/`] = "";
        await walk(child);
      } else if (entry.isSymbolicLink()) out[child] = "<symlink>";
      else out[child] = await readFile(join(directory, child), "utf8");
    }
  };
  await walk("");
  return out;
};
