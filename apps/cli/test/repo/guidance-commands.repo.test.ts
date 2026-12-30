import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";
import { describeDrift, scanCodes, scanCommands } from "../../../../scripts/guidance/drift.ts";
import { setupWarningCodes } from "../../src/domain/hints/setup-warnings.ts";
import { adapterDescriptors } from "../../src/domain/adapters/adapter.ts";
import { CatalogQuarantineReasonSchema } from "../../src/domain/sources/catalog-schema.ts";
import {
  DeclarationSchema,
  decodeSourceDeclaration,
} from "../../src/domain/sources/source-schema.ts";
import {
  parseAgentDocument,
  parseResourceMetadata,
  parseSkillDocument,
} from "../../src/features/sources/resource-frontmatter.ts";
import { declaredPathSyntaxIssue } from "../../src/features/sources/declared-path.ts";
import { docsEntrySchema } from "../../src/features/sources/docs-discovery.ts";
import { Effect, Predicate, Schema } from "effect";
import { readContracts } from "#test/support/contracts.ts";
import { extensionBuiltIns, repositoryRoot as repository } from "#test/support/paths.ts";
import { decodeEntry, declarationKinds } from "../../src/features/sources/resource-declarations.ts";

const filesUnder = (directory: string, suffix: string): ReadonlyArray<string> =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory()
      ? filesUnder(path, suffix)
      : name.endsWith(suffix)
        ? [path]
        : [];
  });

const read = (file: string) => readFileSync(join(repository, file), "utf8");

/** The built-in skills the release ships. */
const skills = [join(repository, "apps/cli/src/builtins"), ...extensionBuiltIns]
  .flatMap((directory) => filesUnder(directory, ".md"))
  .map((path) => relative(repository, path));

/** The reference pages of the docs site, where the operator and author documentation lives. */
const referencePages = filesUnder(join(repository, "apps/website/docs/docs/reference"), ".mdx").map(
  (path) => relative(repository, path),
);

/** The golden-path records the agent evals verify: they name the commands an ideal path runs. */
const goldenPaths = filesUnder(join(repository, "evals/golden-paths"), ".md").map((path) =>
  relative(repository, path),
);

const { commands: published } = await readContracts();

it("keeps every command and flag a skill names in the executable's own contracts", () => {
  expect(skills.length).toBeGreaterThanOrEqual(4);
  const hits = skills.flatMap((file) => scanCommands(file, read(file), published));
  expect(describeDrift(hits)).toBe("");
});

it("keeps every command and flag the contributor guides and golden paths name in the executable's contracts", () => {
  expect(goldenPaths.length).toBeGreaterThanOrEqual(1);
  const guides = ["AGENTS.md", "CONTRIBUTING.md", ...goldenPaths];
  const hits = guides.flatMap((file) => scanCommands(file, read(file), published));
  expect(describeDrift(hits)).toBe("");
});

it("recognizes unknown commands and flags, list aliases and placeholders", () => {
  const scan = (text: string) => scanCommands("skill.md", text, published).map(({ rule }) => rule);
  expect(scan("Run `tack --json sync --project demo --apply`.")).toEqual([]);
  expect(scan("Run `tack --json sync --nope`.")).toEqual(["flag-unknown"]);
  expect(scan("Run `tack --json frobnicate`.")).toEqual(["command-unknown"]);
  expect(scan("```sh\nbun tack --json docs search QUERY --limit 5 --bogus\n```")).toEqual([
    "flag-unknown",
  ]);
  expect(scan("Use `<executable> --json upgrade`, `tack --json PATH... --help`.")).toEqual([]);
  expect(scan("Inspect `source list` and `tack --json pick list`.")).toEqual([]);
  expect(scan("Read `sync --no-adapters` and `explore --user`.")).toEqual([]);
  expect(scan("Read `catalog --no-such-flag`.")).toEqual(["flag-unknown"]);
  expect(scan("Run `tack script run report --user -- --repo x --no-such-flag`.")).toEqual([]);
  expect(scan("Run `tack docs check` and `docs frobnicate --project demo`.")).toEqual([
    "command-unknown",
    "command-unknown",
  ]);
  expect(scan("Run `tack docs icons database` and `tack source check FILE`.")).toEqual([]);
});

/**
 * Diagnostic codes are string literals in the executable's source, never computed. The reader is
 * part of the executable and defines the issue codes of `tack docs search`.
 */
