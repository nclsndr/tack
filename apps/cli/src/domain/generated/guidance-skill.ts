import { Schema } from "effect";
import { SkillNameSchema, agentSkillLimits } from "../sources/catalog-schema.ts";
import { inlinesGuidance, type Guidance } from "../sources/source-guidance.ts";
import { usableLabelOf, type SourceWarning } from "../sources/source-inspection.ts";
import type { SourceDeclaration } from "../sources/source-schema.ts";
import { portableNameMaxLength } from "@tackup/definitions";
import {
  capped,
  inputsHash,
  linkEditRule,
  maintainersLine,
  oneLine,
  skillFile,
  writtenLine,
} from "./skill-text.ts";

/** What decides whether a source gets a guidance skill, and its name. */
export type GuidedSource = {
  readonly label?: string;
  readonly labelOrigin?: string;
  readonly guidance?: Guidance;
};

/**
 * What Tack appends to a source's label to name the source's guidance skill. A source skill rarely
 * ends with it, so the name of a guidance skill seldom takes one an author chose.
 */
export const guidanceSkillSuffix = "-guidance-tk";

/**
 * The guidance skill Tack generates for one source, if it gets one: its name, `<label>-guidance-tk`,
 * the label and the guidance. A source gets one only when it declares guidance, a label names it
 * alone and that name is a valid skill name.
 */
export const guidanceSkillOf = (source: GuidedSource) => {
  const label = usableLabelOf(source);
  if (source.guidance === undefined || label === undefined) return undefined;
  const name = guidanceSkillName(label);
  return Schema.is(SkillNameSchema)(name) ? { name, label, guidance: source.guidance } : undefined;
};

/** The name of the guidance skill of the source labelled `label`, valid or not. */
export const guidanceSkillName = (label: string) => `${label}${guidanceSkillSuffix}`;

/**
 * The heads-up about a declaration whose guidance gets no guidance skill, as its name with
 * {@link guidanceSkillSuffix} would be no valid skill name: past the length a skill name takes, since a source name
 * holds only characters a skill name takes. It leaves the source healthy.
 */
export const guidanceSkillWarnings = (
  declaration: Pick<SourceDeclaration, "name" | "guidance">,
): ReadonlyArray<SourceWarning> => {
  if (
    declaration.guidance === undefined ||
    guidanceSkillOf({ label: declaration.name, guidance: declaration.guidance }) !== undefined
  )
    return [];
  const name = guidanceSkillName(declaration.name);
  return [
    {
      code: "source-guidance-name-long",
      field: "name",
      message: `The guidance skill of this source would be named ${name}, ${name.length} characters, over the ${portableNameMaxLength} a skill name takes, so Tack generates none and agents never see this guidance. Shorten the name.`,
    },
  ];
};

/** What a guidance skill shows about its source. */
export type GuidanceSkillSource = {
  /** The label that names the source alone. */
  readonly label: string;
  readonly description?: string;
  /** The real path of the source folder, where its `tack.yaml` is. */
  readonly path: string;
  readonly maintainers: ReadonlyArray<string>;
  readonly guidance: Guidance;
  /** The docs mounts of the source in a project: each name, and its path from the project root. */
  readonly docs?: ReadonlyArray<{ readonly name: string; readonly path: string }>;
  /** The name of every skill of the source in the catalog, in the order of its `tack.yaml`. */
  readonly skills: ReadonlyArray<string>;
  /** The name of every agent of the source in the catalog, in the order of its `tack.yaml`. */
  readonly agents: ReadonlyArray<string>;
};

/** Everything a guidance skill is rendered from: its name and its source. */
export type GuidanceSkillInputs = {
  readonly name: string;
  readonly source: GuidanceSkillSource;
};

/** `text` as a Markdown block quote, so the author's headings stay inside the source's section. */
const quoted = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((line) => (line.trim() === "" ? ">" : `> ${line}`))
    .join("\n");

/**
 * The Guidance section: each entry's `when` in bold, then its body as a quote, in declaration
 * order. When the bodies are too long to inline, every `when` stays and the section points to the
 * `tack.yaml` for the bodies.
 */
const guidanceSection = (source: GuidanceSkillSource): ReadonlyArray<string> => {
  const inline = inlinesGuidance(source.guidance);
  return [
    "## Guidance",
    "",
    inline
      ? "The source's authors wrote this guidance. Follow each entry when it applies:"
      : `The source's authors wrote this guidance. Its bodies are too long to show here: read each one in \`guidance\` of \`${source.path}/tack.yaml\` when it applies.`,
    "",
    ...source.guidance.flatMap((entry) => [
      `**${oneLine(entry.when)}**`,
      "",
      ...(inline ? [quoted(entry.body), ""] : []),
    ]),
  ];
};

/** The source's docs mounts in a project; none for the user, or without the docs extension. */
const docsMountsOf = (source: GuidanceSkillSource) => source.docs ?? [];

