import { expect, it } from "@effect/vitest";
import { ReaderCorpus } from "@tackup/extension-docs/services/reader-corpus";
import { Effect, FileSystem, Path } from "effect";
import { checkPaths } from "#test/support/check-paths.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText, declare, hookText, seedSource, skillText } from "#test/support/source-tree.ts";
import { allExtensions } from "#test/support/views.ts";
import { ExtensionModules } from "../../src/services/extension-modules.ts";
import { Installation } from "../../src/services/installation.ts";

/*
 * `tack source check` and the reader read a docs entry's settings, and each page's imports and
 * frontmatter, by one set of rules. Each table here runs its inputs through both and compares what they say. The rest
 * says what a `reader` block does while docs is on, off, or on without the reader's package.
 */

/** A source `team` with a skill, an agent, a hook, a profile and docs, whose `reader` is `reader`. */
const teamSource = Effect.fnUntraced(function* (
  reader: string,
  files: Readonly<Record<string, string>> = {},
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.realPath(
    yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-reader-rules-" }),
  );
  const source = yield* seedSource(path.join(root, "team"), {
    "tack.yaml": declare(
      "team",
      "skills: [{path: skills}]",
      "agents: [{path: agents}]",
      "hooks: [{path: hooks}]",
      "profiles: [{name: ci, path: ci.yaml}]",
      "docs:",
      "  - name: notes",
      "    path: notes",
      "  - name: handbook",
      "    path: docs",
      ...(reader === "" ? [] : [`    reader: ${reader}`]),
    ),
    "skills/review/SKILL.md": skillText("review"),
    "agents/reviewer.md": agentText("reviewer"),
    "hooks/batches.json": hookText("team-review"),
    "ci.yaml": "version: 1\nname: ci\nmembers: [team:skill:review]\n",
    "notes/note.md": "# Note\n",
    "docs/guide.md": "# Guide\n",
    "other/page.md": "# Other\n",
    ...files,
  });
  return { root, source, declaration: path.join(source, "tack.yaml") };
});

/** What a check of `source` finds while docs is on. */
const checkWithDocs = (source: string) =>
  checkPaths([source], {
    documentationDetectors: allExtensions.flatMap(({ slots }) => slots.checkRules ?? []),
    resourceRules: allExtensions.flatMap(({ slots }) => slots.checkResourceRules ?? []),
  });

/** What `tack docs` and its search load of the docs `handbook` of `source`. */
const loadHandbook = Effect.fnUntraced(function* (source: string) {
  const path = yield* Path.Path;
  return yield* (yield* ReaderCorpus).loadProject({
    project: { name: "demo", root: source },
    resources: [
      {
        sourceRegistrationId: "team",
        name: "handbook",
        sourcePath: source,
        directoryPath: path.join(source, "docs"),
        readerConfig: { kind: "source", path: path.join(source, "tack.yaml") },
      },
    ],
    issues: [],
  });
});

const guides = { root: "docs", include: ["*.md"], exclude: ["drafts/**"] };

