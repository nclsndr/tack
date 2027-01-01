import { afterAll } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { rm } from "node:fs/promises";
import type { FileTree } from "@tackup/test-kit/folders";
import type { StateOptions } from "../../src/services/state-store.ts";
import { runTackInProcess } from "./host-runner.ts";
import { expectRegisteredWithoutAdapters, expectSuccess } from "./envelope.ts";
import { repositoryRoot, sourceEntrypoint } from "./paths.ts";
import { runGit } from "./git.ts";
import { tackProcess } from "./tack-process.ts";
import { agentText, declare, hookText, seedSource, skillText } from "./source-tree.ts";
import { stateOptionsAt } from "./state-fixture.ts";
import { registerSource } from "../../src/features/sources/source.ts";

export type TackWorld = {
  readonly entrypoint: string;
  readonly homeDirectory: string;
  readonly options: StateOptions;
  readonly primaryRoot: string;
  readonly repositoryRoot: string;
  readonly sourceDirectory: string;
  readonly stateDirectory: string;
  /** `TMPDIR` of each run, for a test that counts what Tack leaves there; the inherited one when absent. */
  readonly temporaryDirectory?: string;
  readonly worktreeRoot: string;
};

/** Spawns Tack's source entrypoint with `--json` against the isolated fixture state and home. */
export const spawnTack = (
  fixture: TackWorld,
  arguments_: ReadonlyArray<string>,
  cwd: string = fixture.primaryRoot,
) =>
  tackProcess(["--json", ...arguments_], {
    cwd,
    entrypoint: fixture.entrypoint,
    home: fixture.homeDirectory,
    state: fixture.stateDirectory,
    temporary: fixture.temporaryDirectory,
  });

/**
 * {@link spawnTack} in the test process: the same arguments, home, state and working directory, and
 * the same result. A test that asserts only an envelope, an exit status and files uses it.
 */
export const hostTack = (
  fixture: TackWorld,
  arguments_: ReadonlyArray<string>,
  cwd: string = fixture.primaryRoot,
) =>
  runTackInProcess(["--json", ...arguments_], {
    cwd,
    home: fixture.homeDirectory,
    state: fixture.stateDirectory,
    temporary: fixture.temporaryDirectory,
  });

/** {@link hostTack} without `--json`: the human text Tack prints, for a test that asserts a view. */
export const humanTack = (fixture: TackWorld, arguments_: ReadonlyArray<string>) =>
  runTackInProcess(arguments_, {
    cwd: fixture.primaryRoot,
    home: fixture.homeDirectory,
    state: fixture.stateDirectory,
    temporary: fixture.temporaryDirectory,
  }).pipe(Effect.map(({ stdout }) => stdout));

/** A text view on one line, so an assertion does not depend on where the view wraps. */
export const flat = (text: string) => text.replaceAll(/\s+/gu, " ");

/**
 * Registers a `team` source beside the world's own, declaring the folder `agents` that holds
 * `reviewer.md`, with any files given added or put in its place, and returns its folder.
 */
export const addAgentSource = Effect.fnUntraced(function* (
  fixture: TackWorld,
  files: Readonly<Record<string, string>> = {},
) {
  const path = yield* Path.Path;
  const team = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "team"), {
    "tack.yaml": declare("team", "agents: [{path: agents}]"),
    "agents/reviewer.md": agentText("reviewer"),
    ...files,
  });
  expectSuccess(yield* hostTack(fixture, ["source", "add", team, "--apply"]));
  return team;
});

/**
 * Registers the source folder `folder` in the world's state alone, as it stands once a later edit,
 * such as a pull, gives a registered source a skill or agent whose name another source holds:
 * `source add` refuses such a source, so a test of a clash that appears after registration
 * registers it this way. Nothing is delivered; a sync links it. Returns the registration ID.
 */
export const registerClashingSource = (fixture: TackWorld, folder: string) =>
  registerSource(fixture.options, { sourcePath: folder }).pipe(
    Effect.map(({ registration }) => registration.id),
  );

/**
 * Turns on Claude Code, Codex and Cursor, the last of which documents no same-name rule, and
 * registers two sources beside the world's own: `ada`, a personal source whose `review` skill
 * and `reviewer` agent are linked for the user only, and `team`, whose skill and agent of the same
 * names the project `workspace` selects, with a `scoped` skill that lists the project `acme`,
 * which no one registered.
 */
