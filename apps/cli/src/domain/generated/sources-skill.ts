import { Schema } from "effect";
import type { Namespace } from "../choices/choice-schema.ts";
import { sha256, compareCodeUnits } from "@tackup/definitions";
import { SkillNameSchema } from "../sources/catalog-schema.ts";
import { byteLength, inlinesGuidance, type Guidance } from "../sources/source-guidance.ts";
import { usableLabelOf } from "../sources/source-inspection.ts";

/**
 * The registration ID of the skills Tack generates. No source has it: it marks the managed links
 * to a generated skill, whose folder is in Tack's state directory, never in a source.
 */
export const generatedSkillRegistrationId = "5c0f2a1e-7d3b-4e8a-9b6c-2f4d8e1a3c57";

/** The name of the sources skill of a project. Tack reserves it: no source skill may take it. */
export const projectSourcesSkillName = "tack-sources";

/** The name of the sources skill linked for the user. Tack reserves it too. */
export const userSourcesSkillName = "tack-user-sources";

/** What decides whether a source gets a guidance skill, and its name. */
type GuidedSource = {
  readonly label?: string;
  readonly labelOrigin?: string;
  readonly guidance?: Guidance;
};

/**
 * The name of the guidance skill Tack generates for one source: `<label>-guidance`. A source gets
 * one only when it declares guidance, a label names it alone and that name is a valid skill name;
 * the sources skill still lists every other one.
 */
export const guidanceSkillNameOf = (source: GuidedSource) => {
  const label = usableLabelOf(source);
  if (source.guidance === undefined || label === undefined) return undefined;
  const name = `${label}-guidance`;
  return Schema.is(SkillNameSchema)(name) ? name : undefined;
};

/**
 * The names Tack reserves for the skills it generates beside `sources`, each with what Tack
 * generates it for: the two sources skills, and the guidance skill of each source that gets one.
 */
export const reservedSkillNames = (
  sources: ReadonlyArray<GuidedSource>,
): ReadonlyMap<string, string> =>
  new Map([
    [projectSourcesSkillName, "each project"],
    [userSourcesSkillName, "the user"],
    ...sources.flatMap((source) => {
      const name = guidanceSkillNameOf(source);
      return name === undefined
        ? []
        : [[name, `the guidance of the source ${source.label}`] as const];
    }),
  ]);

/** The name of the sources skill a namespace links. */
export const sourcesSkillName = (namespace: Namespace) =>
  namespace._tag === "project" ? projectSourcesSkillName : userSourcesSkillName;

/** The address of a skill Tack generates, by its name. */
export const generatedSkillAddress = (name: string) =>
  ({ kind: "skill", name, sourceRegistrationId: generatedSkillRegistrationId }) as const;

/**
 * The address of a namespace's sources skill. A namespace that holds an exclude of it gets none,
 * which keeps a hand-made folder of that name in its place.
 */
