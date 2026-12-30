import { extensionIds, portableNameMaxLength, type ExtensionId } from "@tackup/definitions";
import { Predicate, Schema } from "effect";
import { kindIsOn } from "../../domain/extensions/extension-need.ts";
import { guidanceSkillName } from "../../domain/generated/guidance-skill.ts";
import { ResourceKindSchema, resourceKinds } from "../../domain/resources/kinds.ts";
import { ProfileDeclarationSchema } from "../../domain/profiles/profile-schema.ts";
import { hookFolderPlaceholder } from "../../domain/settings-entries/hook-folder.ts";
import { DeclarationSchema, GuidanceEntrySchema } from "../../domain/sources/source-schema.ts";
import {
  guidanceBodiesLimit,
  guidanceBodyLimit,
  guidanceWhenLimit,
  guidanceWhensLimit,
  sourceDescriptionLimit,
} from "../../domain/sources/source-guidance.ts";
import { BundleSupportEntrySchema } from "../profiles/bundle-support.ts";
import { authoringJsonSchema } from "./authoring-schema.ts";
import { docsEntrySchema } from "../sources/docs-discovery.ts";
import { folderEntrySchema, scriptEntrySchema } from "../sources/resource-declarations.ts";

/** A struct schema whose keys a table lists, by the fields it decodes. */
type Fields = { readonly [key: string]: Schema.Top };

/** What each key of `F` takes, in words: one entry per key, so a new key needs its words. */
type Described<F extends Fields> = { readonly [K in keyof F]: string };

/** What the keys of a declaration take. */
const declarationKeys = {
  version:
    "`1`, the one version Tack reads. JSON for `source add --config` may leave it out: Tack writes it into the `tack.yaml`.",
  name: `The source label: lowercase letters, digits and single hyphens, at most ${portableNameMaxLength} characters. \`depends-on\` and \`source:kind:name\` references name the source by it on every machine.`,
  description: `A very short sentence, at most ${sourceDescriptionLimit} characters, that says what the source holds, such as its skills or runbooks. \`tack source --json\` shows it, and so does the source's \`${guidanceSkillName("LABEL")}\` skill when it declares guidance, last in its description.`,
  maintainers:
    "A list of the people or teams to contact about the source, such as `Ada <ada@example.com>`. It grants no permission.",
  "depends-on": "A list of source names whose resources this source's resources may depend on.",
  guidance: `A list of guidance entries for agents, each a \`when\` and a \`body\`: how to read, use or edit the source. Each \`when\` takes at most ${guidanceWhenLimit} characters and ${guidanceWhensLimit} together, with the \`; \` that joins them, each \`body\` at most ${guidanceBodyLimit} bytes and ${guidanceBodiesLimit} together. Sync generates a \`${guidanceSkillName("LABEL")}\` skill that carries them in full.`,
  skills: "A list of folder entries, each a folder of skills or one skill folder.",
  agents:
    "A list of folder entries, each a folder of `.md` agents or one `.md` file, linked untranslated for harnesses that read the Claude Code format.",
  hooks: `A list of folder entries, each a folder of \`.json\` hooks or one \`.json\` file in Claude Code's hooks format, written untranslated into the settings files of Claude Code and Codex. A command can start a program beside its hook's file, such as \`${hookFolderPlaceholder}/check.sh\`. Opt-in unless their metadata says otherwise.`,
  scripts: "A list of script entries, each one `.ts` module.",
  docs: "A list of docs entries, each a folder of Markdown.",
  profiles: "A list of profile declarations.",
  "bundle-support": "A list of the support a profile bundle carries for one resource.",
  imports:
    "The records `tack import add` writes, one per imported skill. Never write it: `source add --config` refuses it.",
} satisfies Described<typeof DeclarationSchema.fields>;

/** The resource kinds Tack uses on this machine: the core's, and those of each enabled extension. */
const kindsOn = (enabled: ReadonlyArray<ExtensionId>) =>
  ResourceKindSchema.literals.filter((kind) => kindIsOn(kind, enabled));

/** The declaration keys of the kinds an off extension owns, which the guides leave out. */
const keysOff = (enabled: ReadonlyArray<ExtensionId>): ReadonlySet<string> =>
  new Set<string>(
    ResourceKindSchema.literals
      .filter((kind) => kindIsOn(kind, enabled) === false)
      .map((kind) => resourceKinds[kind].declarationKey),
  );

