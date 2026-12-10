import { expect, it } from "vitest";
import { Effect, Schema } from "effect";
import { portableNameMaxLength } from "@tackup/definitions";
import {
  declarationIssues,
  decodeSourceDeclaration,
  DeclarationSchema,
  missingSourceNameMessage,
  suggestedSourceName,
} from "./source-schema.ts";

it("cuts the name a long folder suggests to the length of a portable name", () => {
  expect(suggestedSourceName(`My ${"Team ".repeat(30)}Skills`)).toBe(
    "my-team-team-team-team-team-team-team-team-team-team-team-team-t",
  );
  expect(suggestedSourceName("x".repeat(100))).toHaveLength(portableNameMaxLength);
});

it.each([
  ["profiles", { profiles: [] }],
  ["bundle-support", { "bundle-support": {} }],
])("takes the %s key in a version 1 declaration", (_key, change) => {
  expect(
    Schema.decodeUnknownSync(DeclarationSchema)({ version: 1, name: "tools", ...change }),
  ).toEqual({ version: 1, name: "tools", ...change });
});

it("refuses any declaration version other than 1", () => {
  expect(() =>
    Schema.decodeUnknownSync(DeclarationSchema)({ version: 2, name: "tools", profiles: [] }),
  ).toThrow(`Expected 1
  at ["version"]`);
});

const decode = (value: unknown) =>
  Effect.runSync(
    decodeSourceDeclaration(value).pipe(
      Effect.map((declaration) => ({ declaration })),
      Effect.catch((error) => Effect.succeed({ error: error.message })),
    ),
  );

it.each([
  { version: 1, name: "personal", skills: [{ path: "." }], "depends-on": ["base"] },
  { version: 1, name: "reviewers", agents: [{ path: "." }], maintainers: ["me"] },
  {
    version: 1,
    name: "notes",
    docs: [
      { name: "notes", path: "." },
      { name: "kb", path: "." },
    ],
  },
  { version: 1, name: "personal", skills: [{ path: "." }], profiles: [] },
  { version: 1, name: "personal", skills: [{ path: "." }, { path: "vendor" }] },
])("decodes a declaration whose . entries declare one kind: %j", (value) => {
  expect(decode(value)).toEqual({ declaration: value });
});

/** Every issue `parsed` has, as `declarationIssues` reports them for a folder named `brain`. */
const issuesOf = (parsed: unknown, format: "yaml" | "json" = "yaml") =>
  Effect.runSync(
    decodeSourceDeclaration(parsed).pipe(
      Effect.map(() => []),
      Effect.catch((error) => Effect.succeed(declarationIssues(parsed, error, "brain", format))),
    ),
  );

it("refuses another resource key beside a . entry, at each other key", () => {
  expect(
    issuesOf({
      version: 1,
      name: "brain",
      skills: [{ path: "vendor" }, { path: "." }],
      agents: [{ path: "reviewers" }],
      docs: [],
    }),
  ).toEqual(
    ["agents", "docs"].map((other) => ({
      field: other,
      message: `${other}: The skills entry "." declares the source folder itself, so this tack.yaml declares skills only. List each skill folder instead of ".", or name the folder that holds the skills, or move ${other} to a tack.yaml of its own folder.`,
    })),
  );
  expect(issuesOf({ version: 1, name: "brain", agents: [{ path: "." }], scripts: [] })).toEqual([
    {
      field: "scripts",
      message: `scripts: The agents entry "." declares the source folder itself, so this tack.yaml declares agents only. List each agent file instead of ".", or name the folder that holds the agents, or move scripts to a tack.yaml of its own folder.`,
    },
  ]);
});

it.each([
  {
    parsed: { version: 1, name: "personal", kind: "skills", "depends-on": ["base"] },
    yaml: ["version: 1", "name: personal", "depends-on:", "  - base", "skills:", "  - path: ."],
    json: '{"version":1,"name":"personal","depends-on":["base"],"skills":[{"path":"."}]}',
  },
  {
    parsed: {
      version: 1,
      kind: "docs",
      name: "notes",
      reader: { navigation: { archive: ["archive"] } },
    },
    yaml: [
      "version: 1",
      "name: notes",
      "docs:",
      "  - name: notes",
      "    path: .",
      "    reader:",
      "      navigation:",
      "        archive:",
      "          - archive",
    ],
    json: '{"version":1,"name":"notes","docs":[{"name":"notes","path":".","reader":{"navigation":{"archive":["archive"]}}}]}',
  },
])("refuses kind with the exact declaration to write instead: $parsed.kind", (row) => {
  const says =
    'A tack.yaml takes no kind key: a "." entry declares the folder that holds it. Write instead:';
  expect(issuesOf(row.parsed)).toEqual([
    { field: "kind", message: [says, ...row.yaml.map((line) => `  ${line}`)].join("\n") },
  ]);
  expect(issuesOf(row.parsed, "json")).toEqual([
    { field: "kind", message: `${says}\n  ${row.json}` },
  ]);
});

it("refuses a commands key and names the skill to write instead", () => {
  const says = {
    field: "commands",
    message:
      "Tack no longer delivers commands, so a tack.yaml takes no commands key. Turn each command into a skill: a folder named after it, holding a SKILL.md whose frontmatter sets name, description and, to keep it to explicit calls, disable-model-invocation: true. Declare those folders under skills; tack guide tack-yaml lists every key.",
  };
  expect(issuesOf({ version: 1, name: "brain", commands: [{ path: "prompts" }] })).toEqual([says]);
  expect(issuesOf({ version: 1, name: "brain", commands: [] }, "json")).toEqual([says]);
});