const settings: ReadonlyArray<readonly [name: string, accepted: boolean, reader: string]> = [
  ["no settings", true, ""],
  ["an empty block", true, "{}"],
  ["a content rule", true, JSON.stringify({ content: [guides] })],
  ["a content root alone", true, JSON.stringify({ content: [{ root: "docs" }] })],
  ["an archive folder", true, JSON.stringify({ navigation: { archive: ["docs/old"] } })],
  ["linked settings", true, "reader.yaml"],
  ["an empty value", false, "null"],
  ["a number", false, "3"],
  ["a list", false, "[content]"],
  ["the removed metadata key", false, JSON.stringify({ metadata: { preset: "working-docs" } })],
  ["an unknown key", false, JSON.stringify({ theme: "dark" })],
  ["two unknown keys", false, JSON.stringify({ theme: "dark", layouts: { preset: "wide" } })],
  ["no content rule", false, JSON.stringify({ content: [] })],
  ["a content rule without a root", false, JSON.stringify({ content: [{ include: ["*.md"] }] })],
  ["a plain folder name", true, JSON.stringify({ content: [{ ...guides, exclude: ["old"] }] })],
  ["a negated class", true, JSON.stringify({ content: [{ ...guides, include: ["[!a]*.md"] }] })],
  ["an empty pattern", false, JSON.stringify({ content: [{ ...guides, exclude: [""] }] })],
  ["a pattern that negates", false, JSON.stringify({ content: [{ ...guides, include: ["!a"] }] })],
  ["a pattern from the root", false, JSON.stringify({ content: [{ ...guides, include: ["/a"] }] })],
  ["no include pattern", false, JSON.stringify({ content: [{ ...guides, include: [] }] })],
  ["an include that is text", false, JSON.stringify({ content: [{ ...guides, include: "*" }] })],
  ["content outside the docs", false, JSON.stringify({ content: [{ root: "other" }] })],
  ["content outside the source", false, JSON.stringify({ content: [{ root: "../" }] })],
  ["an archive outside the docs", false, JSON.stringify({ navigation: { archive: ["other"] } })],
  ["a missing module", false, JSON.stringify({ components: { module: "missing.tsx" } })],
  ["a module that does not compile", false, JSON.stringify({ layouts: { module: "broken.tsx" } })],
  ["a missing linked file", false, "missing.yaml"],
  ["a linked file that is no YAML", false, "broken.yaml"],
  ["a linked file with the removed key", false, "metadata.yaml"],
  ["a link outside the source", false, "../reader.yaml"],
];

const linkedFiles = {
  "reader.yaml": "content:\n  - root: docs\n",
  "broken.yaml": "content: [\n",
  "broken.tsx": "export const layouts = {{{;\n",
  "metadata.yaml": "content:\n  - root: docs\nmetadata:\n  types: [importing]\n",
};

/** One page's frontmatter, the metadata it gives, and the line and reason of what is ignored. */
type FrontmatterRow = readonly [
  name: string,
  frontmatter: string,
  metadata: Readonly<Record<string, unknown>>,
  ignored: ReadonlyArray<readonly [line: number, message: string | RegExp]>,
];

const frontmatter: ReadonlyArray<FrontmatterRow> = [
  ["one tag", "tags: ops", { title: "Guide", tags: ["ops"] }, []],
  ["a list of tags", "tags: [ops, 2026]", { title: "Guide", tags: ["ops", "2026"] }, []],
  ["a number as the title", "title: 2026", { title: "2026", tags: [] }, []],
  ["empty fields", "title:\ntype:\nstatus: ''\ntags:", { title: "Guide", tags: [] }, []],
  [
    "any type and status",
    "type: runbook\nstatus: live",
    { title: "Guide", type: "runbook", status: "live", tags: [] },
    [],
  ],
  [
    "a field that is a mapping",
    "type: guide\nstatus: {live: true}",
    { title: "Guide", type: "guide", tags: [] },
    [[3, "status must be text, so it is ignored"]],
  ],
  [
    "a tag that is a list",
    "tags:\n  - ops\n  - [a]",
    { title: "Guide", tags: ["ops"] },
    [[4, "tags[1] must be text, so it is ignored"]],
  ],
  [
    "invalid YAML",
    "title: Tack: the plan\nstatus: live",
    { title: "Guide", tags: [] },
    [[2, /^the frontmatter cannot be read, so it is ignored: /]],
  ],
  [
    "a repeated field",
    "title: One\ntitle: Two",
    { title: "Guide", tags: [] },
    [[3, /^the frontmatter cannot be read, so it is ignored: /]],
  ],
];

/**
 * The imports of a document beside a healthy one, the documents the reader skips for them, and the file and
 * line of each import the check reports.
 */
type ImportRow = readonly [
  name: string,
  imports: string,
  files: Readonly<Record<string, string>>,
  skipped: ReadonlyArray<string>,
  reported: ReadonlyArray<readonly [file: string, line: number]>,
];