const codeCorpus = [
  "apps/cli/src",
  "packages/definitions/src",
  "packages/extension-docs/src",
  "packages/extension-scripts/src",
  "packages/docs/src",
]
  .flatMap((directory) => filesUnder(join(repository, directory), ".ts"))
  .filter((path) => path.endsWith(".test.ts") === false)
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");

it("keeps every diagnostic code a skill, reference page or golden path names defined by the executable", () => {
  const known = (code: string) => codeCorpus.includes(`"${code}"`);
  const hits = [...skills, ...referencePages, ...goldenPaths].flatMap((file) =>
    scanCodes(file, read(file), known),
  );
  expect(describeDrift(hits)).toBe("");
  expect(
    scanCodes("skill.md", "Fix `declaration-path-gone` and `declaration-path-missing`.", known),
  ).toEqual([{ file: "skill.md", line: 1, text: "declaration-path-gone", rule: "code-unknown" }]);
  expect(scanCodes("skill.md", "Fix `agent-name-gone` and `agent-name-mismatch`.", known)).toEqual([
    { file: "skill.md", line: 1, text: "agent-name-gone", rule: "code-unknown" },
  ]);
  expect(
    scanCodes("skill.md", "Fix `hook-script-gone` and `settings-entry-gone`.", known).map(
      ({ text }) => text,
    ),
  ).toEqual(["hook-script-gone", "settings-entry-gone"]);
  expect(scanCodes("skill.md", "Use `opt-in` and `user-activation`.", known)).toEqual([]);
  // Every setup warning's family is checked: a misspelled one is caught.
  const misspelled = [...setupWarningCodes, "nested-source-not-read"].map((code) => `${code}x`);
  expect(
    scanCodes("skill.md", misspelled.map((code) => `\`${code}\``).join(" "), known).map(
      ({ text }) => text,
    ),
  ).toEqual(misspelled);
});

it("keeps the stable JSON paragraph in step with the commands that publish payload schemas", () => {
  // The skills tell agents which commands have a stable, schema-backed payload. When this set
  // changes, update `use-tack` and its output reference.
  const stable = published
    .filter((contract) =>
      contract.responses.some((response) =>
        Object.values(response.slots).some((slot) => slot !== "json"),
      ),
    )
    .map((contract) => contract.commandPath.join(" "))
    .toSorted();
  expect(stable).toEqual(["docs review wait", "doctor", "init", "status", "sync", "upgrade"]);
  for (const file of ["apps/cli/src/builtins/skills/use-tack/SKILL.md"]) {
    const text = read(file);
    for (const name of ["status", "sync", "init", "doctor", "upgrade", "--version"])
      expect(text, `${file} names ${name} as stable`).toContain(`\`${name}\``);
  }
  // The root help names the same commands in one sentence.
  const sentence =
    /payload is stable only for .*/.exec(read("apps/cli/src/cli/human/help.ts"))?.[0] ?? "";
  for (const name of stable) expect(sentence, "the root help").toContain(name);
});

it("documents the adapter table in the selection reference row for row", () => {
  const selection = read("apps/cli/src/builtins/skills/use-tack/references/selection.md");
  const lines = selection.split("\n");
  const header = lines.findIndex((line) => line.startsWith("| Adapter "));
  const rows = lines.slice(header + 2);
  const documented = rows
    .slice(
      0,
      rows.findIndex((line) => line.startsWith("|") === false),
    )
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  const directory = (segments: ReadonlyArray<string>, prefix: string) =>
    `\`${prefix}${segments.join("/")}\``;
  const files = (segments: ReadonlyArray<string> | undefined, prefix: string) =>
    segments === undefined ? "not delivered" : `\`${prefix}${segments.join("/")}/NAME.md\``;
  const coded = adapterDescriptors.map((adapter) => [
    `\`${adapter.id}\``,
    directory(adapter.userSkillDirectory, "~/"),
    files(adapter.userAgentDirectory, "~/"),
    directory(adapter.projectSkillDirectory, ""),
    files(adapter.projectAgentDirectory, ""),
  ]);
  expect(documented).toEqual(coded);
});