/**
 * `lead` and the keys the guides leave out while an extension is off, without naming them; empty
 * while every extension is on.
 */
const keysOffPhrase = (lead: string, enabled: ReadonlyArray<ExtensionId>): string =>
  keysOff(enabled).size === 0
    ? ""
    : `${lead} the keys of an extension that is off (\`tack extension\` lists them)`;

/**
 * The entry shapes, each with the declaration keys that take it, what each of its keys takes and
 * an optional note under its table. A shape whose keys are all off is left out.
 */
const entryShapesFor = (enabled: ReadonlyArray<ExtensionId>) =>
  (
    [
      {
        title: "Guidance entries",
        declares: ["guidance"],
        keys: "`guidance`",
        fields: GuidanceEntrySchema.fields,
        described: {
          when: "When the entry applies, as one trigger line, such as `Before you read or use any runbook.`",
          body: `The guidance, as Markdown addressed to agents. Past ${guidanceBodyLimit} bytes for one body, or ${guidanceBodiesLimit} for all bodies of a source together, \`tack source check\` warns; the skill still carries every body whole.`,
        } satisfies Described<typeof GuidanceEntrySchema.fields>,
      },
      {
        title: "Folder entries",
        declares: ["skills", "agents", "hooks"],
        keys: "`skills`, `agents` and `hooks`",
        fields: folderEntrySchema.fields,
        described: {
          path: "The folder or file, relative to the source, written with `/` and without `.` or `..` segments; `.` alone for the source folder itself.",
          include:
            "Glob patterns that a resource's path inside the folder must match; any path when absent. A plain name such as `git` covers that path and everything below it.",
          exclude:
            'Glob patterns, read the same way, that leave a resource out, whatever `include` says. A wildcard leaves a whole folder out when `/**` follows it, as in `"**/_*/**"` for archived folders.',
        } satisfies Described<typeof folderEntrySchema.fields>,
      },
      {
        title: "Script entries",
        declares: ["scripts"],
        keys: "`scripts`",
        fields: scriptEntrySchema.fields,
        described: {
          name: "The script's name: lowercase letters, digits and single hyphens.",
          path: "The `.ts` module, relative to the source, whose default export is a `defineScript` definition.",
          description: "What the script does, in one line.",
        } satisfies Described<typeof scriptEntrySchema.fields>,
      },
      {
        title: "Docs entries",
        declares: ["docs"],
        keys: "`docs`",
        fields: docsEntrySchema.fields,
        described: {
          name: "The docs name: lowercase letters, digits and single hyphens.",
          path: "The folder of Markdown, relative to the source; `.` for the source folder itself.",
          reader:
            "Docs reader settings: an inline mapping, or a source-relative `.yaml` file that holds them.",
        } satisfies Described<typeof docsEntrySchema.fields>,
        note: "A docs entry takes no `exclude`, so nothing ends its overlap with another entry.",
      },
      {
        title: "Profile declarations",
        declares: ["profiles"],
        keys: "`profiles`",
        fields: ProfileDeclarationSchema.fields,
        described: {
          name: "The profile's name: lowercase letters, digits and single hyphens.",
          path: "The profile file, relative to the source.",
        } satisfies Described<typeof ProfileDeclarationSchema.fields>,
      },
      {
        title: "Bundle support",
        declares: ["bundle-support"],
        keys: "`bundle-support`",
        fields: BundleSupportEntrySchema.fields,
        described: {
          kind: `The resource's kind: ${kindsOn(enabled)
            .map((kind) => `\`${kind}\``)
            .join(", ")}.`,
          name: "The resource's name.",
          complete: "`true`: `files` lists everything the resource needs.",
          files: "The source-relative files and folders the resource needs.",
          prerequisites: "The runtime requirements it needs, without secrets.",
          package: "`none` for a resource that needs no package.",
        } satisfies Described<typeof BundleSupportEntrySchema.fields>,
      },
    ] satisfies ReadonlyArray<{
      readonly declares: ReadonlyArray<keyof typeof DeclarationSchema.fields>;
      readonly [field: string]: unknown;
    }>
  )
    .map((shape): typeof shape & { readonly note?: string } => shape)
    .filter((shape) => shape.declares.some((key) => keysOff(enabled).has(key) === false));

/** Whether a struct field may be left out. */
const isOptional = (field: Schema.Top) => field.ast.context?.isOptional === true;

/**
 * A table of the keys `fields` decodes, in its order, with whether each is required and its words,
 * leaving out the keys in `omit`.
 */
const keyTable = <F extends Fields>(
  fields: F,
  described: Described<F>,
  omit: ReadonlySet<string> = new Set(),
) => [
  "| Key | Required | Takes |",
  "| --- | --- | --- |",
  ...Object.entries(fields)
    .filter(([key]) => omit.has(key) === false)
    .map(
      ([key, field]) =>
        `| \`${key}\` | ${isOptional(field) ? "no" : "yes"} | ${described[key as keyof F]} |`,
    ),
];