const importing = "importing.mdx";
const imports: ReadonlyArray<ImportRow> = [
  ["no import", "", {}, [], []],
  ["the reader's own components", 'import { Icon } from "@tackup/docs"', {}, [], []],
  ["a package the reader provides", 'import { useMDXComponents } from "@mdx-js/react"', {}, [], []],
  [
    "a module and a stylesheet",
    'import { a } from "./_a"\nimport "./_a.css"',
    {
      "_a.ts": 'import { b } from "./_b.ts";\nexport const a = b;\n',
      "_b.ts": "export const b = 1;\n",
      "_a.css": ".a {}\n",
    },
    [],
    [],
  ],
  ["a missing file", 'import { a } from "./gone.ts"', {}, [importing], [[importing, 3]]],
  ["a missing stylesheet", 'import "./gone.css"', {}, [importing], [[importing, 3]]],
  ["a missing re-export", 'export { a } from "./gone.ts"', {}, [importing], [[importing, 3]]],
  [
    "a missing package",
    'import { a } from "tack-missing-package"',
    {},
    [importing],
    [[importing, 3]],
  ],
  ["an absolute path", 'import { a } from "/elsewhere/a.ts"', {}, [importing], [[importing, 3]]],
  [
    "a file outside the source",
    'import { a } from "../../a.ts"',
    { "../../a.ts": "export const a = 1;\n" },
    [importing],
    [[importing, 3]],
  ],
  [
    "a module that does not compile, on the second line",
    'import "./_a.css"\nimport { a } from "./_a.ts"',
    { "_a.css": ".a {}\n", "_a.ts": "export const a = {{{;\n" },
    [importing],
    [[importing, 4]],
  ],
  [
    "a module whose own import is missing",
    'import { a } from "./_a.ts"',
    { "_a.ts": 'export { a } from "./gone.ts";\n' },
    [importing],
    [[importing, 3]],
  ],
  [
    "a fragment two documents include, with a missing package",
    'import Part from "./_part.mdx"\n\n<Part />',
    {
      "_part.mdx": 'Part.\n\nimport { a } from "tack-missing-package"\n',
      "other.mdx": 'import Part from "./_part.mdx"\n\n<Part />\n',
    },
    [importing, "other.mdx"],
    [["_part.mdx", 3]],
  ],
  [
    "a fragment with a missing file",
    'import Part from "./_part.mdx"',
    { "_part.mdx": 'Part.\n\nexport * from "./gone.ts"\n' },
    [importing],
    [["_part.mdx", 3]],
  ],
  [
    "a module that imports an absolute path",
    'import { a } from "./_a.ts"',
    { "_a.ts": 'export { a } from "/elsewhere/a.ts";\n' },
    [importing],
    [[importing, 3]],
  ],
  [
    "an installed package that does not compile",
    'import { a } from "tack-broken-package"',
    {
      "../node_modules/tack-broken-package/package.json":
        '{"name": "tack-broken-package", "main": "index.js"}',
      "../node_modules/tack-broken-package/index.js": "export const a = {{{;\n",
    },
    [importing],
    [[importing, 3]],
  ],
];

