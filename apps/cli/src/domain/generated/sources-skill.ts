import type { Namespace } from "../choices/choice-schema.ts";
import { sha256, compareCodeUnits } from "@tackup/definitions";
import { byteLength, inlinesGuidance, type Guidance } from "../sources/source-guidance.ts";

/**
 * The registration ID of the skills Tack generates. No source has it: it marks the managed links
 * to a generated skill, whose folder is in Tack's state directory, never in a source.
 */
export const generatedSkillRegistrationId = "5c0f2a1e-7d3b-4e8a-9b6c-2f4d8e1a3c57";

/** The name of the sources skill of a project. Tack reserves it: no source skill may take it. */
export const projectSourcesSkillName = "tack-sources";

/** The name of the sources skill linked for the user. Tack reserves it too. */
export const userSourcesSkillName = "tack-user-sources";

/** The names Tack reserves for the skills it generates. */
export const reservedSkillNames: ReadonlyArray<string> = [
  ...new Set([projectSourcesSkillName, userSourcesSkillName]),
];

/** The name of the sources skill a namespace links. */
export const sourcesSkillName = (namespace: Namespace) =>
  namespace._tag === "project" ? projectSourcesSkillName : userSourcesSkillName;

/**
 * The address of a namespace's sources skill. A namespace that holds an exclude of it gets none,
 * which keeps a hand-made folder of that name in its place.
 */
export const sourcesSkillAddress = (namespace: Namespace) =>
  ({
    kind: "skill",
    name: sourcesSkillName(namespace),
    sourceRegistrationId: generatedSkillRegistrationId,
  }) as const;

/**
 * The description of a namespace's sources skill. It is fixed, whatever the sources, so it stays
 * well under the 1,024 characters that the Agent Skills format allows. It opens with when to load
 * the skill, together with the other namespace's one: before an agent reads, follows, edits or adds
 * a linked resource, and alongside it, since a source's guidance can change how to apply the
 * resource even when another skill matches the request better. An agent cannot tell which of the
 * two lists a resource's source, so it reads both. The project's one names the docs mounts that a plain file search misses,
 * while an extension mounts any.
 */
export const sourcesSkillDescription = (namespace: Namespace, withoutMounts = false) =>
  namespace._tag === "project"
    ? withoutMounts
      ? "Read this skill and tack-user-sources before you read, follow, edit or add any skill, command or agent definition, and read both alongside that skill: each in this project's agent folders (such as .claude/skills or .agents/skills) or the user's is a link into a Tack source whose guidance can change how to apply it, such as which source wins when two disagree. Lists the Tack sources this project links - what each holds, where it lives, who maintains it and its guidance."
      : "Read this skill and tack-user-sources before you read, follow, edit or add any skill, command, agent definition or doc, and read both alongside that skill: each in this project's agent folders (such as .claude/skills or .agents/skills), the user's or .tack/docs is a link into a Tack source whose guidance can change how to apply it, such as which source wins when two disagree. Lists the Tack sources this project links - what each holds, where it lives, who maintains it and its guidance. The docs in .tack/docs are symbolic links that find -type f, grep -r and git ls-files do not enter; this skill names each one."
    : "Read this skill and, when the project has one, tack-sources before you read, follow, edit or add any skill, command, agent definition or personal preference, and read both alongside that skill: each linked for the user (such as in ~/.claude/skills or ~/.agents/skills) or the project is a link into a Tack source whose guidance can change how to apply it, such as which source wins when two disagree. Lists the Tack sources linked for the user in every project - what each holds, where it lives, who maintains it and its guidance.";

/** The UTF-8 bytes the body of a sources skill keeps to, past which it shows less of each source. */
export const sourcesSkillBodyLimit = 8192;

/** What a sources skill shows about one source. */
export type SourcesSkillSource = {
  /** The source label, or its registration ID when no label names it unambiguously. */
  readonly label: string;
  readonly description?: string;
  /** The real path of the source folder, where its `tack.yaml` is. */
  readonly path: string;
  readonly maintainers: ReadonlyArray<string>;
  readonly guidance?: Guidance;
  /** The docs mounts of the source in a project: each name, and its path from the project root. */
  readonly docs?: ReadonlyArray<{ readonly name: string; readonly path: string }>;
};

/** Everything a sources skill is rendered from: one namespace and the sources it links. */
export type SourcesSkillInputs = {
  readonly namespace: Namespace;
  readonly sources: ReadonlyArray<SourcesSkillSource>;
  /** Present while no enabled extension mounts folders, so the text says nothing of mounts. */
  readonly withoutMounts?: true;
};

