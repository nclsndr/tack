import { encodeStateFixture } from "#test/support/state-fixture.ts";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { scratchFolder, testFolder } from "@tackup/test-kit/folders";
import { Effect, Exit } from "effect";
import { exitCodeForEnvelope } from "../../src/cli/envelope/public-outcome.ts";
import {
  ReaderCorpus,
  ReaderSearchError,
  type ReaderCorpusService,
} from "@tackup/extension-docs/services/reader-corpus";
import { ReaderCorpusLive } from "@tackup/extension-docs/platform";
import { readerCacheDirectory } from "@tackup/extension-docs/docs-reader-cache";
import { Git } from "../../src/services/git.ts";

import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";

const unusedGit = Git.of({
  resolveCommonDirectory: () => Effect.die("Search must not discover registrations"),
  ignoredOrTracked: () => Effect.die("Search must not read ignore rules"),
  listWorktrees: () => Effect.die("Search must not discover other worktrees"),
});
const runSearch = Effect.fnUntraced(function* (args: string[], corpus: ReaderCorpusService) {
  const suppliedRoot = args[args.indexOf("--cwd") + 1];
  const root =
    args.includes("--cwd") && suppliedRoot !== undefined && suppliedRoot !== "/tmp/selected"
      ? suppliedRoot
      : (yield* Effect.acquireRelease(
          Effect.promise(() => scratchFolder()),
          (folder) => Effect.promise(folder.remove),
        )).root;
  yield* Effect.promise(async () => {
    await mkdir(join(root, "docs"), { recursive: true });
    await writeFile(
      join(root, "tack.yaml"),
      "version: 1\nname: demo\ndocs:\n  - name: docs\n    path: docs\n" +
        (args.includes("--config") ? "    reader: custom.yaml\n" : ""),
    );
    await writeFile(
      join(root, "state.json"),
      encodeStateFixture({
        version: 1,
        data: {
          enabledExtensions: ["docs"],
          sources: [{ id: "00000000-0000-4000-8000-000000000001", canonicalPath: root }],
          projects: [{ name: "demo", gitCommonDirectory: join(root, "git"), roots: [root] }],
          docsProjects: [
            {
              projectName: "demo",
              attachments: [
                {
                  sourceRegistrationId: "00000000-0000-4000-8000-000000000001",

                  name: "docs",
                },
              ],
            },
          ],
        },
      }),
    );
  });
  const registeredArgs = [
    "--state-dir",
    root,
    ...args.filter(
      (value, index) =>
        value !== "--cwd" &&
        args[index - 1] !== "--cwd" &&
        value !== "--config" &&
        args[index - 1] !== "--config",
    ),
    "--project",
    "demo",
  ];
  const {
    exit,
    stdout: output,
    stderr,
  } = yield* runHost({ args: ["--json", ...registeredArgs], git: unusedGit }).pipe(
    Effect.provideService(ReaderCorpus, corpus),
    Effect.provide(LiveTestLayer),
  );
  expect(output.trim().split("\n")).toHaveLength(1);
  expect(stderr).toBe("");
  const envelope = decodeEnvelope(output);
  return { envelope, exit };
});

it.effect("searches the registered project corpus without Git discovery or reader startup", () =>
  Effect.gen(function* () {
    const calls: string[] = [];
    const corpus = ReaderCorpus.of({
      checkFigures: () => Effect.die("the figure check is not used here"),
      checkSettings: () => Effect.die("the settings check is not used here"),
      loadProject: (input) => {
        calls.push(input.project.name);
        return Effect.succeed({ pages: [], resources: [], issues: [], complete: true });
      },
    });
    const { envelope, exit } = yield* runSearch(
      ["docs", "search", "unmatched", "--cwd", "/tmp/selected", "--config", "custom.yaml"],
      corpus,
    );
    expect(Exit.isSuccess(exit)).toBe(true);
    expect(envelope).toMatchObject({
      command: "docs search",
      classification: "success",
      applied: null,
      plan: null,
      result: {
        project: { name: "demo" },
        complete: true,
        query: "unmatched",
        limit: 10,
        total: 0,
        truncated: false,
        hits: [],
      },
    });
    expect(calls).toEqual(["demo"]);
  }),
);

it.effect("loads search and list from the project's reader cache, which only a session holds", () =>
  Effect.gen(function* () {
    const caches: Array<string | undefined> = [];
    const corpus = ReaderCorpus.of({
      checkFigures: () => Effect.die("the figure check is not used here"),
      checkSettings: () => Effect.die("the settings check is not used here"),
      loadProject: (input, cacheDirectory) => {
        // The fixture's state folder is the project's root.
        caches.push(
          cacheDirectory === readerCacheDirectory(input.project.root, input.project)
            ? "the project's reader cache"
            : cacheDirectory,
        );
        return Effect.succeed({ pages: [], resources: [], issues: [], complete: true });
      },
    });

    yield* runSearch(["docs", "search", "anything"], corpus);
    yield* runSearch(["docs", "list"], corpus);

    expect(caches).toEqual(["the project's reader cache", "the project's reader cache"]);
  }),
);

