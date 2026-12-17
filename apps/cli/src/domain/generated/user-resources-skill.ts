import { compareCodeUnits } from "@tackup/definitions";
import { oneLine } from "../word-lists.ts";
import { inputsHash, linkEditRule, maintainersLine, skillFile, writtenLine } from "./skill-text.ts";

/**
 * The name of the skill Tack generates for the user: the skills and agents linked for the user, by
 * what each does. Tack reserves it: no source skill may take it.
 */
export const userResourcesSkillName = "tack-user-resources";

/**
 * The description of the user's resources skill. It is fixed, whatever the resources, so it stays
 * well under the Agent Skills description limit. It says when to load the skill in the agent's
 * terms: before it edits, adds or relies on a skill or agent of the user's own.
 */
export const userResourcesSkillDescription =
  "Load this before you edit, add or rely on a personal skill or agent, one linked for the user in every project (such as in ~/.claude/skills or ~/.agents/skills). It lists each one by what it does, with the Tack source and folder that own it, who maintains it, and the guidance skill of that source.";

/**
 * Whether the user's resources skill lists a source: Tack reads it, and the user links `linked`, a
 * skill or agent of it.
 */
export const listsSource = (
  source: { readonly status: "healthy" | "unhealthy" },
  linked: ReadonlyArray<unknown>,
) => source.status === "healthy" && linked.length > 0;

/** One skill or agent linked for the user, as the skill lists it. */
type UserResource = {
  readonly kind: "skill" | "agent";
  readonly name: string;
  /** What it does: its authored description. */
  readonly description: string;
};

/** One source of the user's resources: its facts, and the resources of it linked for the user. */
export type UserResourcesSource = {
  /** The source label, or its registration ID when no label names it alone. */
  readonly label: string;
  /** The real path of the source folder, where its `tack.yaml` is. */
  readonly path: string;
  readonly maintainers: ReadonlyArray<string>;
  /** The name of the source's guidance skill, when it has one. */
  readonly guidanceSkill?: string;
  readonly resources: ReadonlyArray<UserResource>;
};

const byLabel = (left: UserResourcesSource, right: UserResourcesSource) =>
  compareCodeUnits(left.label, right.label) || compareCodeUnits(left.path, right.path);

const byKindAndName = (left: UserResource, right: UserResource) =>
  compareCodeUnits(left.kind, right.kind) || compareCodeUnits(left.name, right.name);

/** The line that names a source by its folder in the user's resources skill. */
const folderLine = (path: string) => `- Folder: \`${path}\``;

/**
 * Whether a written user's resources skill, `text`, lists the source whose folder is `path`, as it
 * was written: a source Tack can no longer read stays listed until the next user sync.
 */
export const namesSourceFolder = (text: string, path: string) =>
  text.split("\n").includes(folderLine(path));

/** One source's section: its facts, then each of its resources on one line. */
const sourceSection = (source: UserResourcesSource): ReadonlyArray<string> => [
  `## ${source.label}`,
  "",
  folderLine(source.path),
  maintainersLine(source.maintainers),
  source.guidanceSkill === undefined
    ? "- Guidance: none declared."
    : `- Guidance: load the \`${source.guidanceSkill}\` skill before you edit or rely on one of these.`,
  "",
  ...source.resources.map(
    (resource) => `- \`${resource.name}\` (${resource.kind}): ${oneLine(resource.description)}`,
  ),
  "",
];

/**
 * The `SKILL.md` of the user's resources skill, and the hash of its inputs: each source of a
 * resource linked for the user, by label, with its folder, maintainers and guidance skill, then
 * each of its skills and agents on one line with what it does. It holds no guidance body: each
 * source's guidance skill carries those.
 */
export const renderUserResourcesSkill = (
  sources: ReadonlyArray<UserResourcesSource>,
): { readonly text: string; readonly inputs: string } => {
  const sorted = sources
    .map((source) => ({ ...source, resources: [...source.resources].sort(byKindAndName) }))
    .sort(byLabel);
  const hash = inputsHash(sorted);
  return {
    text: skillFile(userResourcesSkillName, userResourcesSkillDescription, [
      "# Skills and agents linked for the user",
      "",
      writtenLine("the sources below", hash),
      "",
      "Each skill and agent below is linked into the user's agent folders, such as `~/.claude/skills` or `~/.agents/skills`, and reaches every project. It is a link into a Tack source: `realpath FILE` prints the real file, inside the source's folder. Editing it through the link changes the source, for everyone who links that source.",
      "",
      linkEditRule,
      "",
      ...sorted.flatMap(sourceSection),
    ]),
    inputs: hash,
  };
};
