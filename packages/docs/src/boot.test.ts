import { checksOf } from "./source.test-support.ts";
import { mkdir, realpath, symlink } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { scratchFolder, seedFiles, testFolder } from "@tackup/test-kit/folders";
import { readerBoot } from "./boot.ts";
import { checkFigures } from "./figures/check.ts";
import { generatedCorpus } from "./generated-corpus.test-support.ts";
import { loadProjectCorpus } from "./project-corpus.ts";
import { readerRoutes } from "./routes.ts";
import type { ReaderProjectCorpus, ReaderProjectInput } from "./types.ts";

let input: ReaderProjectInput;
let corpus: ReaderProjectCorpus;

beforeAll(async () => {
  const folder = await scratchFolder();
  // The project is reached through a link, so a loaded resource's real path differs from it.
  await mkdir(join(folder.root, "real"));
  await symlink(join(folder.root, "real"), join(folder.root, "link"));
  input = await generatedCorpus(join(folder.root, "link"), 3);
  corpus = await loadProjectCorpus({
    ...input,
    resources: [
      ...input.resources,
      { ...input.resources[0]!, name: "gone", directoryPath: join(input.project.root, "gone") },
    ],
  });
  return folder.remove;
});

describe("readerBoot", () => {
  it("names the project and lists every attached resource, loaded or not", async () => {
    const boot = readerBoot({
      checksOf,
      input,
      corpus,
      generation: "generation-one",
      token: "session",
      checkout: { kind: "branch", name: "feat/billing-export" },
      version: "0.1.0+dev",
    });
    const sourcePath = await realpath(input.project.root);
    expect(sourcePath).not.toBe(input.project.root);

    expect(boot).toMatchObject({
      projectRoot: input.project.root,
      project: { name: "Generated notes" },
      checkout: { kind: "branch", name: "feat/billing-export" },
      version: "0.1.0+dev",
      complete: false,
      token: "session",
    });
    expect(boot.resources).toEqual([
      {
        sourceRegistrationId: "generated",
        name: "notes",
        sourcePath,
        directoryPath: join(sourcePath, "docs"),
      },
      {
        sourceRegistrationId: "generated",
        name: "gone",
        sourcePath: input.project.root,
        directoryPath: join(input.project.root, "gone"),
      },
    ]);
    expect(boot.pages).toHaveLength(3);
    expect(boot.issues).toEqual(corpus.issues);
  });

  it("boots with the revision the status route reports for the same generation", () => {
    const boot = readerBoot({
      checksOf,
      input,
      corpus,
      generation: "generation-one",
      token: "session",
      checkout: null,
    });

    expect(boot.revision).toBe(
      readerRoutes({ token: "session", load: async () => corpus }).publish(boot, "generation-one"),
    );
  });

  it("keeps a project outside git without a checkout, and a reader without a version", () => {
    const boot = readerBoot({
      checksOf,
      input,
      corpus,
      generation: "one",
      token: "session",
      checkout: null,
    });

    expect(boot.checkout).toBeNull();
    expect("version" in boot).toBe(false);
  });

  it.each([
    [true, true],
    [false, undefined],
    [undefined, undefined],
  ])("says whether the session takes reviews (%s)", (reviews, expected) => {
    const boot = readerBoot({
      checksOf,
      input,
      corpus,
      generation: "one",
      token: "session",
      checkout: null,
      reviews,
    });
    expect(boot.reviews).toBe(expected);
  });

  it("lists what the reader cannot use of the served pages for the issue popover", () => {
    const [first, ...rest] = corpus.pages;
    if (first === undefined) throw new Error("Missing document");
    const withIcon = {
      ...first,
      path: first.path.replace(/\.mdx?$/, ".mdx"),
      source: '---\nstatus: [a]\n---\n\n<Icon name="home" />\n\n<Term>bare</Term>\n',
    };
    const boot = readerBoot({
      checksOf,
      input,
      corpus: { ...corpus, pages: [withIcon, ...rest] },
      generation: "one",
      token: "session",
      checkout: null,
    });

    expect(boot.iconIssues).toEqual([
      {
        path: withIcon.path,
        line: 5,
        name: "home",
        message: 'unknown icon "home": Lucide renamed it "house"',
        suggestions: ["house"],
      },
    ]);
    expect(boot.componentIssues).toEqual([
      {
        path: withIcon.path,
        line: 7,
        component: "Term",
        message: 'a Term needs its definition, such as title="A folder Tack reads"',
      },
    ]);
    expect(boot.metadataIssues).toEqual([
      { path: withIcon.path, line: 2, message: "status must be text, so it is ignored" },
    ]);
    expect(
      readerBoot({ checksOf, input, corpus, generation: "one", token: "s", checkout: null })
        .iconIssues,
    ).toEqual([]);
  });

  it("lists for the issue popover the ignored frontmatter the document check reports", async () => {
    const root = await realpath(await testFolder());
    await seedFiles(root, {
      "field.md": "---\nstatus: {a: b}\ntags: [ops, [a]]\n---\n\n# Field\n",
      "invalid.mdx": "---\ntitle: Tack: the plan\n---\n\n# Invalid\n",
      "sound.md": "---\ntitle: 2026\ntags: ops\n---\n",
    });
    const own: ReaderProjectInput = {
      project: { name: "demo", root },
      resources: [
        { sourceRegistrationId: "team", name: "notes", sourcePath: root, directoryPath: root },
      ],
      issues: [],
    };
    const boot = readerBoot({
      checksOf,
      input: own,
      corpus: await loadProjectCorpus(own),
      generation: "one",
      token: "session",
      checkout: null,
    });
    const { documents } = await checkFigures([root]);

    expect(boot.metadataIssues).toHaveLength(3);
    expect(boot.metadataIssues).toEqual(
      documents.flatMap(({ path, metadataIssues }) =>
        metadataIssues.map((issue) => ({ path, ...issue })),
      ),
    );
  });

  it("names each archive folder by its resource and its path inside the docs directory", () => {
    const resources = corpus.resources.map((entry) =>
      entry.settings === undefined
        ? entry
        : {
            ...entry,
            settings: {
              ...entry.settings,
              navigation: {
                ...entry.settings.navigation,
                archive: [join(entry.resource.directoryPath, "old", "2024")],
              },
            },
          },
    );
    const boot = readerBoot({
      checksOf,
      input,
      corpus: { ...corpus, resources },
      generation: "one",
      token: "session",
      checkout: null,
    });

    expect(boot.archive).toEqual([`generated:notes:${join("old", "2024")}`]);
  });
});