it("refuses the retired kind commands with the . entry of a skill", () => {
  expect(issuesOf({ version: 1, name: "brain", kind: "commands" })).toEqual([
    {
      field: "kind",
      message:
        'A tack.yaml takes no kind key. Declare the folder that holds it as a "." entry, such as skills: [{ path: "." }]; tack guide tack-yaml lists every key.',
    },
  ]);
});

it("refuses a kind that never declared resources with the . entry to use", () => {
  expect(issuesOf({ version: 1, name: "brain", kind: "skill", skills: [] })).toEqual([
    {
      field: "kind",
      message:
        'A tack.yaml takes no kind key. Declare the folder that holds it as a "." entry, such as skills: [{ path: "." }]; tack guide tack-yaml lists every key.',
    },
  ]);
});

it("refuses a key the declaration does not name", () => {
  const value = { version: 1, name: "tools", skills: [{ path: "skills" }] };
  expect(decode(value)).toEqual({ declaration: value });
  expect(decode({ ...value, unknown: 1 })).toMatchObject({
    error: expect.stringContaining("unknown"),
  });
});

it("refuses a declaration without a name", () => {
  expect(decode({ version: 1, skills: [{ path: "skills" }] })).toMatchObject({
    error: expect.stringContaining("name"),
  });
});

it.each([
  { folder: "team-skills", says: 'Add "name: team-skills" to it' },
  { folder: "Team Skills", says: 'Add "name: team-skills" to it' },
  { folder: "___", says: "Add a name: line with lowercase letters, digits and hyphens" },
  { folder: "0EDF1F6F-C71B-40C6-BF98-FDE02235A02F", says: "Add a name: line" },
])("suggests a name for the folder $folder", ({ folder, says }) => {
  expect(missingSourceNameMessage(folder)).toContain(says);
});

it("reports every issue of a declaration at once, each with its field", () => {
  expect(
    issuesOf({ version: 1, name: "brain", skils: [], maintainers: [""], "depends-on": ["Bad"] }),
  ).toEqual([
    {
      field: "skils",
      message: `Unknown key "skils". A tack.yaml takes: ${Object.keys(DeclarationSchema.fields).join(", ")}.`,
    },
    { field: "maintainers[0]", message: "maintainers[0]: A maintainers entry must not be empty." },
    {
      field: "depends-on[0]",
      message: expect.stringMatching(/^depends-on\[0\]: Expected a string matching/),
    },
  ]);
});

it("refuses a context key as an unknown key", () => {
  expect(issuesOf({ version: 1, name: "brain", context: [{ path: "context" }] })).toEqual([
    {
      field: "context",
      message: `Unknown key "context". A tack.yaml takes: ${Object.keys(DeclarationSchema.fields).join(", ")}.`,
    },
  ]);
});

it("suggests a name when the name is missing, beside the other issues", () => {
  expect(issuesOf({ version: 1, skils: [] })).toEqual([
    expect.objectContaining({ field: "skils" }),
    { field: "name", message: missingSourceNameMessage("brain") },
  ]);
});

it("names the field of a value of the wrong type", () => {
  expect(issuesOf({ version: 1, name: 5 })).toEqual([
    { field: "name", message: "name: Expected string" },
  ]);
});

it("names a missing key other than the name", () => {
  expect(issuesOf({ name: "brain" })).toEqual([
    { field: "version", message: 'Missing key "version".' },
  ]);
});

it("reports an issue with the whole declaration without a field", () => {
  expect(issuesOf("brain")).toEqual([{ message: expect.stringContaining("Expected object") }]);
});

it("decodes a source description and its guidance, one entry or several", () => {
  const read = { when: "Before you read or use any runbook.", body: "Runbooks assume staging." };
  const edit = { when: "Before you edit any skill.", body: "Branch first." };
  for (const guidance of [[read], [read, edit]]) {
    const value = { version: 1, name: "handbook", description: "The team handbook.", guidance };
    expect(decode(value)).toEqual({ declaration: value });
  }
});

it.each([
  [{ description: "" }, "description", "description: A source description must not be empty."],
  [{ description: "  " }, "description", "description: A source description must not be empty."],
  [
    { guidance: [] },
    "guidance",
    "guidance: guidance needs at least one entry; leave the key out instead.",
  ],
  [
    {
      guidance: [
        { when: "Always.", body: "Branch first." },
        { when: "Always.", body: " " },
      ],
    },
    "guidance[1].body",
    "guidance[1].body: A guidance body must not be empty.",
  ],
  [
    { guidance: [{ when: "", body: "Branch first." }] },
    "guidance[0].when",
    "guidance[0].when: A guidance when must not be empty: say when the guidance applies.",
  ],
  [
    { guidance: [{ body: "Branch first." }] },
    "guidance[0].when",
    'Missing key "guidance[0].when".',
  ],
  [
    { guidance: [{ when: "Always.", body: "Branch first.", description: "x" }] },
    "guidance[0].description",
    'Unknown key "guidance[0].description". A guidance entry takes: when, body.',
  ],
  [
    { rules: { description: "Always.", body: "Branch first." } },
    "rules",
    expect.stringContaining('Unknown key "rules".'),
  ],
])("refuses an unusable description or guidance: %j", (change, field, message) => {
  expect(issuesOf({ version: 1, name: "brain", ...change })).toEqual([{ field, message }]);
});