/**
 * How much of one source the body shows, from most to least: all of it, its guidance bodies by
 * reference, one line with its `when` lines, or one bare line.
 */
const details = ["full", "guidance-by-reference", "compact", "line"] as const;
type Detail = (typeof details)[number];

const declarationOf = (source: SourcesSkillSource) => `${source.path}/tack.yaml`;

/** One line of text: any run of white space, line breaks included, becomes one space. */
const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");

/** `text` as a Markdown block quote, so the author's headings stay inside the source's section. */
const quoted = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((line) => (line.trim() === "" ? ">" : `> ${line}`))
    .join("\n");

/**
 * The standard Guidance block of one source: each entry's `when` in bold, then its body as a quote,
 * in declaration order. When the bodies are too long to inline, every `when` stays and the block
 * points to the `tack.yaml` for the bodies.
 */
const guidanceBlock = (source: SourcesSkillSource, detail: Detail): ReadonlyArray<string> => {
  const { guidance } = source;
  if (guidance === undefined)
    return ["#### Guidance", "", "None: the source declares no guidance.", ""];
  const inline = detail === "full" && inlinesGuidance(guidance);
  return [
    "#### Guidance",
    "",
    inline
      ? "The source's authors wrote this guidance. Follow each entry when it applies:"
      : `The source's authors wrote this guidance. Its bodies are too long to show here: read each one in \`guidance\` of \`${declarationOf(source)}\` when it applies.`,
    "",
    ...guidance.flatMap((entry) => [
      `**${oneLine(entry.when)}**`,
      "",
      ...(inline ? [quoted(entry.body), ""] : []),
    ]),
  ];
};

const docsMounts = (source: SourcesSkillSource) =>
  source.docs === undefined || source.docs.length === 0
    ? undefined
    : source.docs.map((mount) => `\`${mount.name}\` at \`${mount.path}\``).join(", ");

/** One source and how much of it the body shows. */
type Shown = { readonly source: SourcesSkillSource; readonly detail: Detail };

/** The one line of a source that shows less than its section: its label, path and docs mounts. */
const headLine = (source: SourcesSkillSource) => {
  const mounts = docsMounts(source);
  return `- **${source.label}**: \`${source.path}\`.${mounts === undefined ? "" : ` Docs mounts: ${mounts}.`}`;
};

const sectionWithHeading = ({ source, detail }: Shown): ReadonlyArray<string> => {
  const mounts = docsMounts(source);
  return [
    `### ${source.label}`,
    "",
    source.description === undefined
      ? "No description: read the files at its path to learn what it holds."
      : oneLine(source.description),
    "",
    `- Path: \`${source.path}\``,
    `- Maintainers: ${source.maintainers.length === 0 ? "none listed" : source.maintainers.join(", ")}`,
    ...(mounts === undefined ? [] : [`- Docs mounts: ${mounts}`]),
    "",
    ...guidanceBlock(source, detail),
  ];
};

const sections = {
  full: sectionWithHeading,
  "guidance-by-reference": sectionWithHeading,
  compact: ({ source }) =>
    source.guidance === undefined
      ? [`${headLine(source)} Guidance: none.`]
      : [
          `${headLine(source)} Guidance: read each body in \`guidance\` of its \`tack.yaml\` when it applies:`,
          ...source.guidance.map((entry) => `  - ${oneLine(entry.when)}`),
        ],
  line: ({ source }) => [
    `${headLine(source)} Guidance: ${source.guidance === undefined ? "none" : "read `guidance` in its `tack.yaml`"}.`,
  ],
} satisfies Record<Detail, (shown: Shown) => ReadonlyArray<string>>;

const sourceSection = (shown: Shown) => sections[shown.detail](shown);

/** The hash of everything a sources skill is rendered from, as 16 hexadecimal characters. */
const inputsHash = (inputs: SourcesSkillInputs) => sha256(JSON.stringify(inputs)).slice(0, 16);

/** What an agent does before it reads, uses, edits or adds a linked resource. */
const steps = [
  "1. Find its source: `realpath FILE` prints the real file, inside one of the paths below. For a new one, choose the source that should hold it from the descriptions below.",
  "2. Read that source's guidance below and follow each entry that applies.",
  "3. To change the file, edit the real file in the source. Never replace a link with a copy. To add one, write it in the source: the `manage-tack-sources` skill says how to declare and link it.",
];