export const sourcesSkillAddress = (namespace: Namespace) =>
  generatedSkillAddress(sourcesSkillName(namespace));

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
      ? "Read this skill and tack-user-sources before you read, follow, edit or add any skill or agent, and read both alongside that skill: each in this project's agent harness folders (such as .claude/skills or .agents/skills) or the user's is a link into a Tack source whose guidance can change how to apply it, such as which source wins when two disagree. Lists the Tack sources this project links - what each holds, where it lives, who maintains it and its guidance."
      : "Read this skill and tack-user-sources before you read, follow, edit or add any skill, agent or doc, and read both alongside that skill: each in this project's agent harness folders (such as .claude/skills or .agents/skills), the user's or .tack/docs is a link into a Tack source whose guidance can change how to apply it, such as which source wins when two disagree. Lists the Tack sources this project links - what each holds, where it lives, who maintains it and its guidance. The docs in .tack/docs are symbolic links that find -type f, grep -r and git ls-files do not enter; this skill names each one."
    : "Read this skill and, when the project has one, tack-sources before you read, follow, edit or add any skill, agent or personal preference, and read both alongside that skill: each linked for the user (such as in ~/.claude/skills or ~/.agents/skills) or the project is a link into a Tack source whose guidance can change how to apply it, such as which source wins when two disagree. Lists the Tack sources linked for the user in every project - what each holds, where it lives, who maintains it and its guidance.";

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
const guidanceBlock = (
  source: SourcesSkillSource,
  detail: Detail,
  heading: string,
): ReadonlyArray<string> => {
  const { guidance } = source;
  if (guidance === undefined) return [heading, "", "None: the source declares no guidance.", ""];
  const inline = detail === "full" && inlinesGuidance(guidance);
  return [
    heading,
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

/**
 * What a source's section says below its heading: its description, path, maintainers, docs mounts
 * and guidance, whose heading is `guidanceHeading`.
 */
const sourceDetails = (
  { source, detail }: Shown,
  guidanceHeading: string,
): ReadonlyArray<string> => {
  const mounts = docsMounts(source);
  return [
    source.description === undefined
      ? "No description: read the files at its path to learn what it holds."
      : oneLine(source.description),
    "",
    `- Path: \`${source.path}\``,
    `- Maintainers: ${source.maintainers.length === 0 ? "none listed" : source.maintainers.join(", ")}`,
    ...(mounts === undefined ? [] : [`- Docs mounts: ${mounts}`]),
    "",
    ...guidanceBlock(source, detail, guidanceHeading),
  ];
};

const sectionWithHeading = (shown: Shown): ReadonlyArray<string> => [
  `### ${shown.source.label}`,
  "",
  ...sourceDetails(shown, "#### Guidance"),
];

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

/** The hash of everything a generated skill is rendered from, as 16 hexadecimal characters. */
const inputsHash = (inputs: SourcesSkillInputs | GuidanceSkillInputs) =>
  sha256(JSON.stringify(inputs)).slice(0, 16);

/** The line that says Tack wrote a skill from `origin`, and the hash of its inputs. */
const writtenLine = (origin: string, hash: string) =>
  `Tack wrote this skill at the last \`tack sync\`, from ${origin}. Do not edit it: the next sync rewrites it. Inputs: \`${hash}\`.`;

/** What an agent does before it reads, uses, edits or adds a linked resource. */
const steps = [
  "1. Find its source: `realpath FILE` prints the real file, inside one of the paths below. For a new one, choose the source that should hold it from the descriptions below.",
  "2. Read that source's guidance below and follow each entry that applies.",
  "3. To change the file, edit the real file in the source. Never replace a link with a copy. To add one, write it in the source: the `manage-tack-sources` skill says how to declare and link it.",
];

const projectIntro = [
  "The skills and agents in this project's agent harness folders and its docs mounts are links into these sources. Editing a file through a link changes the source, not this repository, and reaches everyone who links that source. Before you read, use, edit or add a skill, agent or doc:",
  "",
  ...steps,
  "",
  "Each docs mount is a symbolic link to a folder of its source, in a folder named after the source's label: `find -type f`, `grep -r` and `git ls-files` do not enter it. Each source below names its mounts. List one with `find -L MOUNT -type f`, and search the real folder that `realpath MOUNT` prints.",
  "",
  "The skills and agents linked for the user come from the sources of the `tack-user-sources` skill.",
];

const projectIntroWithoutMounts = [
  "The skills and agents in this project's agent harness folders are links into these sources. Editing a file through a link changes the source, not this repository, and reaches everyone who links that source. Before you read, use, edit or add a skill or agent:",
  "",
  ...steps,
  "",
  "The skills and agents linked for the user come from the sources of the `tack-user-sources` skill.",
];

const userIntro = [
  "The skills and agents in the user's agent harness folders are links into these sources, and reach every project. Editing a file through a link changes the source and reaches everyone who links that source. Before you read, use, edit or add a skill or agent:",
  "",
  ...steps,
];

const bodyOf = (inputs: SourcesSkillInputs, shown: ReadonlyArray<Shown>) =>
  [
    inputs.namespace._tag === "project"
      ? `# Tack sources of project ${inputs.namespace.projectName}`
      : "# Tack sources linked for the user",
    "",
    writtenLine("the `tack.yaml` of each source below", inputsHash(inputs)),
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
    text: skillFile(
      sourcesSkillName(inputs.namespace),
      sourcesSkillDescription(inputs.namespace, inputs.withoutMounts),
      fittingBody(sorted),
    ),
    inputs: inputsHash(sorted),
  };
};

/** A `SKILL.md`: its frontmatter, then its body. */
const skillFile = (name: string, description: string, body: string) =>
  ["---", `name: ${name}`, `description: ${JSON.stringify(description)}`, "---", "", body].join(
    "\n",
  );

/** The characters the Agent Skills format allows in a skill's description. */
export const skillDescriptionLimit = 1024;

/** A source that gets a guidance skill: one with guidance. */
export type GuidedSkillSource = SourcesSkillSource & { readonly guidance: Guidance };

/** Everything a guidance skill is rendered from: the namespace it is linked in and its source. */
export type GuidanceSkillInputs = {
  readonly namespace: Namespace;
  readonly name: string;
  readonly source: GuidedSkillSource;
};

/** A `when` line as the clause of a sentence: no final period, and a lowercase first word. */
const whenClause = (when: string) => {
  const line = oneLine(when).replace(/\.$/u, "");
  // An acronym such as API keeps its case: only a capital before a lowercase letter goes down.
  return line.replace(/^\p{Lu}(?=\p{Ll})/u, (first) => first.toLowerCase());
};

/**
 * `text` cut to `limit` UTF-16 code units, with an ellipsis in place of what it cuts. Code units
 * are never fewer than characters, so the result keeps to `limit` however a harness counts. A cut
 * never splits a character in two.
 */
const capped = (text: string, limit: number) =>
  text.length <= limit
    ? text
    : `${text
        .slice(0, limit - 1)
        .replace(/[\uD800-\uDBFF]$/u, "")
        .trimEnd()}…`;

/**
 * The description of a source's guidance skill: the source by label, its own description, then
 * each `when` line of its guidance, so an agent loads the skill at the moment the guidance applies.
 * It keeps to {@link skillDescriptionLimit}: past it, the source's description is cut first, so
 * the `when` lines stay, and only `when` lines too long on their own lose their end.
 */
export const guidanceSkillDescription = (source: GuidedSkillSource) => {
  const opening = `Guidance of the Tack source ${source.label}, behind the skills, agents and docs linked from it:`;
  const load = `Load it ${source.guidance.map((entry) => whenClause(entry.when)).join("; ")}.`;
  // The characters left for the source's description, between two spaces.
  const room = skillDescriptionLimit - opening.length - load.length - 2;
  const description =
    source.description === undefined || room < 1 ? [] : [capped(oneLine(source.description), room)];
  return capped([opening, ...description, load].join(" "), skillDescriptionLimit);
};

/**
 * The `SKILL.md` of a source's guidance skill, and the hash of its inputs: the source's own section
 * of the sources skill with its guidance in full when it fits, then a pointer to the namespace's
 * sources skill, which lists every other source and what to do before an agent edits a link.
 */
export const renderGuidanceSkill = (
  inputs: GuidanceSkillInputs,
): { readonly text: string; readonly inputs: string } => {
  const hash = inputsHash(inputs);
  const body = [
    `# Guidance of the Tack source ${inputs.source.label}`,
    "",
    writtenLine("the `tack.yaml` of this source", hash),
    "",
    ...sourceDetails({ source: inputs.source, detail: "full" }, "## Guidance"),
    `The \`${sourcesSkillName(inputs.namespace)}\` skill lists every other source linked here, and what to do before you read, use, edit or add a file linked from one.`,
  ]
    .join("\n")
    .concat("\n");
  return {
    text: skillFile(inputs.name, guidanceSkillDescription(inputs.source), body),
    inputs: hash,
  };
};