/** The widest line {@link compactJson} keeps a value on. */
const jsonWidth = 100;

/**
 * `value` as indented JSON that keeps each value short enough on one line, so a JSON Schema stays
 * readable without one line per bracket. Only objects split: the schema's arrays, its `required`
 * key lists, stay on one line.
 */
const compactJson = (value: unknown, indent = ""): string => {
  const inline = JSON.stringify(value);
  if (indent.length + inline.length <= jsonWidth || Predicate.isObject(value) === false)
    return inline;
  const inner = `${indent}  `;
  const items = Object.entries(value).map(
    ([key, item]) => `${inner}${JSON.stringify(key)}: ${compactJson(item, inner)}`,
  );
  return `{\n${items.join(",\n")}\n${indent}}`;
};

/** A declaration that uses each kind of entry, as `source add --config` takes it: without version. */
export const tackYamlExample = {
  name: "brain",
  "depends-on": ["base-skills"],
  skills: [{ path: "personal/skills", exclude: ["**/_*/**"] }],
  agents: [{ path: "agents" }],
  scripts: [{ name: "report", path: "tools/report.ts", description: "Write the weekly report" }],
  docs: [{ name: "handbook", path: "team/handbook" }],
};

/**
 * The `tack guide tack-yaml` text, the first of its two parts. Its key tables are built from the schemas that `tack source check` and
 * `source add --config` decode a declaration and its entries with, in their order, so the guide
 * names every key this release takes and no other. It leaves out the keys of the kinds an off
 * extension owns: `tack source check` still takes them.
 */
export const tackYamlGuide = (enabled: ReadonlyArray<ExtensionId> = extensionIds): string =>
  [
    "# Write a tack.yaml",
    "",
    `A source's \`tack.yaml\` declares what Tack reads from it. This guide is built from the schemas \`tack source check\` validates a declaration with, so it lists every key this release takes${keysOffPhrase(", except", enabled)}.`,
    "",
    "For a folder without a `tack.yaml`, pass the declaration as JSON, with the same keys and values, to `tack source add PATH --config '<json>'`, or pipe it to `--config -`. The preview reports every issue with its field and line, then shows the `tack.yaml` that `--apply` writes. Edit an existing `tack.yaml` by hand, then run `tack source check PATH`.",
    "",
    "```json",
    "{",
    // One key per line, its value on the same line, so the example stays short.
    Object.entries(tackYamlExample)
      .filter(([key]) => keysOff(enabled).has(key) === false)
      .map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`)
      .join(",\n"),
    "}",
    "```",
    "",
    "## Keys",
    "",
    "A `tack.yaml` declares each folder or file that holds resources under the key of its kind.",
    "",
    ...keyTable(DeclarationSchema.fields, declarationKeys, keysOff(enabled)),
    "",
    "## The source folder",
    "",
    'An entry whose `path` is `.` declares the folder that holds the `tack.yaml`, such as `"skills": [{ "path": "." }]`; its walk skips dot, underscore and `node_modules` names. A `tack.yaml` with a `.` entry declares that one kind: another resource key would read the same files, so `tack source check` refuses it. To hold several kinds, name each folder under its kind instead, a skill folder as its own entry, such as `"skills": [{ "path": "deploy-service" }, { "path": "rollback" }]` beside `"agents": [{ "path": "agents" }]`.',
    "",
    "## Entries",
    "",
    "A bad `guidance` entry makes the source unhealthy. A bad resource entry is quarantined alone: the rest of the source keeps working.",
    "",
    ...entryShapesFor(enabled).flatMap((shape) => [
      `### ${shape.title}`,
      "",
      `Under ${shape.keys}.`,
      "",
      ...keyTable<Fields>(shape.fields, shape.described),
      "",
      ...(shape.note === undefined ? [] : [shape.note, ""]),
    ]),
    "Two entries of any kind may not overlap: when their paths are equal or one lies inside the other, `tack source check` refuses both with `declaration-path-overlap`. Only an `exclude` on the outer folder entry that prunes the inner path ends an overlap.",
    "",
    "The `manage-tack-sources` skill holds the rules for paths, patterns, overlap and nested sources.",
    "",
    "Next: run `tack guide tack-yaml-schema` and follow it.",
    "",
  ].join("\n");