export const addShadowingSources = Effect.fnUntraced(function* (fixture: TackWorld) {
  const path = yield* Path.Path;
  const beside = (name: string) => path.join(path.dirname(fixture.sourceDirectory), name);
  const personal = ["activation: opt-in", "user-activation: default"];
  expectSuccess(
    yield* hostTack(fixture, ["adapter", "enable", "claude", "codex", "cursor", "--apply"]),
  );
  const ada = yield* seedSource(beside("ada"), {
    "tack.yaml": declare("ada", "skills: [{path: skills}]", "agents: [{path: agents}]"),
    "skills/review/SKILL.md": skillText("review", { tack: personal }),
    "agents/reviewer.md": agentText("reviewer", { tack: personal }),
  });
  const team = yield* seedSource(beside("team"), {
    "tack.yaml": declare("team", "skills: [{path: skills}]", "agents: [{path: agents}]"),
    "skills/review/SKILL.md": skillText("review"),
    "skills/scoped/SKILL.md": skillText("scoped", { tack: ["projects: [acme]"] }),
    "agents/reviewer.md": agentText("reviewer"),
  });
  expectSuccess(yield* hostTack(fixture, ["source", "add", ada, "--apply"]));
  // Its skill and agent take the names of ada's, which `source add` refuses; a sync delivers it.
  const id = yield* registerClashingSource(fixture, team);
  expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--source", id, "--apply"]));
});

/**
 * Registers a `team` source beside the world's own, in a folder of that name or of `folder`,
 * declaring the folder `hooks` that holds `review-batches.json`, which runs `tack-review`, with any
 * files given added or put in its place, and returns its folder.
 */
export const addHookSource = Effect.fnUntraced(function* (
  fixture: TackWorld,
  files: Readonly<Record<string, string>> = {},
  folder = "team",
) {
  const path = yield* Path.Path;
  const team = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), folder), {
    "tack.yaml": declare("team", "hooks: [{path: hooks}]"),
    "hooks/review-batches.json": hookText("tack-review"),
    ...files,
  });
  expectSuccess(yield* hostTack(fixture, ["source", "add", team, "--apply"]));
  return team;
});

/**
 * The Git half of a world, made once per test file: a bare `remote.git` and its clone `primary`,
 * with one commit pushed. Each world copies it, so a world starts no Git process.
 */
const gitTemplate = {
  root: undefined as string | undefined,
};

afterAll(async () => {
  if (gitTemplate.root !== undefined) await rm(gitTemplate.root, { recursive: true, force: true });
});

const makeGitTemplate = Effect.fnUntraced(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.realPath(
    yield* fileSystem.makeTempDirectory({ prefix: "tack-world-git-" }),
  );
  const bareRepository = path.join(root, "remote.git");
  const primaryRoot = path.join(root, "primary");
  yield* runGit(root, ["init", "--bare", bareRepository]);
  yield* runGit(root, ["clone", bareRepository, primaryRoot]);
  yield* runGit(primaryRoot, ["config", "user.name", "Tack Tests"]);
  yield* runGit(primaryRoot, ["config", "user.email", "tack-tests@example.com"]);
  yield* fileSystem.writeFileString(path.join(primaryRoot, "README.md"), "fixture\n");
  yield* runGit(primaryRoot, ["add", "README.md"]);
  yield* runGit(primaryRoot, ["commit", "-m", "Initial fixture"]);
  yield* runGit(primaryRoot, ["push", "origin", "HEAD"]);
  gitTemplate.root = root;
  return root;
});

/** Copies the Git template into `root`, pointing the clone's `origin` at the copied remote. */
const copyGitTemplate = Effect.fnUntraced(function* (root: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const template = gitTemplate.root ?? (yield* makeGitTemplate());
  for (const name of ["remote.git", "primary"])
    yield* fileSystem.copy(path.join(template, name), path.join(root, name), {
      preserveTimestamps: true,
    });
  const config = path.join(root, "primary", ".git", "config");
  const text = yield* fileSystem.readFileString(config);
  yield* fileSystem.writeFileString(
    config,
    text.replaceAll(path.join(template, "remote.git"), path.join(root, "remote.git")),
  );
});

/** The guidance skill Tack generates for the world's source, wherever a namespace links it. */
export const worldGuidanceSkillName = "source-guidance-tk";

/**
 * The folder in the world's state of the skill `name` Tack generates for the project `projectName`,
 * or for the user when it is absent.
 */