it("documents every source declaration key and declaration quarantine code", () => {
  // The source skill covers the core's keys; a key an extension owns, such as `docs` and its
  // `reader`, is covered by that extension's skills instead.
  const extensionSkills = extensionBuiltIns
    .flatMap((directory) => filesUnder(directory, ".md"))
    .map((path) => relative(repository, path))
    .filter((path) => path.split("/").includes("skills"));
  expect(extensionSkills.length).toBeGreaterThanOrEqual(1);
  const guide = [
    "apps/cli/src/builtins/skills/manage-tack-sources/SKILL.md",
    "apps/cli/src/builtins/skills/manage-tack-sources/references/tack-yaml.md",
    "apps/cli/src/builtins/skills/manage-tack-sources/references/catalog-issues.md",
    ...extensionSkills,
  ]
    .map(read)
    .join("\n");
  for (const key of [...Object.keys(DeclarationSchema.fields), "reader"])
    expect(
      guide.includes(`\`${key}\``) || guide.includes(`\`${key}:`),
      `manage-tack-sources or an extension's skill names the ${key} key`,
    ).toBe(true);
  expect(guide.includes("path: ."), "manage-tack-sources shows a . entry").toBe(true);
  const codes = CatalogQuarantineReasonSchema.literals.filter((code) =>
    code.startsWith("declaration-"),
  );
  expect(codes.length).toBeGreaterThanOrEqual(7);
  for (const code of [...codes, "resource-boundary-violation"])
    expect(
      guide.includes(`\`${code}\``) ||
        guide.includes(`\`${code.startsWith("declaration-path-") ? "declaration-path-*" : code}\``),
      `manage-tack-sources covers ${code}`,
    ).toBe(true);
});

/**
 * The fenced declarations in `text`: YAML for a `tack.yaml`, which opens with `version: 1`, and
 * JSON for a `source add --config`, which opens with its `name`.
 */