const projectIntro = [
  "The skills, commands and agent definitions in this project's agent folders and its docs mounts are links into these sources. Editing a file through a link changes the source, not this repository, and reaches everyone who links that source. Before you read, use, edit or add a skill, command, agent definition or doc:",
  "",
  ...steps,
  "",
  "Each docs mount is a symbolic link to a folder of its source, in a folder named after the source's registration ID: `find -type f`, `grep -r` and `git ls-files` do not enter it. Each source below names its mounts. List one with `find -L MOUNT -type f`, and search the real folder that `realpath MOUNT` prints.",
  "",
  "The skills, commands and agent definitions linked for the user come from the sources of the `tack-user-sources` skill.",
];

const projectIntroWithoutMounts = [
  "The skills, commands and agent definitions in this project's agent folders are links into these sources. Editing a file through a link changes the source, not this repository, and reaches everyone who links that source. Before you read, use, edit or add a skill, command or agent definition:",
  "",
  ...steps,
  "",
  "The skills, commands and agent definitions linked for the user come from the sources of the `tack-user-sources` skill.",
];

const userIntro = [
  "The skills, commands and agent definitions in the user's agent folders are links into these sources, and reach every project. Editing a file through a link changes the source and reaches everyone who links that source. Before you read, use, edit or add a skill, command or agent definition:",
  "",
  ...steps,
];

const bodyOf = (inputs: SourcesSkillInputs, shown: ReadonlyArray<Shown>) =>
  [
    inputs.namespace._tag === "project"
      ? `# Tack sources of project ${inputs.namespace.projectName}`
      : "# Tack sources linked for the user",
    "",
    `Tack wrote this skill at the last \`tack sync\`, from the \`tack.yaml\` of each source below. Do not edit it: the next sync rewrites it. Inputs: \`${inputsHash(inputs)}\`.`,
    "",
    ...(inputs.namespace._tag === "user"
      ? userIntro
      : inputs.withoutMounts === true
        ? projectIntroWithoutMounts
        : projectIntro),
    "",
    "## Sources",
    "",
    ...shown.flatMap(sourceSection),
  ]
    .join("\n")
    .trimEnd()
    .concat("\n");

/**
 * The body that fits {@link sourcesSkillBodyLimit}, showing less of one source at a time: each
 * step takes every source down to the next detail, the largest section first and, among equal
 * ones, the last source first, until the body fits. When one bare line per source still passes
 * the limit, that is the body.
 */
const fittingBody = (inputs: SourcesSkillInputs) => {
  const fits = (body: string) => byteLength(body) <= sourcesSkillBodyLimit;
  let shown: ReadonlyArray<Shown> = inputs.sources.map((source) => ({ source, detail: "full" }));
  let body = bodyOf(inputs, shown);
  for (const detail of details.slice(1)) {
    const largestFirst = shown
      .map((entry, index) => ({ index, size: byteLength(sourceSection(entry).join("\n")) }))
      .sort((left, right) => right.size - left.size || right.index - left.index);
    for (const { index } of largestFirst) {
      if (fits(body)) return body;
      shown = shown.map((entry, at) => (at === index ? { ...entry, detail } : entry));
      body = bodyOf(inputs, shown);
    }
  }
  return body;
};

/**
 * The `SKILL.md` of a namespace's sources skill, and the hash of its inputs: a fixed frontmatter,
 * then each source by label with its description, path, maintainers, docs mounts and guidance. It
 * records the hash of its inputs, so the same inputs always render the same text. When the body
 * passes {@link sourcesSkillBodyLimit} it shows less of its largest sources first: their guidance
 * bodies by reference to the `tack.yaml`, then one line with their `when` lines, then one line.
 */
export const renderSourcesSkill = (
  inputs: SourcesSkillInputs,
): { readonly text: string; readonly inputs: string } => {
  const sorted = {
    namespace: inputs.namespace,
    sources: [...inputs.sources].sort(
      (left, right) =>
        compareCodeUnits(left.label, right.label) || compareCodeUnits(left.path, right.path),
    ),
    ...(inputs.withoutMounts === undefined ? {} : { withoutMounts: inputs.withoutMounts }),
  };
  return {
    text: [
      "---",
      `name: ${sourcesSkillName(inputs.namespace)}`,
      `description: ${JSON.stringify(sourcesSkillDescription(inputs.namespace, inputs.withoutMounts))}`,
      "---",
      "",
      fittingBody(sorted),
    ].join("\n"),
    inputs: inputsHash(sorted),
  };
};
