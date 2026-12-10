import { Schema } from "effect";
import { SkillNameSchema, agentSkillLimits } from "../sources/catalog-schema.ts";
import { inlinesGuidance, type Guidance } from "../sources/source-guidance.ts";
import { usableLabelOf } from "../sources/source-inspection.ts";
import { capped, inputsHash, linkEditRule, oneLine, skillFile, writtenLine } from "./skill-text.ts";

/** What decides whether a source gets a guidance skill, and its name. */
export type GuidedSource = {
  readonly label?: string;
  readonly labelOrigin?: string;
  readonly guidance?: Guidance;
};

/**
 * The guidance skill Tack generates for one source, if it gets one: its name, `<label>-guidance`,
 * the label and the guidance. A source gets one only when it declares guidance, a label names it
 * alone and that name is a valid skill name.
 */
export const guidanceSkillOf = (source: GuidedSource) => {
  const label = usableLabelOf(source);
  if (source.guidance === undefined || label === undefined) return undefined;
  const name = `${label}-guidance`;
  return Schema.is(SkillNameSchema)(name) ? { name, label, guidance: source.guidance } : undefined;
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

/** The source's own facts: its description, path, maintainers and docs mounts. */
const sourceFacts = (source: GuidanceSkillSource): ReadonlyArray<string> => {
  const mounts =
    source.docs === undefined || source.docs.length === 0
      ? undefined
      : source.docs.map((mount) => `\`${mount.name}\` at \`${mount.path}\``).join(", ");
  return [
    source.description === undefined
      ? "No description: read the files at its path to learn what it holds."
      : oneLine(source.description),
    "",
    `- Path: \`${source.path}\``,
    `- Maintainers: ${source.maintainers.length === 0 ? "none listed" : source.maintainers.join(", ")}`,
    ...(mounts === undefined
      ? []
      : [
          `- Docs mounts: ${mounts}`,
          "",
          "Each docs mount is a symbolic link to a folder of this source: `find -type f`, `grep -r` and `git ls-files` do not enter it. List one with `find -L MOUNT -type f`, and search the real folder that `realpath MOUNT` prints.",
        ]),
    "",
  ];
};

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
  "- A source with guidance has its own `LABEL-guidance` skill, such as this one.",
  "- The `tack-user-resources` skill lists the skills and agents linked for the user, by what each does.",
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
 * The description of a source's guidance skill: the source by label, the kinds linked from it, its
 * own description, then each `when` line of its guidance, so an agent loads the skill at the
 * moment the guidance applies. It names docs only where the source has docs mounts, which only the
 * docs extension makes. It keeps to the description limit of the Agent Skills format: past it, the
 * source's description is cut first, so the `when` lines stay, and only `when` lines too long on
 * their own lose their end.
 */
export const guidanceSkillDescription = (source: GuidanceSkillSource) => {
  const limit = agentSkillLimits.description;
  const linked =
    source.docs === undefined || source.docs.length === 0
      ? "skills and agents"
      : "skills, agents and docs";
  const opening = `Guidance of the Tack source ${source.label}, behind the ${linked} linked from it:`;
  const load = `Load it ${source.guidance.map((entry) => whenClause(entry.when)).join("; ")}.`;
  // The characters left for the source's description, between two spaces.
  const room = limit - opening.length - load.length - 2;
  const description =
    source.description === undefined || room < 1 ? [] : [capped(oneLine(source.description), room)];
  return capped([opening, ...description, load].join(" "), limit);
};

/**
 * The `SKILL.md` of a source's guidance skill, and the hash of its inputs: the source's facts and
 * guidance, then how to find out about every other source through the `tack` CLI. It records the
 * hash, so the same inputs always render the same text.
 */
export const renderGuidanceSkill = (
  inputs: GuidanceSkillInputs,
): { readonly text: string; readonly inputs: string } => {
  const hash = inputsHash(inputs);
  return {
    text: skillFile(inputs.name, guidanceSkillDescription(inputs.source), [
      `# Guidance of the Tack source ${inputs.source.label}`,
      "",
      writtenLine("the `tack.yaml` of this source", hash),
      "",
      ...sourceFacts(inputs.source),
      ...guidanceSection(inputs.source),
      ...otherSources,
    ]),
    inputs: hash,
  };
};
