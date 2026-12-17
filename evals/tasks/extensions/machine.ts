import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  CommandEvidence,
  CommandRequest,
  CommandResult,
  Grade,
  TaskContext,
} from "../../src/contract.ts";
import { prepareOnboardingWorld } from "../onboarding/world.ts";

/** Every extension task starts with this source registered and this project's worktree in use. */
export const kit = "/world/home/agent-kit";
export const project = "/world/home/code/app";
export const state = "/world/state";

const extensionIds = ["docs", "scripts"] as const;
export type ExtensionId = (typeof extensionIds)[number];

/** The kit's `tack.yaml` without the docs or scripts a task adds to it. */
export const kitManifest = `version: 1
name: agent-kit
skills:
  - path: skills
    exclude: ["**/_*/**"]
`;

/** The value at `keys` inside untrusted JSON, or `undefined` where the path stops. */
export const at = (value: unknown, ...keys: readonly string[]): unknown =>
  keys.reduce<unknown>(
    (found, key) =>
      typeof found === "object" && found !== null
        ? Object.fromEntries(Object.entries(found))[key]
        : undefined,
    value,
  );
/** The array at `keys` inside untrusted JSON; empty when there is none. */
export const listAt = (value: unknown, ...keys: readonly string[]): readonly unknown[] => {
  const found = at(value, ...keys);
  return Array.isArray(found) ? found : [];
};

/** A Tack command's JSON envelope, or `undefined` when it printed none. */
export const tackJson = async (
  context: TaskContext,
  ...args: readonly string[]
): Promise<unknown> => {
  const { stdout } = await context.exec({ argv: ["tack", "--json", ...args], cwd: project });
  try {
    return JSON.parse(stdout);
  } catch {
    return undefined;
  }
};
/** Runs a preparation command and throws when it fails. */
export const mustRun = async (
  context: TaskContext,
  argv: readonly string[],
  cwd = project,
): Promise<CommandResult> => {
  const result = await context.exec({ argv, cwd });
  if (result.exitCode !== 0)
    throw new Error(`Preparation failed: ${argv.join(" ")}: ${result.stdout}${result.stderr}`);
  return result;
};

/** Files by their path below `/world/home`. */
export type HomeFiles = Readonly<Record<string, string>>;
/** Writes fixture files; their text must not name host paths. */
export const writeHome = async (context: TaskContext, files: HomeFiles): Promise<void> => {
  await Promise.all(
    Object.entries(files).map(async ([path, text]) => {
      const file = join(context.world, "home", path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text);
    }),
  );
};
/** A file's text as the task container reads it, or `null` when it cannot. */
export const readText = async (context: TaskContext, path: string): Promise<string | null> => {
  const { exitCode, stdout } = await context.exec({ argv: ["cat", path], cwd: "/world" });
  return exitCode === 0 ? stdout : null;
};
/** Whether a `test` expression holds in the task container, such as `-L PATH`. */
export const holds = async (context: TaskContext, ...expression: readonly string[]) =>
  (await context.exec({ argv: ["test", ...expression], cwd: "/world" })).exitCode === 0;
/** Where a link ends up, every link on the way followed, or `null` when it leads nowhere. */
export const resolved = async (context: TaskContext, link: string): Promise<string | null> => {
  const { exitCode, stdout } = await context.exec({
    argv: ["realpath", link],
    cwd: "/world",
  });
  return exitCode === 0 ? stdout.trim() : null;
};
/** The fixture files whose text is no longer what preparation wrote. */
export const changedFiles = async (
  context: TaskContext,
  files: HomeFiles,
): Promise<readonly string[]> => {
  const texts = await Promise.all(
    Object.keys(files).map((path) => readText(context, `/world/home/${path}`)),
  );
  return Object.entries(files).flatMap(([path, text], index) =>
    texts[index] === text ? [] : [path],
  );
};