it.layer(LiveTestLayer)("the rules the source check and the reader share", (test) => {
  test.effect.each(settings)(
    "both give one answer on reader settings with %s",
    ([, accepted, reader]) =>
      Effect.gen(function* () {
        const { source } = yield* teamSource(reader, linkedFiles);
        const report = yield* checkWithDocs(source);
        const refused = report.findings.filter(({ severity }) => severity === "error");
        const corpus = yield* loadHandbook(source);

        expect(refused.map(({ message }) => message)).toEqual(
          corpus.issues.map(({ message }) => message),
        );
        expect(refused.map(({ code }) => code)).toEqual(
          accepted ? [] : ["reader-settings-invalid"],
        );
        expect(corpus.pages.map(({ relativePath }) => relativePath)).toEqual(
          accepted ? ["guide.md"] : [],
        );
      }),
  );

  test.effect.each(frontmatter)("both read frontmatter with %s", ([, fields, metadata, ignored]) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { source } = yield* teamSource("", {
        "docs/guide.md": `---\n${fields}\n---\n\n# Guide\n`,
      });
      const report = yield* checkWithDocs(source);
      const corpus = yield* loadHandbook(source);

      expect(corpus.issues).toEqual([]);
      expect(corpus.pages.map((page) => page.metadata)).toEqual([metadata]);
      expect(report.summary.errors).toBe(0);
      expect(
        report.findings.map(({ code, severity, file, line, message }) => ({
          code,
          severity,
          file,
          line,
          message,
        })),
      ).toEqual(
        ignored.map(([line, message]) => ({
          code: "metadata-unreadable",
          severity: "warning",
          file: path.join(source, "docs", "guide.md"),
          line,
          message: typeof message === "string" ? message : expect.stringMatching(message),
        })),
      );
    }),
  );

  test.effect.each(imports)(
    "both leave out the same documents for %s, with one reason",
    ([, imported, files, skipped, reported]) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const { source } = yield* teamSource("", {
          "docs/importing.mdx": `# Import\n\n${imported}\n`,
          ...Object.fromEntries(
            Object.entries(files).map(([name, text]) => [path.join("docs", name), text]),
          ),
        });
        const docs = path.join(source, "docs");
        const report = yield* checkWithDocs(source);
        const corpus = yield* loadHandbook(source);

        expect(corpus.issues.map(({ code, path: file }) => [code, file])).toEqual(
          skipped.map((name) => ["document-load", path.join(docs, name)]),
        );
        expect(corpus.pages.map(({ relativePath }) => relativePath)).toEqual(
          [
            "guide.md",
            importing,
            ...(files["other.mdx"] === undefined ? [] : ["other.mdx"]),
          ].filter((name) => skipped.includes(name) === false),
        );
        expect(
          report.findings.map(({ code, severity, file, line }) => ({ code, severity, file, line })),
        ).toEqual(
          reported.map(([name, line]) => ({
            code: "document-load",
            severity: "error",
            file: path.join(docs, name),
            line,
          })),
        );
        // The reader's reason ends on the check's, after the place of the import.
        corpus.issues.forEach(({ message }) =>
          expect(
            report.findings.some((finding) =>
              message.endsWith(`${finding.file}:${finding.line}: ${finding.message}`),
            ),
            message,
          ).toBe(true),
        );
      }),
  );

  test.effect(
    "without the docs package, the check reports a missing file and warns that the rest was not checked",
    () =>
      Effect.gen(function* () {
        const { source, declaration } = yield* teamSource("", {
          "docs/importing.mdx": '# Import\n\nimport { a } from "./gone.ts"\n',
        });
        const live = yield* ReaderCorpus;
        const report = yield* checkWithDocs(source).pipe(
          Effect.provideService(ReaderCorpus, {
            ...live,
            checkResource: (entry) =>
              live
                .checkResource(entry)
                .pipe(Effect.map((check) => ({ ...check, importsChecked: false }))),
          }),
        );

        const unchecked = { code: "document-imports-unchecked", severity: "warning" };
        expect(report.findings).toHaveLength(3);
        // One warning for each docs entry, at the line that declares it.
        expect(report.findings).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ code: "document-load", severity: "error", line: 3 }),
            expect.objectContaining({ ...unchecked, file: declaration, line: 8 }),
            expect.objectContaining({ ...unchecked, file: declaration, line: 10 }),
          ]),
        );
      }),
  );

  test.effect("the check places a refused setting at its line, in the file that holds it", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const inline = yield* teamSource(
        "\n      content:\n        - root: docs\n      metadata: {}",
      );
      const nested = yield* teamSource(
        "\n      content:\n        - root: docs\n        - root: docs\n          bogus: 1",
      );
      const linked = yield* teamSource("metadata.yaml", linkedFiles);
      const refusals = (source: string) =>
        checkWithDocs(source).pipe(
          Effect.map(({ findings }) =>
            findings.map(({ file, line, message }) => ({ file, line, message })),
          ),
        );

      expect(yield* refusals(inline.source)).toEqual([
        {
          file: inline.declaration,
          line: 15,
          message: `${inline.declaration}: reader.metadata: Expected no excess property`,
        },
      ]);
      expect(yield* refusals(nested.source)).toEqual([
        {
          file: nested.declaration,
          line: 16,
          message: `${nested.declaration}: reader.content[1].bogus: Expected no excess property`,
        },
      ]);
      const file = path.join(linked.source, "metadata.yaml");
      expect(yield* refusals(linked.source)).toEqual([
        { file, line: 3, message: `${file}: metadata: Expected no excess property` },
      ]);
    }),
  );
});