it.effect("leaves the mount path out of a hit whose resource has none", () =>
  Effect.gen(function* () {
    const page = (relativePath: string, resource?: { sourceRegistrationId: string }) => ({
      id: relativePath,
      path: `/Users/ada/notes/${relativePath}`,
      relativePath,
      route: `/${relativePath}`,
      title: "Ownership",
      metadata: { title: "Ownership", tags: [] },
      blocks: [],
      imports: [],
      searchText: "ownership",
      source: "ownership",
      ...(resource === undefined
        ? {}
        : { resource: { ...resource, name: "docs", sourcePath: "/Users/ada/notes" } }),
    });
    const corpus = ReaderCorpus.of({
      checkFigures: () => Effect.die("the figure check is not used here"),
      checkSettings: () => Effect.die("the settings check is not used here"),
      loadProject: () =>
        Effect.succeed({
          // One page has no resource, the other a resource whose source has no label.
          pages: [
            page("loose.md"),
            page("unlabeled.md", {
              sourceRegistrationId: "00000000-0000-4000-8000-000000000002",
            }),
          ],
          resources: [],
          issues: [],
          complete: true,
        }),
    });
    const { envelope } = yield* runSearch(["docs", "search", "ownership"], corpus);
    expect(envelope).toMatchObject({ result: { total: 2 } });
    const { result } = envelope;
    expect(JSON.stringify(result)).not.toContain("mountPath");
  }),
);

it.effect(
  "classifies search loading failures and rejects invalid invocations before corpus access",
  () =>
    Effect.gen(function* () {
      for (const kind of ["configuration", "read"] as const) {
        const corpus = ReaderCorpus.of({
          checkFigures: () => Effect.die("the figure check is not used here"),
          checkSettings: () => Effect.die("the settings check is not used here"),
          loadProject: () =>
            Effect.fail(
              new ReaderSearchError({ kind, message: "Cannot load the declared corpus" }),
            ),
        });
        const { envelope, exit } = yield* runSearch(["docs", "search", "ownership"], corpus);
        expect(Exit.isFailure(exit)).toBe(true);
        expect(envelope).toMatchObject({
          command: "docs search",
          classification: kind === "configuration" ? "invalid-configuration" : "internal",
          diagnostics: [
            {
              code: kind === "configuration" ? "reader-configuration" : "reader-search-read",
              message: "Cannot load the declared corpus",
            },
          ],
        });
        expect(exitCodeForEnvelope(envelope)).toBe(kind === "configuration" ? 2 : 3);
      }
      const unused = ReaderCorpus.of({
        checkFigures: () => Effect.die("the figure check is not used here"),
        checkSettings: () => Effect.die("the settings check is not used here"),
        loadProject: () => Effect.die("Invalid query must not load corpus"),
      });
      const invalid = yield* runSearch(["docs", "search", " "], unused);
      expect(invalid.envelope.classification).toBe("invalid-invocation");
      expect(exitCodeForEnvelope(invalid.envelope)).toBe(2);
    }),
);

it.effect("searches only configured saved documents and reloads imported contributor edits", () =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(() => testFolder());
    {
      yield* Effect.promise(async () => {
        await mkdir(join(root, "docs"));
        await writeFile(
          join(root, "custom.yaml"),
          Bun.YAML.stringify({
            content: [{ root: "docs", include: ["**/*.mdx"], exclude: ["hidden.mdx"] }],
          }),
        );
        await writeFile(
          join(root, "docs", "page.mdx"),
          '---\ntitle: Decisions\ntype: spec\nstatus: active\n---\n\nimport { content } from "./_data.ts";\n\n<Example content={content} />\n',
        );
        await writeFile(
          join(root, "docs", "_data.ts"),
          'export const content = "ownership alpha";\n',
        );
        await writeFile(
          join(root, "docs", "hidden.mdx"),
          "---\ntitle: ownership hidden\n---\nHidden ownership.\n",
        );
      });
      const corpus = yield* ReaderCorpus;
      const args = [
        "docs",
        "search",
        "ownership alpha",
        "--cwd",
        root,
        "--config",
        "custom.yaml",
        "--type",
        "spec",
        "--status",
        "active",
      ];
      const first = yield* runSearch(args, corpus);
      expect(first.envelope).toMatchObject({
        classification: "success",
        result: {
          kind: "reader-search",
          total: 1,
          hits: [
            {
              // The source label `demo` and the resource `docs` name the mount in every root.
              document: { relativePath: "page.mdx", mountPath: ".tack/docs/demo/docs/page.mdx" },
              matches: [
                {
                  excerpt: expect.stringContaining("ownership alpha"),
                  source: { path: join(root, "docs", "page.mdx"), startLine: 9, endLine: 9 },
                  contributors: [
                    {
                      path: join(root, "docs", "_data.ts"),
                      startLine: 1,
                      endLine: 1,
                      kind: "data",
                    },
                  ],
                },
              ],
            },
          ],
        },
      });
      yield* Effect.promise(() =>
        writeFile(join(root, "docs", "_data.ts"), 'export const content = "ownership beta";\n'),
      );
      expect((yield* runSearch(args, corpus)).envelope).toMatchObject({
        result: { total: 0, hits: [] },
      });
      const revised = yield* runSearch(
        ["docs", "search", "ownership beta", "--cwd", root, "--config", "custom.yaml"],
        corpus,
      );
      expect(revised.envelope).toMatchObject({ result: { total: 1 } });
      // Search only reads the reader cache: a project never served gets none.
      expect(yield* Effect.promise(() => readdir(root))).not.toContain("cache");
    }
  }).pipe(Effect.provide(ReaderCorpusLive)),
);