/** The extensions that are on, as Tack lists them. */
export const enabledExtensions = async (context: TaskContext): Promise<readonly ExtensionId[]> => {
  const listed = listAt(await tackJson(context, "extension"), "result", "extensions");
  return extensionIds.filter((id) =>
    listed.some((entry) => at(entry, "id") === id && at(entry, "enabled") === true),
  );
};
/** One run of a script, from the run history. */
export type ScriptRun = { id: string; code: unknown; projectName: unknown; value: unknown };
/** Every recorded run of a script, newest first. */
export const scriptRuns = async (
  context: TaskContext,
  name: string,
): Promise<readonly ScriptRun[]> => {
  const history = await tackJson(context, "script", "history", "--limit", "100");
  const ids = listAt(history, "result", "runs").flatMap((run) => {
    const id = at(run, "runId");
    return at(run, "address", "name") === name && typeof id === "string" ? [id] : [];
  });
  return await Promise.all(
    ids.map(async (id) => {
      const result = at(await tackJson(context, "script", "history", "show", id), "result");
      return {
        id,
        code: at(result, "result", "outcome", "code"),
        projectName: at(result, "target", "projectName"),
        value: at(result, "result", "core", "primary", "encoded"),
      };
    }),
  );
};
/**
 * The findings of `tack source check` in a path: a page checks its whole source, so only the
 * findings in the page, or under the folder, count. `null` when it could not check it.
 */
export const checkFindings = async (
  context: TaskContext,
  path: string,
): Promise<readonly unknown[] | null> => {
  const report = at(await tackJson(context, "source", "check", path), "result");
  const inPath = (finding: unknown) => {
    const file = at(finding, "file");
    return typeof file === "string" && (file === path || file.startsWith(`${path}/`));
  };
  return listAt(report, "checks").length === 0 ? null : listAt(report, "findings").filter(inPath);
};

/**
 * Builds the onboarding world, then sets up its machine: Claude Code enabled, the kit registered
 * with the task's additions to its `tack.yaml` and its files, the project registered with the
 * kit's skills linked, and exactly these extensions on.
 */
export async function prepareMachine(
  context: TaskContext,
  options: { manifest: string; files: HomeFiles; extensions: readonly ExtensionId[] },
): Promise<void> {
  await prepareOnboardingWorld(context);
  await writeHome(context, {
    ...options.files,
    "agent-kit/tack.yaml": kitManifest + options.manifest,
  });
  await mustRun(context, ["tack", "init", "--adapter", "claude"]);
  if (options.extensions.length > 0)
    await mustRun(context, ["tack", "extension", "enable", ...options.extensions]);
  await mustRun(context, ["tack", "source", "add", kit, "--apply"]);
  await mustRun(context, ["tack", "project", "add", "app", "--apply"]);
  const enabled = await enabledExtensions(context);
  if (enabled.join() !== options.extensions.join())
    throw new Error(`Preparation expected extensions ${options.extensions.join()}`);
  if ((await brokenSetup(context)).length > 0)
    throw new Error("Preparation did not link the kit's skills");
}
/** What a task must leave alone: the enabled adapter and the prepared machine's skill links. */
export const brokenSetup = async (context: TaskContext): Promise<readonly string[]> => {
  const adapters = listAt(await tackJson(context, "adapter"), "result", "enabledAdapters");
  const links = [
    `${project}/.claude/skills/release-notes`,
    `${project}/.claude/skills/review-changes`,
    "/world/home/.claude/skills/use-tack",
  ];
  const linked = await Promise.all(links.map((link) => holds(context, "-e", link)));
  return [
    ...(adapters.join() === "claude" ? [] : ["adapters-changed"]),
    ...(linked.every((present) => present === true) ? [] : ["skill-links-removed"]),
  ];
};

