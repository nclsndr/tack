import { expect, it } from "vitest";
import { Effect, Schema } from "effect";
import { ProfileDeclarationSchema } from "../../domain/profiles/profile-schema.ts";
import { declarationIssues, decodeSourceDeclaration } from "../../domain/sources/source-schema.ts";
import { BundleSupportEntrySchema } from "../profiles/bundle-support.ts";
import { docsEntrySchema } from "../sources/docs-discovery.ts";
import { decodeEntry } from "../sources/resource-declarations.ts";
import { authoringJsonSchema } from "./authoring-schema.ts";
import { tackYamlExample, tackYamlGuide, tackYamlSchemaGuide } from "./tack-yaml-guide.ts";

const guide = tackYamlGuide();

/** The rows of the first key table under `heading`, as the guide prints them. */
const tableUnder = (heading: string) => {
  const section = (guide.split(`\n${heading}\n`)[1] ?? "").trimStart();
  const table = section.split("\n\n").find((block) => block.startsWith("| Key |")) ?? "";
  return [...table.matchAll(/^\| `([^`]+)` \| (yes|no) \|/gm)].map(([, key = "", required]) => ({
    key,
    required: required === "yes",
  }));
};

/** The fields a declaration decoder reports issues on, through the decoder `tack source check` uses. */
const declarationFieldIssues = (parsed: unknown) =>
  Effect.runSync(
    decodeSourceDeclaration(parsed).pipe(
      Effect.map(() => []),
      Effect.catch((error) => Effect.succeed(declarationIssues(parsed, error, "brain", "yaml"))),
    ),
  );

/** The fields an entry decoder refuses, from its error message, or none when it decodes. */
const entryFieldIssues = (decode: (entry: unknown) => string | undefined) => (entry: unknown) => {
  const message = decode(entry);
  return message === undefined ? [] : [...message.matchAll(/at \["([^"]+)"\]/g)].map((m) => m[1]);
};

const schemaMessage = (schema: Schema.Codec<unknown, unknown>) => (entry: unknown) =>
  Effect.runSync(
    Schema.decodeUnknownEffect(schema, { onExcessProperty: "error", errors: "all" })(entry).pipe(
      Effect.map(() => undefined),
      Effect.catch((error) => Effect.succeed(error.message)),
    ),
  );

const entryMessage = (kind: "skill" | "script") => (entry: unknown) =>
  Effect.runSync(
    decodeEntry(kind, entry).pipe(
      Effect.map((decoded) => ("error" in decoded ? decoded.error : undefined)),
    ),
  );

/**
 * One table of the guide, with a value its decoder takes for every key it requires, a value for any
 * other key, and the fields the decoder refuses in a value.
 */
type Table = {
  readonly heading: string;
  readonly minimal: Readonly<Record<string, unknown>>;
  readonly sample: (key: string) => unknown;
  readonly refused: (value: unknown) => ReadonlyArray<string | undefined>;
};

const tables: ReadonlyArray<Table> = [
  {
    heading: "## Keys",
    minimal: { version: 1, name: "brain" },
    sample: (key: string) =>
      key === "version"
        ? 2
        : key === "description"
          ? "The team handbook."
          : key === "guidance"
            ? [{ when: "Always.", body: "Branch first." }]
            : [],
    refused: (value: unknown) =>
      declarationFieldIssues(value).flatMap((issue) => issue.field ?? []),
  },
  {
    heading: "### Guidance entries",
    minimal: { when: "Always.", body: "Branch first." },
    sample: () => "x",
    refused: (value: unknown) =>
      declarationFieldIssues({ version: 1, name: "brain", guidance: [value] }).flatMap(
        (issue) => issue.field?.replace(/^guidance\[0\]\./, "") ?? [],
      ),
  },
  {
    heading: "### Folder entries",
    minimal: { path: "skills" },
    sample: () => [],
    refused: entryFieldIssues(entryMessage("skill")),
  },
  {
    heading: "### Script entries",
    minimal: { name: "report", path: "report.ts", description: "Report" },
    sample: () => "x",
    refused: entryFieldIssues(entryMessage("script")),
  },
  {
    heading: "### Docs entries",
    minimal: { name: "handbook", path: "handbook" },
    sample: () => ({}),
    refused: entryFieldIssues(schemaMessage(docsEntrySchema)),
  },
  {
    heading: "### Profile declarations",
    minimal: { name: "ci", path: "ci.yaml" },
    sample: () => "x",
    refused: entryFieldIssues(schemaMessage(ProfileDeclarationSchema)),
  },
  {
    heading: "### Bundle support",
    minimal: { kind: "skill", name: "review", complete: true, files: [], prerequisites: [] },
    sample: () => "none",
    refused: entryFieldIssues(schemaMessage(BundleSupportEntrySchema)),
  },
];

it.each(tables)(
  "lists under $heading exactly the keys its decoder takes, and the ones it requires",
  ({ heading, minimal, sample, refused }) => {
    const rows = tableUnder(heading);
    expect(rows.length).toBeGreaterThan(1);
    // The required keys alone decode, and each is refused when it is left out.
    expect(rows.filter((row) => row.required).map((row) => row.key)).toEqual(Object.keys(minimal));
    expect(refused(minimal)).toEqual([]);
    for (const key of Object.keys(minimal)) {
      const { [key]: _left, ...without } = minimal;
      expect(refused(without), `${heading}: ${key} left out`).toContain(key);
    }
    // Every optional key it lists is a key its decoder knows, and a key it does not list is not.
    for (const { key } of rows.filter((row) => row.required === false))
      expect(refused({ ...minimal, [key]: sample(key) }), `${heading}: ${key}`).not.toContain(key);
    expect(refused({ ...minimal, unlisted: [] })).toContain("unlisted");
  },
);

it("prints an example that decodes as a declaration whose every entry decodes", () => {
  const block = /```json\n([\s\S]*?)```/.exec(guide)?.[1] ?? "";
  const parsed: unknown = JSON.parse(block);
  expect(parsed).toEqual(tackYamlExample);
  // The example is JSON for source add --config, which leaves out the version Tack writes.
  expect(parsed).not.toHaveProperty("version");
  const declaration = { version: 1, ...tackYamlExample };
  expect(Effect.runSync(decodeSourceDeclaration(declaration))).toEqual(declaration);
  for (const [key, kind] of [
    ["skills", "skill"],
    ["agents", "skill"],
    ["scripts", "script"],
  ] as const)
    for (const entry of tackYamlExample[key])
      expect(entryMessage(kind)(entry), `${key} entry`).toBeUndefined();
  for (const entry of tackYamlExample.docs)
    expect(schemaMessage(docsEntrySchema)(entry)).toBeUndefined();
});

it("prints the JSON Schema of the authoring schema, which reads back as built", () => {
  const blocks = [...tackYamlSchemaGuide().matchAll(/```json\n([\s\S]*?)```/g)].map(
    (match) => match[1] ?? "",
  );
  expect(blocks).toHaveLength(1);
  expect(JSON.parse(blocks[0] ?? "")).toEqual(authoringJsonSchema());
  // A short value stays on one line, so the schema reads without a line per bracket.
  expect(blocks[0]).toContain('"required": ["version","name"],');
});

it.each([
  ["docs is off", ["scripts"], false],
  ["docs is on", ["docs", "scripts"], true],
] as const)("lists the docs key and its entries only while %s", (_case, enabled, listed) => {
  const text = tackYamlGuide(enabled);
  expect(text.includes("| `docs` |"), "key table").toBe(listed);
  expect(text.includes("### Docs entries"), "entry shape").toBe(listed);
  expect(text.includes('"docs": [{'), "example").toBe(listed);
  expect(/\bdocs\b/i.test(text), "any word").toBe(listed);
  const schema = tackYamlSchemaGuide(enabled);
  // A guide that leaves keys out says so.
  for (const printed of [text, schema])
    expect(printed.includes("the keys of an extension that is off"), "exception").toBe(
      listed === false,
    );
  expect(schema.includes('"docs":'), "schema key").toBe(listed);
  expect(schema.includes('"DocsEntry"'), "schema definition").toBe(listed);
  expect(schema.includes('"ScriptEntry"'), "a key that stays").toBe(true);
});