const declarationExamples = (text: string): ReadonlyArray<string> =>
  [...text.matchAll(/```(?:ya?ml|json)\n([\s\S]*?)```/g)]
    .map((match) => match[1] ?? "")
    .filter((block) => block.startsWith("version: 1\n") || /^\{\s*"name":/.test(block));

/** Every page of the docs site, guides and references alike. */
const docsPages = filesUnder(join(repository, "apps/website/docs/docs"), ".mdx").map((path) =>
  relative(repository, path),
);

it("shows version in every tack.yaml example and leaves it out of --config JSON", () => {
  const files = [...skills, ...docsPages];
  expect(files.length).toBeGreaterThan(skills.length);
  const offenders = files.flatMap((file) =>
    [
      // A tack.yaml needs its version, which only source add --config fills in.
      ...[...read(file).matchAll(/```ya?ml\n(name: [\s\S]*?)```/g)]
        .map((match) => match[1] ?? "")
        // A block that declares resources, not a workflow file that also opens with its name.
        .filter((block) => declarationKinds.some(({ key }) => block.includes(`\n${key}:`))),
      // The JSON leaves it out: source add writes it into the tack.yaml.
      ...(read(file).match(/\{\s*"version":\s*1,\s*"name":/g) ?? []),
    ].map((example) => ({ file, example })),
  );
  expect(offenders).toEqual([]);
});

it("keeps every tack.yaml example in the guidance a valid declaration", () => {
  const files = [
    "README.md",
    "CONTEXT.md",
    ...referencePages,
    ...filesUnder(join(repository, ".ai/skills"), ".md").map((path) => relative(repository, path)),
    ...skills,
  ].filter((file, index, all) => all.indexOf(file) === index);
  const examples = files.flatMap((file) =>
    declarationExamples(read(file)).map((example) => ({ file, example })),
  );
  const workedExample =
    "apps/cli/src/builtins/skills/manage-tack-sources/references/worked-source.md";
  expect(examples.filter(({ file }) => file === workedExample).length).toBeGreaterThanOrEqual(3);
  // The declaration skill and the website's source and docs references hold several; finding fewer
  // means the extractor stopped matching.
  expect(examples.length).toBeGreaterThanOrEqual(4);
  for (const { file, example } of examples) {
    const parsed: unknown = Bun.YAML.parse(example);
    // JSON for source add --config leaves out the version, which source add fills in.
    const declaration = Effect.runSync(
      decodeSourceDeclaration(
        example.startsWith("{") && Predicate.isObject(parsed) ? { version: 1, ...parsed } : parsed,
      ),
    );
    for (const { key, kind } of declarationKinds) {
      const entries: unknown = declaration[key] ?? [];
      if (Array.isArray(entries) === false) throw new Error(`${file}: ${key} is not a list`);
      for (const entry of entries) {
        const decoded = Effect.runSync(decodeEntry(kind, entry));
        expect("error" in decoded ? decoded.error : undefined, `${file}: ${key} entry`).toBe(
          undefined,
        );
        const path = typeof entry === "object" && entry !== null ? Reflect.get(entry, "path") : "";
        expect(declaredPathSyntaxIssue(String(path)), `${file}: ${key} path ${path}`).toBe(
          undefined,
        );
      }
    }
    const docs: unknown = declaration.docs ?? [];
    if (Array.isArray(docs) === false) throw new Error(`${file}: docs is not a list`);
    for (const entry of docs) {
      const decoded = Schema.decodeUnknownSync(docsEntrySchema, { onExcessProperty: "error" })(
        entry,
      );
      expect(declaredPathSyntaxIssue(decoded.path), `${file}: docs path`).toBe(undefined);
    }
  }
  // A key or entry this feature does not have is refused, so the check can fail.
  expect(() => Effect.runSync(decodeSourceDeclaration({ version: 1, folders: [] }))).toThrow();
  expect("error" in Effect.runSync(decodeEntry("skill", { path: "skills", glob: "*" }))).toBe(true);
});

it("writes each example edge with a source its page declares, so the example resolves as written", () => {
  const files = [...referencePages, ...skills];
  const offenders = files.flatMap((file) => {
    const text = read(file);
    // The edges of each metadata example: the references listed under its `dependencies` key.
    const edges = [
      ...text.matchAll(/dependencies:\n((?:[ \t]+- [a-z0-9-]+:(?:skill|agent):[a-z0-9-]+\n)+)/g),
    ].flatMap(([, list]) => [...(list ?? "").matchAll(/- ([a-z0-9-]+):\S+/g)]);
    // The labels the page's own tack.yaml examples give: their names and the sources they declare.
    const labels = new Set(
      declarationExamples(text).flatMap((example) => {
        const parsed: unknown = Bun.YAML.parse(example);
        if (Predicate.isObject(parsed) === false) return [];
        const dependsOn: unknown = Reflect.get(parsed, "depends-on") ?? [];
        return [Reflect.get(parsed, "name"), ...(Array.isArray(dependsOn) ? dependsOn : [])];
      }),
    );
    return labels.size === 0
      ? []
      : edges.flatMap(([line, source]) => (labels.has(source) ? [] : [`${file}: ${line.trim()}`]));
  });
  expect(offenders).toEqual([]);
});

it("decodes every worked skill and agent frontmatter example through its kind's parser", () => {
  const files = [...referencePages, ...skills];
  const examples = files.flatMap((file) =>
    [...read(file).matchAll(/```(?:markdown|yaml)\n(---\n[\s\S]*?)```/g)].map((match) => ({
      file,
      encoded: match[1] ?? "",
    })),
  );
  expect(examples.length).toBeGreaterThanOrEqual(2);
  const agentExamples = examples.filter(({ file, encoded }) => {
    const closing = encoded.indexOf("\n---", 4);
    const frontmatter = Schema.decodeUnknownSync(
      Schema.Struct({ name: Schema.String, tools: Schema.optionalKey(Schema.Unknown) }),
    )(Bun.YAML.parse(encoded.slice(4, closing)));
    // An agent example names the tools Claude Code gives it, a key no skill example has.
    const agent = frontmatter.tools !== undefined;
    expect(
      () =>
        Effect.runSync(
          agent
            ? parseAgentDocument({ fileStem: frontmatter.name, encoded })
            : parseSkillDocument({ directoryName: frontmatter.name, encoded }),
        ),
      file,
    ).not.toThrow();
    return agent;
  });
  expect(agentExamples.length).toBeGreaterThanOrEqual(1);
});

it("decodes standalone metadata examples through the resource parser", () => {
  const examples = skills.flatMap((file) =>
    [...read(file).matchAll(/```yaml\n(metadata:[\s\S]*?)```/g)].map((match) => ({
      file,
      encoded: match[1] ?? "",
    })),
  );
  expect(examples.length).toBeGreaterThanOrEqual(1);
  for (const { file, encoded } of examples) {
    const frontmatter = Schema.decodeUnknownSync(Schema.Struct({ metadata: Schema.Unknown }))(
      Bun.YAML.parse(encoded),
    );
    expect(() => Effect.runSync(parseResourceMetadata(frontmatter, "skill")), file).not.toThrow();
  }
});