/** `reader` blocks no reader accepts, of every shape. */
const unusable = [
  "null",
  "3",
  "[content]",
  "missing.yaml",
  JSON.stringify({ metadata: { preset: "working-docs" } }),
];

/** A machine with an initialized state, on which `tack` runs. */
const machine = Effect.fnUntraced(function* (root: string) {
  const path = yield* Path.Path;
  const tack = (...words: ReadonlyArray<string>) =>
    runTackInProcess(["--json", ...words], {
      cwd: root,
      home: path.join(root, "home"),
      state: path.join(root, "state"),
    }).pipe(Effect.map(({ exitCode, stdout }) => ({ exitCode, envelope: decodeEnvelope(stdout) })));
  yield* (yield* FileSystem.FileSystem).makeDirectory(path.join(root, "home"));
  yield* tack("state", "init");
  return tack;
});

it.layer(LiveTestLayer)("a reader block, by the state of the docs extension", (test) => {
  test.effect.each(unusable)(
    "breaks nothing while docs is off, and the check says it did not read it: %s",
    (reader) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const { root, source, declaration } = yield* teamSource(reader);
        // The run fails if anything asks for an extension's code, as when none is installed.
        const modules = yield* ExtensionModules;
        const none = ExtensionModules.of({
          ...modules,
          load: (id) => Effect.die(new Error(`The core loaded the ${id} extension.`)),
        });
        yield* Effect.gen(function* () {
          const tack = yield* machine(root);
          const { exitCode, envelope } = yield* tack("source", "check", source);

          expect(exitCode).toBe(0);
          expect(envelope).toMatchObject({
            status: "success",
            result: {
              summary: { errors: 0, warnings: 0 },
              checks: expect.arrayContaining([
                expect.objectContaining({ kind: "source", path: source }),
                expect.objectContaining({ kind: "profile", path: path.join(source, "ci.yaml") }),
              ]),
            },
            diagnostics: [
              {
                code: "extension-needed",
                severity: "info",
                message:
                  "The check found 2 documents, which the docs extension checks, and it is off on this machine. Run tack extension enable docs to check their figures, icons, components, imports and frontmatter, and any reader settings.",
              },
            ],
          });
          const added = yield* tack("source", "add", source, "--apply");
          expect(added.exitCode).toBe(0);
          const catalog = yield* tack("catalog");
          expect(JSON.stringify(catalog.envelope.result)).not.toContain("quarantined-");
          expect(catalog.envelope).toMatchObject({
            result: {
              resources: expect.arrayContaining(
                ["skill:review", "agent:reviewer", "hook:batches", "docs:handbook"].map((name) => {
                  const [kind, resource] = name.split(":");
                  return expect.objectContaining({
                    address: expect.objectContaining({ kind, name: resource }),
                  });
                }),
              ),
            },
          });
          // Its own mistakes are still errors.
          const fileSystem = yield* FileSystem.FileSystem;
          yield* fileSystem.remove(path.join(source, "ci.yaml"));
          expect((yield* tack("source", "check", source)).exitCode).toBe(1);
          expect(yield* fileSystem.exists(declaration)).toBe(true);
        }).pipe(Effect.provideService(ExtensionModules, none));
      }),
  );

  test.effect("fails the check while docs is on, with the reader's package installed or not", () =>
    Effect.gen(function* () {
      const { root, source, declaration } = yield* teamSource('{"metadata": {}}');
      const missing = Installation.of({
        kind: "npm",
        payloadPackage: () => Effect.succeed({ _tag: "missing" as const }),
        crashPoint: () => Effect.void,
      });
      const tack = yield* machine(root);
      yield* tack("extension", "enable", "docs");
      const check = tack("source", "check", source);
      const installed = yield* check;

      expect(installed.exitCode).toBe(1);
      expect(installed.envelope).toMatchObject({
        result: {
          findings: [
            {
              code: "reader-settings-invalid",
              severity: "error",
              message: `${declaration}: reader.metadata: Expected no excess property`,
            },
          ],
        },
      });
      const without = yield* check.pipe(Effect.provideService(Installation, missing));
      expect(without).toEqual(installed);
    }),
  );
});
