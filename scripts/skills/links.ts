import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/* The links that give the coding agents this repository's own skills. */

/** The agent folders a checkout links its skills into. */
export const skillFolders = [".claude", ".cursor", ".agents", ".opencode"].map((agent) =>
  join(agent, "skills"),
);

/** A skill folder and the name agents see. */
type Skill = { readonly name: string; readonly path: string };

const statsOf = (path: string) => lstatSync(path, { throwIfNoEntry: false });

const linkTarget = (path: string) => resolve(dirname(path), readlinkSync(path));

const isInside = (path: string, folder: string) =>
  path === resolve(folder) || path.startsWith(`${resolve(folder)}${sep}`);

const visibleEntries = (folder: string) =>
  readdirSync(folder, { withFileTypes: true }).filter(({ name }) => name.startsWith(".") === false);

/** The skills under a folder at any depth, sorted by name; two with one name are refused. */
export const collectSkills = (folder: string): ReadonlyArray<Skill> => {
  if (existsSync(folder) === false) throw new Error(`Missing skill source directory: ${folder}`);
  const found = (directory: string): ReadonlyArray<Skill> =>
    visibleEntries(directory)
      .filter((entry) => entry.isDirectory())
      .flatMap(({ name }) => {
        const path = join(directory, name);
        return existsSync(join(path, "SKILL.md")) ? [{ name, path }] : found(path);
      });
  const skills = [...found(folder)].sort((left, right) => left.name.localeCompare(right.name));
  skills.forEach(({ name, path }, index) => {
    const next = skills[index + 1];
    if (next?.name === name)
      throw new Error(`Duplicate skill name "${name}": ${path} and ${next.path}`);
  });
  return skills;
};

/** What linking one agent folder changed. */
export type LinkCounts = {
  readonly created: number;
  readonly updated: number;
  readonly skipped: number;
  readonly pruned: number;
};

/** Replaces a symlink where the agent folder must be; refuses any other non-directory. */
const ensureRealFolder = (folder: string): void => {
  const stats = statsOf(folder);
  if (stats?.isSymbolicLink() === true) unlinkSync(folder);
  else if (stats !== undefined && stats.isDirectory() === false)
    throw new Error(`Expected a directory at ${folder}`);
  mkdirSync(folder, { recursive: true });
};

/** Removes the links into `source` that no skill in `kept` explains. */
const pruneLinks = (folder: string, source: string, kept: ReadonlySet<string>): number =>
  visibleEntries(folder)
    .filter((entry) => kept.has(entry.name) === false && entry.isSymbolicLink())
    .map(({ name }) => join(folder, name))
    .filter((path) => isInside(linkTarget(path), source))
    .reduce((removed, path) => {
      unlinkSync(path);
      return removed + 1;
    }, 0);

const linkSkill = (folder: string, { name, path }: Skill): "created" | "updated" | "skipped" => {
  const link = join(folder, name);
  const stats = statsOf(link);
  if (stats !== undefined && stats.isSymbolicLink() === false)
    throw new Error(`Refusing to replace non-symlink: ${link}`);
  if (stats !== undefined && linkTarget(link) === resolve(path)) return "skipped";
  if (stats !== undefined) unlinkSync(link);
  symlinkSync(relative(folder, path), link);
  return stats === undefined ? "created" : "updated";
};

/**
 * Links every skill of `source` into one agent folder, and removes the links to skills that are
 * gone. Links that point elsewhere and files that are not links stay as they are.
 */
export const linkSkills = (
  folder: string,
  source: string,
  skills: ReadonlyArray<Skill>,
): LinkCounts => {
  ensureRealFolder(folder);
  const pruned = pruneLinks(folder, source, new Set(skills.map(({ name }) => name)));
  return skills.reduce<LinkCounts>(
    (counts, skill) => {
      const result = linkSkill(folder, skill);
      return { ...counts, [result]: counts[result] + 1 };
    },
    { created: 0, updated: 0, skipped: 0, pruned },
  );
};

/** Removes the links into `source` from one agent folder, and returns how many there were. */
export const unlinkSkills = (folder: string, source: string): number => {
  const stats = statsOf(folder);
  if (stats === undefined) return 0;
  if (stats.isDirectory() === false) throw new Error(`Expected a directory at ${folder}`);
  return pruneLinks(folder, source, new Set());
};