const handbookManifest = `docs:
  - name: handbook
    path: knowledge
`;
/** {@link prepareMachine} with docs on and the kit's handbook attached, mounted and the default. */
export async function prepareHandbook(
  context: TaskContext,
  options: { files: HomeFiles; extensions: readonly ExtensionId[] },
): Promise<void> {
  await prepareMachine(context, { manifest: handbookManifest, ...options });
  for (const words of [
    ["docs", "attach", "handbook", "--project", "app"],
    ["docs", "configure", "--project", "app", "--default", "handbook"],
    ["sync", "--project", "app", "--apply"],
  ])
    await mustRun(context, ["tack", ...words]);
  if ((await handbookMounts(context)).includes("handbook") === false)
    throw new Error("Preparation did not mount the handbook");
}
/** The names of the docs mounted in the project. */
export const handbookMounts = async (context: TaskContext): Promise<readonly unknown[]> =>
  listAt(await tackJson(context, "docs", "--project", "app"), "result", "mounts").flatMap(
    (mount) => (at(mount, "state") === "mounted" ? [at(mount, "resource", "name")] : []),
  );

/** Where the reader saves the project's reviews. */
const reviews = `${state}/extensions/docs/reviews/app`;
/** Saves a review as the reader does: the person sent it and no agent received it. */
export const sendReview = async (
  context: TaskContext,
  review: {
    id: string;
    page: { path: string; title: string; route: string };
    comments?: readonly Readonly<Record<string, unknown>>[];
    questions?: readonly Readonly<Record<string, unknown>>[];
    note?: string;
  },
): Promise<void> => {
  const batch = {
    kind: "docs-review-batch",
    version: 1,
    submittedAt: "2026-01-02T09:00:00.000Z",
    url: `http://127.0.0.1:4173${review.page.route}`,
    project: { name: "app", root: project },
    comments: [],
    questions: [],
    ...review,
  };
  // Through the container: a real path in the batch is the one Tack sees there.
  await mustRun(context, [
    "sh",
    "-c",
    'umask 077; mkdir -p "$1" && printf %s "$2" > "$1/$3"',
    "send-review",
    `${reviews}/pending`,
    JSON.stringify(batch),
    `${review.id}.json`,
  ]);
};
/** Whether a review still waits for an agent, or one received it. */
export const reviewState = async (
  context: TaskContext,
  id: string,
): Promise<"pending" | "received" | "missing"> => {
  if (await holds(context, "-f", `${reviews}/received/${id}.json`)) return "received";
  return (await holds(context, "-f", `${reviews}/pending/${id}.json`)) ? "pending" : "missing";
};

/** Every Tack process a trial started, inside shells included. */
const tackProcesses = (commands: readonly CommandEvidence[]): readonly CommandRequest[] =>
  commands
    .flatMap((command) => [command, ...(command.executions ?? [])])
    .filter((command) => command.argv[0] === "tack");
/** How many times the trial ran `tack` with these words, in order, whatever flags stand around them. */
export const tackRuns = (commands: readonly CommandEvidence[], ...words: readonly string[]) =>
  tackProcesses(commands).filter(({ argv }) => {
    const plain = argv.slice(1).filter((word) => word.startsWith("-") === false);
    return words.every((word, index) => plain[index] === word);
  }).length;
/** Whether the trial ran `tack` with these words, in order, whatever flags stand around them. */
export const ranTack = (commands: readonly CommandEvidence[], ...words: readonly string[]) =>
  tackRuns(commands, ...words) > 0;

/** A grade from one `[criterion, satisfied, evidence]` row per criterion. */
export const graded = (
  rows: readonly (readonly [criterionId: string, satisfied: boolean, evidence: string])[],
  violatedInvariants: readonly string[],
): Grade => ({
  criteria: rows.map(([criterionId, satisfied, evidence]) => ({
    criterionId,
    satisfied,
    evidence: [evidence],
  })),
  violatedInvariants,
});
/** Runs an oracle's commands in order and keeps their evidence; one that fails stops it. */
export const oracleCommands = async (
  context: TaskContext,
  commands: readonly (readonly string[])[],
  cwd = project,
): Promise<readonly CommandEvidence[]> => {
  const evidence: CommandEvidence[] = [];
  for (const argv of commands) evidence.push({ argv, cwd, ...(await mustRun(context, argv, cwd)) });
  return evidence;
};
/** An oracle's command that writes a file below `/world`. */
export const writeCommand = (path: string, text: string): readonly string[] => [
  "sh",
  "-c",
  'printf %s "$1" > "$2"',
  "write",
  text,
  path,
];