export const generatedSkillFolder = (fixture: TackWorld, name: string, projectName?: string) =>
  projectName === undefined
    ? `${fixture.stateDirectory}/generated/user/${name}`
    : `${fixture.stateDirectory}/generated/projects/${projectName}/${name}`;

/**
 * The guidance skill of a `team` source whose guidance asks to ask the team first, as each
 * namespace that links a resource of it gets it.
 */
export const teamGuidanceSkillName = "team-guidance-tk";

/** The lines of a `team` declaration's guidance, which gives it {@link teamGuidanceSkillName}. */
export const teamGuidance = [
  "guidance:",
  "  - when: Before you edit a resource of this source.",
  "    body: Ask the team.",
] as const;

/**
 * Creates one isolated real-Git repository and initialized Tack project fixture. The repository
 * is a copy of a template and the Tack setup runs in process, so no child process starts.
 */
export const withTackWorld = <A, E, R>(use: (fixture: TackWorld) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const entrypoint = sourceEntrypoint;
    const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
      prefix: "tack-world-",
    });
    const root = yield* fileSystem.realPath(temporaryRoot);
    const homeDirectory = path.join(root, "home");
    const primaryRoot = path.join(root, "primary");
    const sourceDirectory = path.join(root, "source");
    const stateDirectory = path.join(root, "state");
    const worktreeRoot = path.join(root, "worktree");
    yield* fileSystem.makeDirectory(homeDirectory, { recursive: true });
    yield* fileSystem.makeDirectory(sourceDirectory, { recursive: true });
    yield* seedSource(sourceDirectory, {
      // Its guidance gives each namespace that links it the generated skill `source-guidance-tk`.
      "tack.yaml": declare(
        "source",
        "guidance:",
        "  - when: Before you edit any skill of this source.",
        "    body: Branch first.",
        "skills:",
        "  - path: skills",
      ),
      "skills/valid/SKILL.md": skillText("valid", { description: "Valid skill", body: "" }),
    });

    yield* copyGitTemplate(root);

    const options = stateOptionsAt(stateDirectory, homeDirectory);
    const fixture = {
      entrypoint,
      homeDirectory,
      options,
      primaryRoot: yield* fileSystem.realPath(primaryRoot),
      repositoryRoot,
      sourceDirectory,
      stateDirectory,
      worktreeRoot,
    } satisfies TackWorld;
    expectSuccess(yield* hostTack(fixture, ["state", "init"]));
    // The world attaches docs and runs scripts, so it turns both extensions on as an operator does.
    expectSuccess(yield* hostTack(fixture, ["extension", "enable", "docs"]));
    expectSuccess(yield* hostTack(fixture, ["extension", "enable", "scripts"]));
    expectSuccess(yield* hostTack(fixture, ["source", "add", sourceDirectory, "--apply"]));
    // No adapter is enabled yet, so the sync of the project links nothing.
    expectRegisteredWithoutAdapters(
      yield* hostTack(fixture, [
        "project",
        "add",
        "workspace",
        "--repository-cwd",
        fixture.primaryRoot,
        "--apply",
      ]),
    );
    expectSuccess(
      yield* hostTack(fixture, ["pick", "include", "source:skill:valid", "--project", "workspace"]),
    );
    return yield* use(fixture);
  });

/** The world, with the commands and file writes a test repeats and the file-system and path services. */
type TackBench = TackWorld & {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  /** Runs one command, given as its words after `tack`, in process with `--json`. */
  readonly tack: (...words: ReadonlyArray<string>) => ReturnType<typeof hostTack>;
  /** {@link TackBench.tack} for a command the test needs done: it must succeed. */
  readonly must: (...words: ReadonlyArray<string>) => Effect.Effect<void>;
  /** Writes files of the world's source, keyed by their path in it. */
  readonly writeSource: (files: FileTree) => ReturnType<typeof seedSource>;
};

/** Runs a test body, written as a generator, in its own {@link withTackWorld}. */
export const onTackWorld = <E, R>(
  body: (bench: TackBench) => Generator<Effect.Effect<unknown, E, R>, void, never>,
) =>
  withTackWorld((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tack: TackBench["tack"] = (...words) => hostTack(world, words);
      yield* Effect.gen(() =>
        body({
          ...world,
          fs,
          path,
          tack,
          must: (...words) => tack(...words).pipe(Effect.map((run) => void expectSuccess(run))),
          writeSource: (files) => seedSource(world.sourceDirectory, files),
        }),
      );
    }),
  );
