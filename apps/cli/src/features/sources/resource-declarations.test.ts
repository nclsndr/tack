import { agentText, bareSkillText, declare, seedSource } from "#test/support/source-tree.ts";
import { resolveCatalogAt } from "#test/support/snapshot-helpers.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { readState, type StateOptions } from "../../services/state-store.ts";

import { inspectSources, registerSource } from "./source.ts";
import { declaredSkillsFolders } from "./resource-declarations.ts";
import { relativeLink, withStateFixture } from "#test/support/state-fixture.ts";

type Fixture = { readonly root: string; readonly options: StateOptions };

const withSource = <A, E, R>(
  declaration: string,
  files: Readonly<Record<string, string>>,
  use: (fixture: Fixture) => Effect.Effect<A, E, R>,
) =>
  withStateFixture(({ options, root }) =>
    seedSource(`${root}/source`, { "tack.yaml": declaration, ...files }).pipe(
      Effect.flatMap((source) => use({ root: source, options })),
    ),
  );

const catalogOf = (fixture: Fixture) =>
  Effect.gen(function* () {
    yield* registerSource(fixture.options, { sourcePath: fixture.root }).pipe(Effect.ignore);
    return yield* resolveCatalogAt(fixture.options);
  });

const resources = (catalog: Effect.Success<ReturnType<typeof resolveCatalogAt>>) =>
  catalog.entries
    .filter((entry) => entry.origin !== "builtin")
    .map(({ address }) => `${address.kind}/${address.name}`)
    .sort();

const quarantines = (catalog: Effect.Success<ReturnType<typeof resolveCatalogAt>>) =>
  catalog.quarantined.map(({ code, candidateKind }) => `${candidateKind ?? "-"}:${code}`).sort();

/**
 * Catalogs the source, which must be healthy, load exactly the resources `loads` (`kind/name`) and
 * quarantine exactly `quarantined` (`kind:code`).
 */
const expectCatalog =
  (loads: ReadonlyArray<string>, quarantined: ReadonlyArray<string> = []) =>
  (fixture: Fixture) =>
    Effect.gen(function* () {
      const catalog = yield* catalogOf(fixture);
      expect(catalog.unhealthySources).toEqual([]);
      expect(resources(catalog)).toEqual(loads);
      expect(quarantines(catalog)).toEqual(quarantined);
    });

/** Registers the source and returns what its inspection reports. */
const inspectionOf = (fixture: Fixture) =>
  Effect.gen(function* () {
    yield* registerSource(fixture.options, { sourcePath: fixture.root });
    const inspections = yield* inspectSources(yield* readState(fixture.options));
    return inspections.find(({ registration }) => registration.canonicalPath === fixture.root);
  });