/** What {@link withoutKeys} leaves out of a JSON Schema. */
type Omitted = {
  /** The property names left out of every `properties`. */
  readonly keys: ReadonlySet<string>;
  /** The values left out of every `enum`. */
  readonly values: ReadonlySet<string>;
  /** The definitions left out of `$defs`. */
  readonly definitions: ReadonlySet<string>;
};

/** `schema` without what `omitted` names, at every depth. */
const withoutKeys = (schema: unknown, omitted: Omitted): unknown =>
  Array.isArray(schema)
    ? schema.map((item) => withoutKeys(item, omitted))
    : Predicate.isObject(schema)
      ? Object.fromEntries(
          Object.entries(schema).flatMap(([key, value]) => {
            const named =
              key === "properties"
                ? omitted.keys
                : key === "$defs"
                  ? omitted.definitions
                  : undefined;
            return named !== undefined && Predicate.isObject(value)
              ? [
                  [
                    key,
                    Object.fromEntries(
                      Object.entries(value)
                        .filter(([name]) => named.has(name) === false)
                        .map(([name, inner]) => [name, withoutKeys(inner, omitted)]),
                    ),
                  ],
                ]
              : key === "enum" && Array.isArray(value)
                ? [[key, value.filter((item) => omitted.values.has(String(item)) === false)]]
                : [[key, withoutKeys(value, omitted)]];
          }),
        )
      : schema;

/**
 * The JSON Schema of a declaration without the keys and kinds of an off extension, and without the
 * definitions only those keys used.
 */
const authoringSchemaFor = (enabled: ReadonlyArray<ExtensionId>) => {
  const schema = authoringJsonSchema();
  const pruned = withoutKeys(schema, {
    keys: keysOff(enabled),
    values: new Set(
      ResourceKindSchema.literals.filter((kind) => kindIsOn(kind, enabled) === false),
    ),
    definitions: new Set(),
  });
  const used = JSON.stringify(pruned);
  return withoutKeys(pruned, {
    keys: new Set(),
    values: new Set(),
    definitions: new Set(
      Object.keys(schema.$defs).filter((name) => used.includes(`"#/$defs/${name}"`) === false),
    ),
  });
};

/**
 * The `tack guide tack-yaml-schema` text, the second part of `tack guide tack-yaml`: the JSON
 * Schema of a declaration, built from the same entry schemas, without the keys and kinds of an off
 * extension.
 */
export const tackYamlSchemaGuide = (enabled: ReadonlyArray<ExtensionId> = extensionIds): string =>
  [
    "# Write a tack.yaml, part 2: its JSON Schema",
    "",
    "Part 2 of 2 of the tack-yaml guide, after `tack guide tack-yaml`.",
    "",
    "## JSON Schema",
    "",
    `The shape an author writes, for a JSON Schema validator or an editor, built from the same entry schemas. It refuses a \`tack.yaml\` that holds a key it leaves out: \`imports\`, which \`tack import add\` writes${keysOffPhrase(", and", enabled)}. It cannot state the rules that need the folder, such as a path that must exist, nor that a \`.\` entry leaves no other resource key, so \`tack source add --config\` and \`tack source check\` remain the check.`,
    "",
    "```json",
    compactJson(authoringSchemaFor(enabled)),
    "```",
    "",
  ].join("\n");
