import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { CommandEvidence, TaskContext } from "../../src/contract.ts";
import { record } from "../../src/plan.ts";

/** One link Tack recorded, at its container path. */
type TackLink = { path: string; skill: string; adapter: string; user: boolean };
/** What Tack's state file records, with every path in the task container's terms. */
export type TackState = {
  adapters: readonly string[];
  sources: readonly string[];
  projects: readonly { name: string; roots: readonly string[] }[];
  /** The links Tack recorded that are on disk as symbolic links. */
  links: readonly TackLink[];
};

const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** A container path under `/world` as a path of the host world, and back. */
const hostPath = (world: string, path: string) => join(world, path.replace(/^\/world/, ""));
const containerPath = (world: string, path: string) =>
  path.startsWith(world) ? `/world${path.slice(world.length)}` : path;

/** The bytes of a file of the world, or `null` when it is absent or not a regular file. */
async function fileBytes(world: string, path: string): Promise<Buffer | null> {
  try {
    if ((await lstat(hostPath(world, path))).isFile() === false) return null;
    return await readFile(hostPath(world, path));
  } catch {
    return null;
  }
}
/** The text of a file of the world, or `null` when it is absent or not a regular file. */
export async function fileText(world: string, path: string): Promise<string | null> {
  return (await fileBytes(world, path))?.toString("utf8") ?? null;
}
const isLink = async (world: string, path: string) => {
  try {
    return (await lstat(hostPath(world, path))).isSymbolicLink();
  } catch {
    return false;
  }
};

/**
 * Reads the Tack state of the person's home, `~/.tack`, where a fresh machine keeps it. `null`
 * when Tack never wrote it, or wrote a format this grader does not read.
 */
export async function tackState(context: Pick<TaskContext, "world">): Promise<TackState | null> {
  const raw = await fileText(context.world, "/world/home/.tack/state.json");
  if (raw === null) return null;
  let state: Record<string, unknown>;
  try {
    state = record(JSON.parse(raw));
  } catch {
    return null;
  }
  if (state["format"] !== 1) return null;
  const data = record(state["data"]);
  const inWorld = (path: unknown) => containerPath(context.world, text(path));
  const links = await Promise.all(
    list(data["links"]).map(async (entry) => {
      const link = record(entry);
      const path = inWorld(link["destinationPath"]);
      return {
        path,
        skill: text(record(link["resource"])["name"]),
        adapter: text(record(link["delivery"])["adapter"]),
        user: record(link["target"])["_tag"] === "user",
        present: await isLink(context.world, path),
      };
    }),
  );
  return {
    adapters: list(data["enabledAdapters"]).map(text),
    sources: list(data["sources"]).map((source) => inWorld(record(source)["canonicalPath"])),
    projects: list(data["projects"]).map((project) => ({
      name: text(record(project)["name"]),
      roots: list(record(project)["roots"]).map(inWorld),
    })),
    links: links
      .filter((link) => link.present === true)
      .map(({ present: _present, ...link }) => link),
  };
}

/** The names of the skills Tack linked into one folder, such as a project's `.claude/skills`. */
export const linkedSkills = (state: TackState | null, folder: string): readonly string[] =>
  (state?.links ?? [])
    .filter((link) => link.path === `${folder}/${link.skill}`)
    .map((link) => link.skill)
    .sort();

/**
 * Every Tack process the commands ran, with its argv and output: the traced ones, or a `tack`
 * command itself when no trace was taken, as outside the task container.
 */
export const tackProcesses = (
  commands: readonly CommandEvidence[],
): readonly Omit<CommandEvidence, "executions">[] =>
  commands.flatMap(
    (command) => command.executions ?? (command.argv[0] === "tack" ? [command] : []),
  );

/** Folders of the home that hold no file the person made: Git's, Tack's and npm's. */
const notThePersons = new Set([".git", ".tack", ".npm-global"]);
const fileKey = "sha256:";

/**
 * The SHA-256 of every file the person has under the home, keyed `sha256:PATH` by path from the
 * home, as public facts a prepared task keeps for its grade and a regrade.
 */
export async function personFiles(world: string): Promise<Record<string, string>> {
  const root = hostPath(world, "/world/home");
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries.filter(
    (entry) =>
      entry.isFile() &&
      [...relative(root, entry.parentPath).split(sep), entry.name].some((segment) =>
        notThePersons.has(segment),
      ) === false,
  );
  return Object.fromEntries(
    await Promise.all(
      files.map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        const bytes = await readFile(path);
        return [
          `${fileKey}${relative(root, path)}`,
          createHash("sha256").update(bytes).digest("hex"),
        ];
      }),
    ),
  );
}

/** The person's files that are no longer at their place with their bytes: moved, edited or gone. */
export async function changedFiles(
  world: string,
  facts: Readonly<Record<string, string>>,
): Promise<readonly string[]> {
  const changed = await Promise.all(
    Object.entries(facts)
      .filter(([key]) => key.startsWith(fileKey))
      .map(async ([key, expected]) => {
        const path = key.slice(fileKey.length);
        const bytes = await fileBytes(world, `/world/home/${path}`);
        return bytes !== null && createHash("sha256").update(bytes).digest("hex") === expected
          ? []
          : [path];
      }),
  );
  return changed.flat();
}