/** The source's own facts: its description, path, maintainers and docs mounts. */
const sourceFacts = (source: GuidanceSkillSource): ReadonlyArray<string> => {
  const mounts = docsMountsOf(source);
  return [
    source.description === undefined
      ? "No description: read the files at its path to learn what it holds."
      : oneLine(source.description),
    "",
    `- Path: \`${source.path}\``,
    maintainersLine(source.maintainers),
    ...(mounts.length === 0
      ? []
      : [
          `- Docs mounts: ${mounts.map((mount) => `\`${mount.name}\` at \`${mount.path}\``).join(", ")}`,
          "",
          "Each docs mount is a symbolic link to a folder of this source: `find -type f`, `grep -r` and `git ls-files` do not enter it. List one with `find -L MOUNT -type f`, and search the real folder that `realpath MOUNT` prints.",
        ]),
    "",
  ];
};

/** `names` in code spans, or `none`. */
const namesLine = (names: ReadonlyArray<string>) =>
  names.length === 0 ? "none" : names.map((name) => `\`${name}\``).join(", ");

/**
 * The Skills and agents section: every skill and agent of the source, in the order of its
 * `tack.yaml`, which the description names only within {@link skillNamesBudget}.
 */
const resourcesSection = (source: GuidanceSkillSource): ReadonlyArray<string> => [
  "## Skills and agents",
  "",
  "Every skill and agent of this source, in the order of its `tack.yaml`:",
  "",
  `- Skills: ${namesLine(source.skills)}`,
  `- Agents: ${namesLine(source.agents)}`,
  "",
];

/**
 * How an agent finds out about every other source behind a link, through the `tack` CLI, and how
 * it changes a linked file.
 */
const otherSources = [
  "## Other sources",
  "",
  "Every skill, agent and doc that Tack links is a link into a Tack source. Editing a file through its link changes the source, for everyone who links it. To learn about another one:",
  "",
  "- `realpath FILE` prints the real file, inside the folder of its source.",
  "- `tack source` lists every registered source by label, folder and maintainers; `tack source --json` adds each one's `description` and `guidance`.",
  "- `tack catalog --details` lists every resource with its source and the declaration that found it.",
  `- A source with guidance has its own \`LABEL${guidanceSkillSuffix}\` skill, such as this one.`,
  "- The `tack-user-resources` skill, when it is linked, lists the skills and agents linked for the user, by what each does.",
  "",
  linkEditRule,
];

/** A `when` line as the clause of a sentence: no final period, and a lowercase first word. */
const whenClause = (when: string) => {
  const line = oneLine(when).replace(/\.$/u, "");
  // An acronym such as API keeps its case: only a capital before a lowercase letter goes down.
  return line.replace(/^\p{Lu}(?=\p{Ll})/u, (first) => first.toLowerCase());
};

/**
 * The most characters the skill names of a guidance skill's description take, separators and the
 * closing `and N more` included. It keeps room under the description limit for the `when` lines,
 * which say when the guidance applies.
 */
export const skillNamesBudget = 300;

/**
 * `names` as one list within {@link skillNamesBudget}: all of them, `a, b and c`, when they fit,
 * else as many of the first as fit with the count of the rest, `a, b and 4 more`. The first name
 * stays, as a skill name is far shorter than the budget.
 */
const namesWithinBudget = (names: readonly [string, ...ReadonlyArray<string>]) =>
  names
    .map((_, rest) =>
      rest === 0
        ? // A skill name holds no comma, so the last one marks the last name.
          names.join(", ").replace(/, (?=[^,]*$)/u, " and ")
        : `${names.slice(0, names.length - rest).join(", ")} and ${rest} more`,
    )
    // From the fewest names kept to the most, the last list that fits wins.
    .reduceRight((chosen, list) => (list.length <= skillNamesBudget ? list : chosen));

/** The fewest characters of a source's description that a cut keeps; with less room, it is left out. */
const shortestDescriptionCut = 20;

/**
 * The description of a source's guidance skill, one sentence per part, in the order an agent needs
 * them: the source's skills by name, within {@link skillNamesBudget}; the moment to load it, before
 * an edit of the source, and each `when` line of its guidance; then the source's own description.
 * It keeps to the description limit of the Agent Skills format: past it, the source's description
 * is cut first, and left out when too little of it would stay, so the `when` lines stay, and only
 * `when` lines too long on their own lose their end.
 */
const guidanceSkillDescription = (source: GuidanceSkillSource) => {
  const limit = agentSkillLimits.description;
  const [first, ...others] = source.skills;
  const opening =
    first === undefined
      ? `Tack source ${source.label}.`
      : `Tack source ${source.label}: ${others.length === 0 ? "skill" : "skills"} ${namesWithinBudget([first, ...others])}.`;
  const load = `Load this skill before you create or edit a skill or any other file of this source, and ${source.guidance.map((entry) => whenClause(entry.when)).join("; ")}.`;
  // The characters left for the source's description: the limit less the other two parts and the
  // space after each.
  const room = limit - opening.length - load.length - 2;
  const own = source.description === undefined ? undefined : oneLine(source.description);
  const description =
    own === undefined || (own.length > room && room < shortestDescriptionCut)
      ? []
      : [capped(own, room)];
  return capped([opening, load, ...description].join(" "), limit);
};

/**
 * The `SKILL.md` of a source's guidance skill, its description and the hash of its inputs: the
 * source's facts, its skills and agents, and its guidance, then how to find out about every other
 * source through the `tack` CLI. It records the hash, so the same inputs always render the same text.
 */
export const renderGuidanceSkill = (
  inputs: GuidanceSkillInputs,
): { readonly text: string; readonly description: string; readonly inputs: string } => {
  const hash = inputsHash(inputs);
  const description = guidanceSkillDescription(inputs.source);
  return {
    description,
    text: skillFile(inputs.name, description, [
      `# Guidance of the Tack source ${inputs.source.label}`,
      "",
      writtenLine("the `tack.yaml` of this source", hash),
      "",
      ...sourceFacts(inputs.source),
      ...resourcesSection(inputs.source),
      ...guidanceSection(inputs.source),
      ...otherSources,
    ]),
    inputs: hash,
  };
};