it.layer(LiveTestLayer)("source resource declarations", (test) => {
  test.effect(
    "a source whose tack.yaml declares none of its kind folders is unhealthy and names each folder",
    () =>
      withSource(
        declare("old"),
        {
          "skills/adhd/SKILL.md": bareSkillText("adhd"),
          "agents/ship.md": agentText("ship"),
          "scripts/group/deploy.ts": "export {}",
        },
        (fixture) =>
          Effect.gen(function* () {
            const registered = yield* registerSource(fixture.options, {
              sourcePath: fixture.root,
            }).pipe(Effect.flip);
            expect(registered).toMatchObject({ code: "declaration-resources-undeclared" });
            const message = registered.message;
            expect(message).toContain("skills/");
            expect(message).toContain("agents/");
            expect(message).toContain("scripts/");
            expect(message).toContain("skills: [{ path: skills }]");
            expect(message).toContain("agents: [{ path: agents }]");
            expect(message).toContain("path: scripts/<file>.ts");
            expect(message).toContain("skills: []");
          }),
      ),
  );

  test.effect(
    "a registered source that stops declaring its folders turns unhealthy in the catalog",
    () =>
      withSource(declare("source"), { "skills/adhd/SKILL.md": bareSkillText("adhd") }, (fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          // Registered while declared, then the declaration loses its keys.
          yield* fs.writeFileString(
            path.join(fixture.root, "tack.yaml"),
            declare("source", "skills: [{ path: skills }]"),
          );
          yield* registerSource(fixture.options, { sourcePath: fixture.root });
          yield* fs.writeFileString(path.join(fixture.root, "tack.yaml"), declare("source"));
          const catalog = yield* resolveCatalogAt(fixture.options);
          expect(resources(catalog)).toEqual([]);
          expect(catalog.unhealthySources).toMatchObject([
            { issue: { code: "declaration-resources-undeclared" } },
          ]);
        }),
      ),
  );

  test.effect(
    "any resource key, even an empty list, makes a source with kind folders healthy",
    () =>
      withSource(
        declare("source", "skills: []"),
        { "skills/adhd/SKILL.md": bareSkillText("adhd") },
        expectCatalog([]),
      ),
  );

  test.effect("a docs-only source with a skills folder is unhealthy until it opts out", () =>
    withSource(
      declare("source", "docs:", "  - name: kb", "    path: notes"),
      { "skills/unrelated.txt": "x", "notes/a.md": "# A" },
      (fixture) =>
        Effect.gen(function* () {
          const error = yield* registerSource(fixture.options, {
            sourcePath: fixture.root,
          }).pipe(Effect.flip);
          expect(error).toMatchObject({ code: "declaration-resources-undeclared" });
        }),
    ),
  );

  test.effect("folder declarations find each kind through group folders and name them", () =>
    withSource(
      declare("source", "skills:", "  - path: skills", "agents:", "  - path: agents"),
      {
        "skills/00_group/alpha/SKILL.md": bareSkillText("alpha"),
        "skills/.hidden/beta/SKILL.md": bareSkillText("beta"),
        "agents/group/review.md": agentText("review"),
        "agents/ship.md": agentText("ship"),
        "agents/notes.txt": "ignored",
      },
      expectCatalog(["agent/review", "agent/ship", "skill/alpha", "skill/beta"]),
    ),
  );

  test.effect(
    "several skills folders load by their own names and a shared name quarantines both",
    () =>
      withSource(
        declare("source", "skills:", "  - path: skills", "  - path: vendor/skills"),
        {
          "skills/00_effect/pdf/SKILL.md": bareSkillText("pdf"),
          "skills/only-here/SKILL.md": bareSkillText("only-here"),
          "vendor/skills/pdf/SKILL.md": bareSkillText("pdf"),
          "vendor/skills/vendored/SKILL.md": bareSkillText("vendored"),
        },
        expectCatalog(
          ["skill/only-here", "skill/vendored"],
          ["skill:skill-address-duplicate", "skill:skill-address-duplicate"],
        ),
      ),
  );

  test.effect("a folder declaration and a single-skill declaration with one name clash", () =>
    withSource(
      declare("source", "skills:", "  - path: skills", "  - path: labs/pdf"),
      {
        "skills/pdf/SKILL.md": bareSkillText("pdf"),
        "skills/other/SKILL.md": bareSkillText("other"),
        "labs/pdf/SKILL.md": bareSkillText("pdf"),
      },
      expectCatalog(
        ["skill/other"],
        ["skill:skill-address-duplicate", "skill:skill-address-duplicate"],
      ),
    ),
  );

  test.effect("one skill declared alone loads, and patterns on it quarantine the entry", () =>
    withSource(
      declare(
        "source",
        "skills:",
        "  - path: labs/one-off",
        "  - path: labs/other",
        "    exclude: ['x']",
      ),
      {
        "labs/one-off/SKILL.md": bareSkillText("one-off"),
        "labs/other/SKILL.md": bareSkillText("other"),
      },
      expectCatalog(["skill/one-off"], ["skill:declaration-entry-invalid"]),
    ),
  );

  test.effect("single agent declarations are named by file", () =>
    withSource(
      declare(
        "source",
        "agents:",
        "  - path: prompts/review.md",
        "  - path: notes/team.md",
        "  - path: notes/folder",
        "    include: ['**/*.md']",
      ),
      {
        "prompts/review.md": agentText("review"),
        "notes/team.md": agentText("team"),
        "notes/folder/inner.md": agentText("inner"),
        "notes/folder/skip.txt": "skip",
      },
      // notes/team.md lies inside notes/folder's parent only, so there is no overlap.
      expectCatalog(["agent/inner", "agent/review", "agent/team"]),
    ),
  );

  test.effect("a skill folder is a leaf: a nested SKILL.md is content", () =>
    withSource(
      declare("source", "skills:", "  - path: skills"),
      {
        "skills/creator/SKILL.md": bareSkillText("creator"),
        "skills/creator/templates/example/SKILL.md": bareSkillText("example"),
      },
      expectCatalog(["skill/creator"]),
    ),
  );

  test.effect(
    "underscore folders mean nothing without a pattern, and a pattern excludes them",
    () =>
      withSource(
        declare("source", "skills:", "  - path: skills"),
        {
          "skills/kept/SKILL.md": bareSkillText("kept"),
          "skills/_archive/adhd/SKILL.md": bareSkillText("adhd"),
        },
        (fixture) =>
          Effect.gen(function* () {
            yield* expectCatalog(["skill/adhd", "skill/kept"])(fixture);
            yield* seedSource(fixture.root, {
              "tack.yaml": declare(
                "source",
                "skills:",
                "  - path: skills",
                "    exclude:",
                '      - "**/_*/**"',
              ),
              "skills/_archive/broken/SKILL.md": "no frontmatter",
            });
            yield* expectCatalog(["skill/kept"])(fixture);
          }),
      ),
  );

  test.effect("include and exclude select by path relative to the declared folder", () =>
    withSource(
      declare(
        "source",
        "skills:",
        "  - path: skills",
        "    include: ['00_effect/**', 'solo']",
        "    exclude: ['**/skip']",
        "agents:",
        "  - path: agents",
        "    include: ['group/*.md']",
        "    exclude: ['**/draft.md']",
      ),
      {
        "skills/00_effect/one/SKILL.md": bareSkillText("one"),
        "skills/00_effect/skip/SKILL.md": bareSkillText("skip"),
        "skills/solo/SKILL.md": bareSkillText("solo"),
        "skills/other/SKILL.md": bareSkillText("other"),
        "agents/group/keep.md": agentText("keep"),
        "agents/group/draft.md": agentText("draft"),
        "agents/top.md": agentText("top"),
      },
      expectCatalog(["agent/keep", "skill/one", "skill/solo"]),
    ),
  );

  test.effect.each([
    { case: "exclude: ['git']", loads: ["skill/apple", "skill/bear"] },
    { case: "exclude: ['git/']", loads: ["skill/apple", "skill/bear"] },
    { case: "include: ['git']", loads: ["skill/commit", "skill/push"] },
    // Exclude wins over include, whichever comes first.
    { case: "exclude: ['git/push']\n    include: ['git']", loads: ["skill/commit"] },
    { case: "include: ['git', 'git/push']\n    exclude: ['git/push']", loads: ["skill/commit"] },
    { case: "include: ['*']", loads: ["skill/apple", "skill/bear"] },
    { case: "include: ['[!a]*']", loads: ["skill/bear"] },
  ])("$case selects $loads", (row) =>
    withSource(
      declare("source", "skills:", "  - path: skills", `    ${row.case}`),
      {
        "skills/apple/SKILL.md": bareSkillText("apple"),
        "skills/bear/SKILL.md": bareSkillText("bear"),
        "skills/git/commit/SKILL.md": bareSkillText("commit"),
        "skills/git/push/SKILL.md": bareSkillText("push"),
      },
      expectCatalog(row.loads),
    ),
  );

  test.effect("a refused pattern quarantines its entry alone, naming the pattern and the fix", () =>
    withSource(
      declare(
        "source",
        "skills:",
        "  - path: skills",
        "  - path: empty",
        "    include: ['']",
        "  - path: negated",
        "    exclude: ['ok', '!git']",
        "agents:",
        "  - path: rooted",
        "    exclude: ['/draft']",
      ),
      {
        "skills/ok/SKILL.md": bareSkillText("ok"),
        "empty/one/SKILL.md": bareSkillText("one"),
        "negated/two/SKILL.md": bareSkillText("two"),
        "rooted/ship.md": agentText("ship"),
      },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(resources(catalog)).toEqual(["skill/ok"]);
          expect(quarantines(catalog)).toEqual([
            "agent:declaration-entry-invalid",
            "skill:declaration-entry-invalid",
            "skill:declaration-entry-invalid",
          ]);
          expect(catalog.quarantined.map(({ message }) => message)).toEqual([
            'The skills entry "empty" is invalid: The pattern is empty. Remove it, or write a path relative to the folder.\n  at ["include"][0]',
            'The skills entry "negated" is invalid: The pattern "!git" starts with "!". Write it without the "!" in include: a pattern never negates.\n  at ["exclude"][1]',
            'The agents entry "rooted" is invalid: The pattern "/draft" starts with "/". Write it relative to the folder, without the "/".\n  at ["exclude"][0]',
          ]);
          expect(catalog.unhealthySources).toEqual([]);
        }),
    ),
  );

  test.effect("an excluded folder is not entered, so its broken content is not reported", () =>
    withSource(
      declare("source", "agents:", "  - path: agents", "    exclude: ['**/_*/**']"),
      {
        "agents/ok.md": agentText("ok"),
        "agents/_old/---bad.md": "---\nnot: [valid\n---\n",
        "agents/group/_old/---bad.md": "---\nnot: [valid\n---\n",
      },
      expectCatalog(["agent/ok"]),
    ),
  );

  test.effect("an undeclared kind contributes nothing and reports no issue", () =>
    withSource(
      declare("source", "skills:", "  - path: skills"),
      {
        "skills/one/SKILL.md": bareSkillText("one"),
        "agents/ship.md": agentText("ship"),
        "scripts/run.ts": "export {}",
      },
      expectCatalog(["skill/one"]),
    ),
  );

  test.effect("each declared path violation quarantines only its entry with its own code", () =>
    withSource(
      declare(
        "source",
        "skills:",
        "  - path: ../shared/skills",
        "  - path: /abs/skills",
        "  - path: skills//double",
        "  - path: ./skills",
        "  - path: back\\slash",
        "  - path: escape",
        "  - path: vendor/skills",
        "  - path: skills/not-a-folder.txt",
        "  - path: skills",
        "agents:",
        "  - path: agents/not-markdown.txt",
        "  - path: agents/missing.md",
        "scripts:",
        "  - name: js",
        "    path: tools/report.js",
        "    description: Not typescript",
      ),
      {
        "skills/ok/SKILL.md": bareSkillText("ok"),
        "skills/not-a-folder.txt": "x",
        "agents/not-markdown.txt": "x",
        "tools/report.js": "x",
      },
      (fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const outside = path.join(path.dirname(fixture.root), "outside");
          yield* fs.makeDirectory(outside, { recursive: true });
          yield* fs.symlink(outside, path.join(fixture.root, "escape"));
          const catalog = yield* catalogOf(fixture);
          expect(resources(catalog)).toEqual(["skill/ok"]);
          expect(quarantines(catalog)).toEqual([
            "agent:declaration-path-missing",
            "agent:declaration-path-wrong-type",
            "script:declaration-path-wrong-type",
            "skill:declaration-path-invalid",
            "skill:declaration-path-invalid",
            "skill:declaration-path-invalid",
            "skill:declaration-path-invalid",
            "skill:declaration-path-invalid",
            "skill:declaration-path-missing",
            "skill:declaration-path-outside-source",
            "skill:declaration-path-wrong-type",
          ]);
          expect(catalog.unhealthySources).toEqual([]);
        }),
    ),
  );

  test.effect(
    "a declared path that names or lies inside the import staging folder is quarantined",
    () =>
      withSource(
        declare(
          "source",
          "skills:",
          "  - path: skills",
          "  - path: .tack-import-staging",
          "  - path: .tack-import-staging/pdf",
          "agents:",
          "  - path: .tack-import-staging/agents",
        ),
        {
          "skills/ok/SKILL.md": bareSkillText("ok"),
          ".tack-import-staging/skills/staged/SKILL.md": bareSkillText("staged"),
          ".tack-import-staging/pdf/SKILL.md": bareSkillText("pdf"),
          ".tack-import-staging/agents/ship.md": agentText("ship"),
        },
        (fixture) =>
          Effect.gen(function* () {
            const catalog = yield* catalogOf(fixture);
            expect(resources(catalog)).toEqual(["skill/ok"]);
            expect(quarantines(catalog)).toEqual([
              "agent:declaration-path-invalid",
              "skill:declaration-path-invalid",
              "skill:declaration-path-invalid",
            ]);
            expect(catalog.quarantined.map(({ message }) => message)).toEqual(
              expect.arrayContaining([expect.stringContaining(".tack-import-staging")]),
            );
          }),
      ),
  );

  test.effect(
    "the imports key is accepted as unknown and never changes health or the catalog",
    () =>
      withSource(
        declare(
          "source",
          "skills: [{ path: skills }]",
          "imports: not-a-list-the-catalog-never-reads",
        ),
        { "skills/ok/SKILL.md": bareSkillText("ok") },
        expectCatalog(["skill/ok"]),
      ),
  );

  test.effect("entries that do not decode are quarantined alone", () =>
    withSource(
      declare(
        "source",
        "skills:",
        "  - path: skills",
        "  - pth: typo",
        "  - path: skills",
        "    unknown: 1",
        "  - just-a-string",
        "agents: not-a-list",
        "scripts:",
        "  - name: Bad Name",
        "    path: tools/run.ts",
        "    description: Bad name",
        "  - name: nodesc",
        "    path: tools/run.ts",
      ),
      { "skills/ok/SKILL.md": bareSkillText("ok"), "tools/run.ts": "export {}" },
      expectCatalog(
        ["skill/ok"],
        [
          "agent:declaration-entry-invalid",
          "script:declaration-entry-invalid",
          "script:declaration-entry-invalid",
          "skill:declaration-entry-invalid",
          "skill:declaration-entry-invalid",
          "skill:declaration-entry-invalid",
        ],
      ),
    ),
  );

  test.effect("overlapping declarations are all quarantined, across kinds, docs included", () =>
    withSource(
      declare(
        "source",
        "skills:",
        "  - path: skills",
        "  - path: skills/vendor",
        "  - path: lone",
        "agents:",
        "  - path: skills/vendor",
        "  - path: ctx",
        "docs:",
        "  - name: kb",
        "    path: skills",
      ),
      {
        "skills/a/SKILL.md": bareSkillText("a"),
        "skills/vendor/b/SKILL.md": bareSkillText("b"),
        "lone/SKILL.md": bareSkillText("lone"),
        "ctx/x.md": agentText("x"),
      },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(resources(catalog)).toEqual(["agent/x", "skill/lone"]);
          const overlaps = catalog.quarantined.filter(
            ({ code }) => code === "declaration-path-overlap",
          );
          expect(
            quarantines(catalog).filter((code) => code.endsWith(":declaration-path-overlap")),
          ).toEqual([
            "agent:declaration-path-overlap",
            "docs:declaration-path-overlap",
            "skill:declaration-path-overlap",
            "skill:declaration-path-overlap",
          ]);
          expect(overlaps.every(({ message }) => message.includes("skills"))).toBe(true);
        }),
    ),
  );

  test.effect("overlap is found through a declared symlink inside the source", () =>
    withSource(
      declare("source", "skills:", "  - path: lib/skills", "  - path: shared"),
      { "lib/skills/a/SKILL.md": bareSkillText("a") },
      (fixture) =>
        Effect.gen(function* () {
          yield* relativeLink(`${fixture.root}/shared`, `${fixture.root}/lib/skills`);
          yield* expectCatalog(
            [],
            ["skill:declaration-path-overlap", "skill:declaration-path-overlap"],
          )(fixture);
        }),
    ),
  );

  test.effect.each([
    {
      case: "a folder the outer entry excludes",
      lines: [
        "skills:",
        "  - path: skills",
        '    exclude: ["vendor/**"]',
        "  - path: skills/vendor",
      ],
      loads: ["skill/a", "skill/b"],
    },
    {
      case: "one skill below a folder the outer entry excludes",
      lines: [
        "skills:",
        "  - path: skills",
        '    exclude: ["**/vendor/**"]',
        "  - path: skills/vendor/b",
      ],
      loads: ["skill/a", "skill/b"],
    },
    {
      case: "one skill below a folder the outer entry excludes by its plain name",
      lines: [
        "skills:",
        "  - path: skills",
        '    exclude: ["vendor"]',
        "  - path: skills/vendor/b",
      ],
      loads: ["skill/a", "skill/b"],
    },
    {
      case: "a script file the outer entry excludes",
      lines: [
        "agents:",
        "  - path: tools",
        '    exclude: ["run.ts"]',
        "scripts:",
        "  - name: run",
        "    path: tools/run.ts",
        "    description: Run",
      ],
      loads: ["agent/notes", "script/run"],
    },
    {
      case: "a docs folder",
      lines: [
        "skills:",
        "  - path: skills",
        '    exclude: ["vendor/**"]',
        "docs:",
        "  - name: kb",
        "    path: skills/vendor",
      ],
      loads: ["docs/kb", "skill/a"],
    },
  ])("an outer exclude that prunes $case ends the overlap", (row) =>
    withSource(
      declare("source", ...row.lines),
      {
        "skills/a/SKILL.md": bareSkillText("a"),
        "skills/vendor/b/SKILL.md": bareSkillText("b"),
        "tools/run.ts": "export {}",
        "tools/notes.md": agentText("notes"),
      },
      expectCatalog(row.loads),
    ),
  );

  test.effect.each(["vendor", "!old", "[old]", "a {b} (c)"])(
    "the exclude an overlap or a nested source suggests for the folder %s ends it",
    (folder) => {
      const declaration = (exclude: string) =>
        declare(
          "source",
          "skills:",
          "  - path: skills",
          ...(exclude === "" ? [] : [`    ${exclude}`]),
          `  - path: ${JSON.stringify(`skills/${folder}/own`)}`,
          "agents:",
          "  - path: agents",
          ...(exclude === "" ? [] : [`    ${exclude.replace("/own/", "/")}`]),
        );
      return withSource(
        declaration(""),
        {
          "skills/a/SKILL.md": bareSkillText("a"),
          [`skills/${folder}/own/b/SKILL.md`]: bareSkillText("b"),
          "agents/ship.md": agentText("ship"),
          [`agents/${folder}/tack.yaml`]: declare("vendor"),
        },
        (fixture) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const refused = yield* catalogOf(fixture);
            expect(quarantines(refused)).toEqual([
              "agent:declaration-reaches-source",
              "skill:declaration-path-overlap",
              "skill:declaration-path-overlap",
            ]);
            const [ofOverlap, ofNested] = ["overlap", "reaches-source"].map(
              (code) =>
                refused.quarantined
                  .find((issue) => issue.code.endsWith(code))
                  ?.message.match(/Add (exclude: \[.*?\]) to the/)?.[1] ?? "none suggested",
            );
            expect(ofNested).toBe(ofOverlap?.replace("/own/", "/"));
            yield* fs.writeFileString(
              path.join(fixture.root, "tack.yaml"),
              declaration(ofOverlap ?? ""),
            );
            const fixed = yield* resolveCatalogAt(fixture.options);
            expect(fixed.quarantined).toEqual([]);
            expect(resources(fixed)).toEqual(["agent/ship", "skill/a", "skill/b"]);
          }),
      );
    },
  );

  const loadsNone =
    "Each file may belong to one declaration, so none of them loads until the overlap is removed.";
  test.effect.each([
    {
      case: "an exclude that misses the nested folder",
      lines: [
        "skills:",
        "  - path: skills",
        '    exclude: ["other/**"]',
        "  - path: skills/vendor",
      ],
      says: [
        `The skills entry "skills" overlaps the skills entry "skills/vendor". ${loadsNone} Add exclude: ["vendor/**"] to the skills entry "skills", or keep one of them.`,
        `The skills entry "skills/vendor" overlaps the skills entry "skills". ${loadsNone} Add exclude: ["vendor/**"] to the skills entry "skills", or keep one of them.`,
      ],
    },
    {
      case: "an include, which never stops the walk",
      lines: ["skills:", "  - path: skills", '    include: ["a/**"]', "  - path: skills/vendor"],
      says: [
        `The skills entry "skills" overlaps the skills entry "skills/vendor". ${loadsNone} Add exclude: ["vendor/**"] to the skills entry "skills", or keep one of them.`,
        `The skills entry "skills/vendor" overlaps the skills entry "skills". ${loadsNone} Add exclude: ["vendor/**"] to the skills entry "skills", or keep one of them.`,
      ],
    },
    {
      case: "equal paths, whatever they exclude",
      lines: ["skills:", "  - path: tools", '    exclude: ["x/**"]', "agents:", "  - path: tools"],
      says: [
        `The agents entry "tools" overlaps the skills entry "tools". ${loadsNone} Keep one of them.`,
        `The skills entry "tools" overlaps the agents entry "tools". ${loadsNone} Keep one of them.`,
      ],
    },
    {
      case: "a script inside an agents folder",
      lines: [
        "agents:",
        "  - path: tools",
        "scripts:",
        "  - name: run",
        "    path: tools/run.ts",
        "    description: Run",
      ],
      says: [
        `The agents entry "tools" overlaps the scripts entry "run". ${loadsNone} Add exclude: ["run.ts"] to the agents entry "tools", or keep one of them.`,
        `The scripts entry "run" overlaps the agents entry "tools". ${loadsNone} Add exclude: ["run.ts"] to the agents entry "tools", or keep one of them.`,
      ],
    },
    {
      case: "an agents folder inside one declared skill",
      lines: ["skills:", "  - path: skills/a", "agents:", "  - path: skills/a/references"],
      says: [
        `The agents entry "skills/a/references" overlaps the skills entry "skills/a". ${loadsNone} Keep one of them.`,
        `The skills entry "skills/a" overlaps the agents entry "skills/a/references". ${loadsNone} Keep one of them.`,
      ],
    },
    {
      case: "two scripts on one file, each named by its own name",
      lines: [
        "scripts:",
        "  - name: run",
        "    path: tools/run.ts",
        "    description: Run",
        "  - name: go",
        "    path: tools/run.ts",
        "    description: Go",
      ],
      says: [
        `The scripts entry "go" overlaps the scripts entry "run". ${loadsNone} Keep one of them.`,
        `The scripts entry "run" overlaps the scripts entry "go". ${loadsNone} Keep one of them.`,
      ],
    },
    {
      case: "a docs folder inside a skills folder",
      lines: ["skills:", "  - path: skills", "docs:", "  - name: kb", "    path: skills/vendor"],
      says: [
        `The docs entry "kb" overlaps the skills entry "skills". ${loadsNone} Add exclude: ["vendor/**"] to the skills entry "skills", or keep one of them.`,
        `The skills entry "skills" overlaps the docs entry "kb". ${loadsNone} Add exclude: ["vendor/**"] to the skills entry "skills", or keep one of them.`,
      ],
    },
    {
      case: "a docs folder that holds a declared skill, which no docs exclude can end",
      lines: ["skills:", "  - path: skills/a", "docs:", "  - name: kb", "    path: skills"],
      says: [
        `The docs entry "kb" overlaps the skills entry "skills/a". ${loadsNone} Keep one of them.`,
        `The skills entry "skills/a" overlaps the docs entry "kb". ${loadsNone} Keep one of them.`,
      ],
    },
    {
      case: "a docs folder on a script",
      lines: [
        "scripts:",
        "  - name: run",
        "    path: tools/run.ts",
        "    description: Run",
        "docs:",
        "  - name: kb",
        "    path: tools",
      ],
      says: [
        `The docs entry "kb" overlaps the scripts entry "run". ${loadsNone} Keep one of them.`,
        `The scripts entry "run" overlaps the docs entry "kb". ${loadsNone} Keep one of them.`,
      ],
    },
    {
      case: "two docs on one folder, each named by its own name",
      lines: [
        "skills: []",
        "docs:",
        "  - name: kb",
        "    path: tools",
        "  - name: ref",
        "    path: tools",
      ],
      says: [
        `The docs entry "kb" overlaps the docs entry "ref". ${loadsNone} Keep one of them.`,
        `The docs entry "ref" overlaps the docs entry "kb". ${loadsNone} Keep one of them.`,
      ],
    },
    {
      case: "a docs folder inside another",
      lines: [
        "skills: []",
        "docs:",
        "  - name: kb",
        "    path: skills",
        "  - name: ref",
        "    path: skills/a",
      ],
      says: [
        `The docs entry "kb" overlaps the docs entry "ref". ${loadsNone} Keep one of them.`,
        `The docs entry "ref" overlaps the docs entry "kb". ${loadsNone} Keep one of them.`,
      ],
    },
  ])("$case still overlaps, and the message names the fix", (row) =>
    withSource(
      declare("source", ...row.lines),
      {
        "skills/a/SKILL.md": bareSkillText("a"),
        "skills/a/references/guide.md": "guide",
        "skills/vendor/b/SKILL.md": bareSkillText("b"),
        "tools/run.ts": "export {}",
      },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(resources(catalog)).toEqual([]);
          expect(
            catalog.quarantined
              .filter(({ code }) => code === "declaration-path-overlap")
              .map(({ message }) => message)
              .sort(),
          ).toEqual(row.says);
        }),
    ),
  );

  test.effect.each([
    { case: "passes over leaves it", inner: "_drafts", loads: ["docs/drafts", "docs/site"] },
    { case: "walks overlaps it", inner: "notes", loads: [] },
  ])("a folder that a docs . entry $case", (row) =>
    withSource(
      declare(
        "source",
        "docs:",
        "  - name: site",
        "    path: .",
        "  - name: drafts",
        `    path: ${row.inner}`,
      ),
      { "_drafts/a.md": "a", "notes/b.md": "b" },
      expectCatalog(
        row.loads,
        row.loads.length === 0
          ? ["docs:declaration-path-overlap", "docs:declaration-path-overlap"]
          : [],
      ),
    ),
  );

  test.effect("a declared symlink inside the source is accepted", () =>
    withSource(
      declare("source", "skills:", "  - path: shared"),
      { "lib/skills/a/SKILL.md": bareSkillText("a") },
      (fixture) =>
        Effect.gen(function* () {
          yield* relativeLink(`${fixture.root}/shared`, `${fixture.root}/lib/skills`);
          yield* expectCatalog(["skill/a"])(fixture);
        }),
    ),
  );

  test.effect("a symlink inside a declared folder that leaves it is a boundary violation", () =>
    withSource(
      declare("source", "skills:", "  - path: skills", "  - path: lib"),
      {
        "skills/real/SKILL.md": bareSkillText("real"),
        "lib/inside/SKILL.md": bareSkillText("inside"),
      },
      (fixture) =>
        Effect.gen(function* () {
          yield* relativeLink(`${fixture.root}/skills/inside`, `${fixture.root}/lib/inside`);
          yield* expectCatalog(
            ["skill/inside", "skill/real"],
            ["skill:resource-boundary-violation"],
          )(fixture);
        }),
    ),
  );

  test.effect(
    "a boundary violation inside a skill folder is reported and the skill still loads",
    () =>
      withSource(
        declare("source", "skills:", "  - path: skills"),
        { "skills/pdf/SKILL.md": bareSkillText("pdf"), "outside/x.txt": "x" },
        (fixture) =>
          Effect.gen(function* () {
            yield* relativeLink(`${fixture.root}/skills/pdf/assets`, `${fixture.root}/outside`);
            yield* expectCatalog(["skill/pdf"], ["skill:resource-boundary-violation"])(fixture);
          }),
      ),
  );

  test.effect("scripts are cataloged by declared name and scripts/tack.yaml is not read", () =>
    withSource(
      declare(
        "source",
        "scripts:",
        "  - name: report",
        "    path: tools/report.ts",
        "    description: Generate the report.",
        "  - name: dup",
        "    path: tools/a.ts",
        "    description: A",
        "  - name: dup",
        "    path: tools/b.ts",
        "    description: B",
      ),
      {
        "tools/report.ts": "export {}",
        "tools/a.ts": "export {}",
        "tools/b.ts": "export {}",
        "scripts/tack.yaml": "this is: [not valid\n",
        "scripts/left-over.ts": "export {}",
      },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(resources(catalog)).toEqual(["script/report"]);
          const report = catalog.entries.find((entry) => entry.address.name === "report");
          expect(report).toMatchObject({
            declaredPath: "tools/report.ts",
            description: "Generate the report.",
          });
          expect(quarantines(catalog)).toEqual([
            "script:resource-address-duplicate",
            "script:resource-address-duplicate",
          ]);
        }),
    ),
  );

  test.effect(
    "keeps a skill named tack-sources or tack-user-sources, which Tack no longer generates",
    () =>
      withSource(
        declare("source", "skills: [{ path: skills }]"),
        {
          "skills/tack-sources/SKILL.md": bareSkillText("tack-sources"),
          "skills/tack-user-sources/SKILL.md": bareSkillText("tack-user-sources"),
        },
        expectCatalog(["skill/tack-sources", "skill/tack-user-sources"]),
      ),
  );

  test.effect.each([
    ["with guidance", ["guidance:", "  - when: Before any edit.", "    body: Branch first."]],
    ["without guidance", []],
  ] as const)(
    "takes source-guidance-tk, the name of a source's guidance skill, only for a source %s",
    ([, guidance]) =>
      withSource(
        declare("source", ...guidance, "skills: [{ path: skills }]"),
        { "skills/source-guidance-tk/SKILL.md": bareSkillText("source-guidance-tk") },
        (fixture) =>
          Effect.gen(function* () {
            const catalog = yield* catalogOf(fixture);
            if (guidance.length === 0) {
              expect(resources(catalog)).toEqual(["skill/source-guidance-tk"]);
              expect(catalog.takenGeneratedNames).toBeUndefined();
              return;
            }
            // A taken generated name is no quarantine: it keeps the skill out and stops every link.
            expect(resources(catalog)).toEqual([]);
            expect(quarantines(catalog)).toEqual([]);
            expect(catalog.takenGeneratedNames).toMatchObject([
              {
                resource: {
                  kind: "skill",
                  name: "source-guidance-tk",
                  source: "source",
                  sourcePath: fixture.root,
                  path: `${fixture.root}/skills/source-guidance-tk`,
                },
                holder: { _tag: "generated", generatedFor: "the guidance of the source source" },
              },
            ]);
          }),
      ),
  );

  test.effect.each([
    { name: "tack-user-resources", taken: true },
    // No built-in source is present here, so the names of their guidance skills are free.
    { name: "tack-guidance-tk", taken: false },
    { name: "tack-docs-guidance-tk", taken: false },
  ])("takes $name from any source: $taken, with no built-in source present", ({ name, taken }) =>
    withSource(
      declare("source", "skills: [{ path: skills }]"),
      { [`skills/${name}/SKILL.md`]: bareSkillText(name) },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(resources(catalog)).toEqual(taken ? [] : [`skill/${name}`]);
          expect(catalog.takenGeneratedNames?.map((use) => use.resource.name)).toEqual(
            taken ? [name] : undefined,
          );
        }),
    ),
  );

  test.effect("reports a source's description and guidance on its inspection", () =>
    withSource(
      declare(
        "source",
        "description: The team handbook.",
        "guidance:",
        "  - when: Before any edit.",
        "    body: Branch first.",
        "docs: []",
      ),
      {},
      (fixture) =>
        Effect.gen(function* () {
          expect(yield* inspectionOf(fixture)).toMatchObject({
            description: "The team handbook.",
            guidance: [{ when: "Before any edit.", body: "Branch first." }],
          });
        }),
    ),
  );

  test.effect("a source that declares nothing is healthy and warned about", () =>
    withSource(declare("bare"), { "notes/readme.md": "# hi" }, (fixture) =>
      Effect.gen(function* () {
        const inspection = yield* inspectionOf(fixture);
        expect(inspection).toMatchObject({
          status: "healthy",
          warnings: [{ code: "source-declares-no-resources" }],
        });
        expect(JSON.stringify(inspection)).toContain("manage-tack-sources");
        expect(resources(yield* resolveCatalogAt(fixture.options))).toEqual([]);
      }),
    ),
  );

  test.effect("a source with docs or an entry is not warned about", () =>
    withSource(
      declare("source", "docs:", "  - name: kb", "    path: notes"),
      { "notes/a.md": "# A" },
      (fixture) =>
        Effect.gen(function* () {
          yield* registerSource(fixture.options, { sourcePath: fixture.root });
          const inspections = yield* inspectSources(yield* readState(fixture.options));
          expect(inspections.flatMap((inspection) => inspection.warnings ?? [])).toEqual([]);
        }),
    ),
  );

  test.effect(
    "the underscore fixture of #73 keeps its catalog with declarations and a pattern",
    () =>
      withSource(
        declare(
          "source",
          "skills:",
          "  - path: skills",
          '    exclude: ["**/_*/**"]',
          "agents:",
          "  - path: agents",
          '    exclude: ["**/_*/**"]',
          "scripts:",
          "  - name: run",
          "    path: scripts/run.ts",
          "    description: Run it",
        ),
        {
          "skills/kept/SKILL.md": bareSkillText("kept"),
          "skills/_archive/adhd/SKILL.md": bareSkillText("adhd"),
          "skills/_wip/deep/er/SKILL.md": bareSkillText("deeper"),
          "skills/kept/_old/x.txt": "x",
          "skills/_archive/broken/SKILL.md": "no frontmatter",
          "agents/kept.md": agentText("kept"),
          "agents/_archive/old.md": agentText("old"),
          "agents/group/_wip/draft.md": agentText("draft"),
          "scripts/run.ts": "export {}",
        },
        expectCatalog(["agent/kept", "script/run", "skill/kept"]),
      ),
  );

  test.effect("an agent entry that names one file takes no include or exclude", () =>
    withSource(
      declare("source", "agents:", "  - path: agents/ship.md", "    include: ['x']"),
      { "agents/ship.md": agentText("ship") },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(quarantines(catalog)).toEqual(["agent:declaration-entry-invalid"]);
          expect(catalog.quarantined[0]?.message).toContain("names one file, so include");
        }),
    ),
  );

  test.effect("names that no address can spell are still candidates that get quarantined", () =>
    withSource(
      declare(
        "source",
        "skills:",
        "  - path: skills",
        "  - path: labs/Bad_Single",
        "  - path: labs/not-a-skill",
        "agents:",
        "  - path: agents/Bad_Name.md",
      ),
      {
        "skills/Bad_Folder/SKILL.md": bareSkillText("bad-folder"),
        "skills/good/SKILL.md": bareSkillText("good"),
        "labs/Bad_Single/SKILL.md": bareSkillText("bad-single"),
        // A folder named SKILL.md is not a skill file, so this entry declares nothing.
        "labs/not-a-skill/SKILL.md/readme.md": "x",
        "agents/Bad_Name.md": agentText("Bad_Name"),
      },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(resources(catalog)).toEqual(["skill/good"]);
          expect(
            catalog.quarantined
              .map(({ directoryPath }) => directoryPath.slice(fixture.root.length))
              .sort(),
          ).toEqual(["/agents", "/labs/Bad_Single", "/skills/Bad_Folder"]);
          expect(catalog.quarantined.every(({ address }) => address === undefined)).toBe(true);
        }),
    ),
  );

  test.effect("an excluded walk passes over an entry it cannot stat", () =>
    withSource(
      declare("source", "skills:", "  - path: skills", "    exclude: ['**/_*/**']"),
      { "skills/good/SKILL.md": bareSkillText("good") },
      (fixture) =>
        Effect.gen(function* () {
          const skills = `${fixture.root}/skills`;
          yield* relativeLink(`${skills}/dangling`, `${skills}/missing-target`);
          yield* expectCatalog(["skill/good"], ["skill:resource-unreadable"])(fixture);
        }),
    ),
  );

  test.effect("an agents folder that cannot be read is quarantined as unreadable", () =>
    withSource(
      declare("source", "agents:", "  - path: agents"),
      { "agents/ship.md": agentText("ship"), "agents/locked/review.md": agentText("review") },
      (fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const locked = path.join(fixture.root, "agents", "locked");
          yield* fs.chmod(locked, 0o000);
          yield* expectCatalog(
            ["agent/ship"],
            ["agent:resource-unreadable"],
          )(fixture).pipe(Effect.ensuring(fs.chmod(locked, 0o755).pipe(Effect.orDie)));
        }),
    ),
  );

  test.effect("lists only declared skills folders, never one skill or an invalid entry", () =>
    withSource(
      declare(
        "source",
        "skills:",
        "  - path: skills",
        "  - path: labs/one",
        "  - path: missing",
        "    include: ['**']",
      ),
      { "skills/good/SKILL.md": bareSkillText("good"), "labs/one/SKILL.md": bareSkillText("one") },
      (fixture) =>
        Effect.gen(function* () {
          const inspection = yield* inspectionOf(fixture);
          if (inspection?.status !== "healthy") throw new Error("Expected a healthy source.");
          const folders = yield* declaredSkillsFolders(
            inspection.registration,
            inspection.declaration,
          );
          expect(folders).toEqual([
            {
              declaredPath: "skills",
              resolved: `${fixture.root}/skills`,
              include: undefined,
              exclude: undefined,
            },
          ]);
        }),
    ),
  );

  test.effect("a declared path below a file and an unreadable agent are quarantined", () =>
    withSource(
      declare(
        "source",
        "agents:",
        "  - path: agents",
        "  - path: notes.md/inner",
        "docs:",
        "  - name: handbook",
      ),
      {
        "agents/ship.md": agentText("ship"),
        "agents/locked.md": agentText("locked"),
        "notes.md": "x",
      },
      (fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const locked = path.join(fixture.root, "agents", "locked.md");
          yield* fs.chmod(locked, 0o000);
          const catalog = yield* catalogOf(fixture).pipe(
            Effect.ensuring(fs.chmod(locked, 0o644).pipe(Effect.orDie)),
          );
          expect(resources(catalog)).toEqual(["agent/ship"]);
          expect(quarantines(catalog)).toEqual([
            "agent:resource-unreadable",
            "agent:resource-unreadable",
            "docs:declaration-invalid",
          ]);
        }),
    ),
  );

  test.effect.each([
    { label: "lies inside", key: "skills", entry: "vendor/skills", kind: "skill" },
    { label: "is", key: "skills", entry: "vendor", kind: "skill" },
    { label: "lies inside", key: "agents", entry: "vendor/agents/ship.md", kind: "agent" },
  ])("a $key entry that $label another source is refused", ({ key, entry, kind }) =>
    withSource(
      declare("source", `${key}:`, `  - path: ${entry}`),
      {
        "vendor/tack.yaml": declare("vendor"),
        "vendor/skills/lint/SKILL.md": bareSkillText("lint"),
        "vendor/agents/ship.md": agentText("ship"),
        "vendor/lint/SKILL.md": bareSkillText("lint"),
      },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(resources(catalog)).toEqual([]);
          expect(quarantines(catalog)).toEqual([`${kind}:declaration-reaches-source`]);
          expect(catalog.quarantined[0]?.message).toContain(
            "vendor, which holds its own tack.yaml and is another source",
          );
        }),
    ),
  );

  test.effect("a scripts or docs entry inside another source is refused too", () =>
    withSource(
      declare(
        "source",
        "scripts:",
        "  - { name: run, path: vendor/run.ts, description: Run }",
        "docs:",
        "  - { name: kb, path: vendor/kb }",
      ),
      {
        "vendor/tack.yaml": declare("vendor"),
        "vendor/run.ts": "export {}",
        "vendor/kb/index.md": "# Kb",
      },
      expectCatalog([], ["docs:declaration-reaches-source", "script:declaration-reaches-source"]),
    ),
  );

  test.effect("a folder that holds SKILL.md and tack.yaml is a skill, never another source", () =>
    withSource(
      declare("source", "skills:", "  - path: skills", "  - path: lone"),
      {
        "skills/fmt/SKILL.md": bareSkillText("fmt"),
        "skills/fmt/tack.yaml": declare("fmt"),
        "skills/fmt/examples/tack.yaml": declare("examples"),
        "lone/SKILL.md": bareSkillText("lone"),
        "lone/tack.yaml": declare("lone"),
      },
      expectCatalog(["skill/fmt", "skill/lone"]),
    ),
  );

  test.effect.each([
    { key: "skills", kind: "skill", own: "skills/review/SKILL.md", nested: "lint/SKILL.md" },
    { key: "agents", kind: "agent", own: "agents/review.md", nested: "lint.md" },
  ])(
    "a $key walk that meets another source skips that folder and reports it",
    ({ key, kind, own, nested }) =>
      withSource(
        declare("source", `${key}:`, `  - path: ${key}`),
        {
          [own]: own.endsWith("SKILL.md") ? bareSkillText("review") : agentText("review"),
          [`${key}/team/vendor/tack.yaml`]: declare("vendor"),
          [`${key}/team/vendor/${nested}`]: nested.endsWith("SKILL.md")
            ? bareSkillText("lint")
            : "# Lint",
        },
        (fixture) =>
          Effect.gen(function* () {
            const catalog = yield* catalogOf(fixture);
            expect(resources(catalog)).toEqual([`${kind}/review`]);
            expect(quarantines(catalog)).toEqual([`${kind}:declaration-reaches-source`]);
            expect(catalog.quarantined[0]?.message).toBe(
              `The ${key} entry "${key}" reaches ${key}/team/vendor, which holds its own tack.yaml and is another source, so Tack skipped it. Add exclude: ["team/vendor/**"] to the entry, or delete ${key}/team/vendor/tack.yaml to keep what it holds in this source.`,
            );
          }),
      ),
  );

  test.effect("an exclude that prunes another source's folder silences the walk", () =>
    withSource(
      declare("source", "skills:", "  - path: skills", '    exclude: ["vendor/**"]'),
      {
        "skills/review/SKILL.md": bareSkillText("review"),
        "skills/vendor/tack.yaml": declare("vendor"),
        "skills/vendor/lint/SKILL.md": bareSkillText("lint"),
      },
      expectCatalog(["skill/review"]),
    ),
  );

  test.effect("a source nested in a declared folder is cataloged once, by its own source", () =>
    withSource(
      declare("source", "skills:", "  - path: skills"),
      {
        "skills/review/SKILL.md": bareSkillText("review"),
        "skills/vendor/tack.yaml": declare("vendor", "skills:", "  - path: lint"),
        "skills/vendor/lint/SKILL.md": bareSkillText("lint"),
      },
      (fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          yield* registerSource(fixture.options, {
            sourcePath: path.join(fixture.root, "skills", "vendor"),
          });
          const catalog = yield* catalogOf(fixture);
          expect(
            catalog.entries
              .filter((entry) => entry.origin !== "builtin")
              .map((entry) => `${entry.address.name} ${entry.sourcePath}`)
              .sort(),
          ).toEqual([
            `lint ${path.join(fixture.root, "skills", "vendor")}`,
            `review ${fixture.root}`,
          ]);
          expect(quarantines(catalog)).toEqual(["skill:declaration-reaches-source"]);
        }),
    ),
  );

  test.effect(
    "a skills entry at . walks the source folder past dot, underscore, node_modules and other sources",
    () =>
      withSource(
        declare("source", "skills:", "  - path: ."),
        {
          "review/SKILL.md": bareSkillText("review"),
          "review/examples/tack.yaml": declare("examples"),
          "team/lint/SKILL.md": bareSkillText("lint"),
          "Bad/SKILL.md": bareSkillText("Bad"),
          ".claude/hidden/SKILL.md": bareSkillText("hidden"),
          "_drafts/old/SKILL.md": bareSkillText("old"),
          "node_modules/pkg/SKILL.md": bareSkillText("pkg"),
          "team/_wip/next/SKILL.md": bareSkillText("next"),
          "handbook/tack.yaml": declare("handbook", "docs:", "  - name: handbook", "    path: ."),
          "handbook/sample/SKILL.md": bareSkillText("sample"),
          "README.md": "# Skills",
        },
        (fixture) =>
          Effect.gen(function* () {
            const catalog = yield* catalogOf(fixture);
            expect(catalog.unhealthySources).toEqual([]);
            expect(resources(catalog)).toEqual(["skill/lint", "skill/review"]);
            expect(quarantines(catalog)).toEqual(["skill:skill-frontmatter-schema-invalid"]);
            expect(
              catalog.entries.find((entry) => entry.address.name === "review")?.declaredPath,
            ).toBe(".");
          }),
      ),
  );

  test.effect("a skills entry at . checks that a skill's content stays inside the source", () =>
    withSource(
      declare("source", "skills:", "  - path: ."),
      { "review/SKILL.md": bareSkillText("review") },
      (fixture) =>
        Effect.gen(function* () {
          const outside = yield* seedSource(`${fixture.root}/../outside`, {
            "linked/SKILL.md": bareSkillText("linked"),
            "secret.md": "secret",
          });
          yield* relativeLink(`${fixture.root}/linked`, `${outside}/linked`);
          yield* relativeLink(`${fixture.root}/review/secret.md`, `${outside}/secret.md`);
          yield* expectCatalog(
            ["skill/review"],
            ["skill:resource-boundary-violation", "skill:resource-boundary-violation"],
          )(fixture);
        }),
    ),
  );

  test.effect("an agents entry at . reads every agent below the source folder", () =>
    withSource(
      declare("source", "agents:", "  - path: .", '    exclude: ["README.md"]'),
      {
        "deploy.md": agentText("deploy"),
        "README.md": "# Agents",
        "_old.md": agentText("_old"),
        "notes.txt": "notes",
        "team/ship.md": agentText("ship"),
      },
      (fixture) =>
        Effect.gen(function* () {
          yield* seedSource(fixture.root, { "../outside.md": "# Outside" });
          yield* relativeLink(`${fixture.root}/escape.md`, `${fixture.root}/../outside.md`);
          yield* expectCatalog(
            ["agent/deploy", "agent/ship"],
            ["agent:resource-boundary-violation"],
          )(fixture);
        }),
    ),
  );

  test.effect("a docs entry at . is the whole source folder as one docs resource", () =>
    withSource(
      declare("notes", "docs:", "  - name: notes", "    path: ."),
      { "index.md": "# Notes" },
      (fixture) =>
        Effect.gen(function* () {
          const catalog = yield* catalogOf(fixture);
          expect(catalog.unhealthySources).toEqual([]);
          expect(resources(catalog)).toEqual(["docs/notes"]);
          expect(catalog.entries.find((entry) => entry.address.kind === "docs")).toMatchObject({
            declaredPath: ".",
            directoryPath: fixture.root,
          });
        }),
    ),
  );

  test.effect(
    "a skills entry at . in a folder that holds SKILL.md is one skill, not a source",
    () =>
      withSource(
        declare("source", "skills:", "  - path: ."),
        { "SKILL.md": bareSkillText("source") },
        (fixture) =>
          Effect.gen(function* () {
            const registered = yield* registerSource(fixture.options, {
              sourcePath: fixture.root,
            }).pipe(Effect.flip);
            expect(registered).toMatchObject({
              code: "source-is-one-skill",
              message: `${fixture.root} holds SKILL.md, so it is one skill, not a folder of skills. Register the folder that holds it, or import it into a source with tack import add.`,
            });
          }),
      ),
  );

  test.effect.each([
    { key: "skills", files: { "skills/review/SKILL.md": bareSkillText("review") } },
    { key: "agents", files: {} },
  ])("a $key entry at . is never warned about undeclared or missing resources", (row) =>
    withSource(declare("source", `${row.key}:`, "  - path: ."), row.files, (fixture) =>
      Effect.gen(function* () {
        const inspection = yield* inspectionOf(fixture);
        expect(inspection).toMatchObject({ status: "healthy" });
        expect(inspection).not.toHaveProperty("warnings");
      }),
    ),
  );
});
