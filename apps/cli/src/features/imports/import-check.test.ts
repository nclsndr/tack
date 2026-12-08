import { declare, skillText } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { readFile, writeFile } from "node:fs/promises";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { runGit } from "#test/support/git.ts";
import { importRequest, withImportWorld, type ImportWorld } from "#test/support/import-world.ts";
import { applyImport } from "./import.ts";
import { checkImports } from "./import-check.ts";

const first = {
  files: {
    "skills/pdf/SKILL.md": skillText("pdf"),
    "skills/pdf/logo.bin": new Uint8Array([0, 1, 2]),
  },
} as const;
const second = {
  branch: "next",
  files: { "skills/pdf/SKILL.md": `${skillText("pdf")}\nMore.\n` },
} as const;
const declaration = declare("personal-brain", "skills: [{ path: skills }]");
const files = { "skills/a/SKILL.md": skillText("a") };

/** Imports pdf at the first commit, then moves the remote's default branch to the last one. */
const importThenMove = (
  world: ImportWorld,
  overrides: Partial<{ location: string; skills: ReadonlyArray<string> }> = {},
) =>
  Effect.gen(function* () {
    yield* applyImport(
      world.options,
      importRequest({ into: "personal-brain", skills: ["pdf"], ...overrides }),
    );
    yield* runGit(`${world.base}/remotes/acme/skills.git`, [
      "update-ref",
      "refs/heads/main",
      world.revisions.at(-1) ?? "",
    ]);
  });

const upstreamOf = (world: ImportWorld, diff = false) =>
  checkImports(world.options, { diff }).pipe(Effect.map((check) => check.imports[0]?.upstream));

/** Rewrites one line of the record in the source's tack.yaml, as a hand edit would. */
const editRecord = (world: ImportWorld, from: RegExp, to: string) =>
  Effect.promise(async () => {
    const file = `${world.root}/tack.yaml`;
    await writeFile(file, (await readFile(file, "utf8")).replace(from, to));
  });

const editLocation = (world: ImportWorld, location: string) =>
  editRecord(world, /location: github:acme\/skills/, `location: ${location}`);

it.layer(LiveTestLayer)("import check", (test) => {
  test.effect("reports an upstream folder that is gone, with nothing to take", () =>
    withImportWorld(
      {
        declaration,
        files,
        commits: [
          first,
          {
            branch: "next",
            files: { "skills/pdf/SKILL.md": null, "skills/pdf/logo.bin": null, "README.md": "x\n" },
          },
        ],
      },
      (world) =>
        Effect.gen(function* () {
          yield* importThenMove(world);
          const check = yield* checkImports(world.options, { diff: false });
          expect(check.imports[0]).toMatchObject({
            upstream: { state: "folder-gone", revision: world.revisions[1] },
            next: [],
          });
        }),
    ),
  );

  test.effect(
    "names the refusal of a new version import add would not take, without reading it",
    () =>
      withImportWorld(
        {
          declaration,
          files,
          commits: [
            first,
            {
              branch: "next",
              files: { "skills/pdf/SKILL.md": "---\nname: Bad Name\ndescription: x\n---\n" },
            },
          ],
        },
        (world) =>
          Effect.gen(function* () {
            yield* importThenMove(world);
            const check = yield* checkImports(world.options, { diff: false });
            expect(check.imports[0]?.upstream).toMatchObject({
              state: "changed",
              // A refused folder is not read, so no file is listed.
              changed: [],
              refusal: { code: expect.any(String) },
            });
            expect(check.imports[0]?.next).toEqual([]);
          }),
      ),
  );

  test.effect("shows no line changes for a file that is not text", () =>
    withImportWorld(
      {
        declaration,
        files,
        commits: [
          first,
          { branch: "next", files: { "skills/pdf/logo.bin": new Uint8Array([0, 9]) } },
        ],
      },
      (world) =>
        Effect.gen(function* () {
          yield* importThenMove(world);
          expect(yield* upstreamOf(world, true)).toMatchObject({
            state: "changed",
            changed: ["logo.bin"],
            diff: [{ path: "logo.bin", text: false, lines: [] }],
          });
        }),
    ),
  );

  test.effect.each([
    ["a ref the remote no longer has", "github:acme/skills", "import-ref-not-found"],
    ["a provider this Tack does not know", "gitlab:acme/skills", "location-provider-unknown"],
    ["a location its provider cannot read", "github:acme", "location-unsupported"],
  ] as const)("reports %s as not checked", ([, location, code]) =>
    withImportWorld({ declaration, files, commits: [{ ...first, branch: "release" }] }, (world) =>
      Effect.gen(function* () {
        yield* applyImport(
          world.options,
          importRequest({
            location: "github:acme/skills#release",
            into: "personal-brain",
            skills: ["pdf"],
          }),
        );
        yield* editLocation(world, location);
        yield* runGit(`${world.base}/remotes/acme/skills.git`, ["branch", "-m", "release", "gone"]);
        expect(yield* upstreamOf(world)).toMatchObject({ state: "not-checked", code });
      }),
    ),
  );

  test.effect("reads a new link alone as unchanged, since import never copies one", () =>
    withImportWorld(
      {
        declaration,
        files,
        commits: [first, { branch: "next", files: { "skills/pdf/link": { symlink: "SKILL.md" } } }],
      },
      (world) =>
        Effect.gen(function* () {
          yield* importThenMove(world);
          const check = yield* checkImports(world.options, { diff: false });
          expect(check.imports[0]).toMatchObject({
            upstream: { state: "unchanged", revision: world.revisions[1] },
            next: [],
          });
        }),
    ),
  );

  test.effect("prints no commands for a skill renamed upstream", () =>
    withImportWorld(
      {
        declaration,
        files,
        commits: [
          first,
          { branch: "next", files: { "skills/pdf/SKILL.md": skillText("pdf-tools") } },
        ],
      },
      (world) =>
        Effect.gen(function* () {
          yield* importThenMove(world);
          const check = yield* checkImports(world.options, { diff: false });
          expect(check.imports[0]).toMatchObject({
            upstream: { state: "changed", refusal: { code: "import-skill-renamed" } },
            next: [],
          });
        }),
    ),
  );

  test.effect(
    "prints no commands for a skill imported over SSH, which the shorthand does not use",
    () =>
      withImportWorld({ declaration, files, commits: [first, second] }, (world) =>
        Effect.gen(function* () {
          yield* importThenMove(world, { location: "git@github.com:acme/skills.git" });
          const check = yield* checkImports(world.options, { diff: false });
          expect(check.imports[0]).toMatchObject({
            transport: "ssh",
            upstream: { state: "changed", refusal: { code: "import-transport-differs" } },
            next: [],
          });
        }),
      ),
  );

  test.effect("keeps the change without its lines when the recorded revision is gone", () =>
    withImportWorld({ declaration, files, commits: [first, second] }, (world) =>
      Effect.gen(function* () {
        yield* importThenMove(world);
        yield* editRecord(world, /revision: [0-9a-f]{40}/, `revision: ${"f".repeat(40)}`);
        const upstream = yield* upstreamOf(world, true);
        expect(upstream).toMatchObject({ state: "changed", changed: ["SKILL.md"] });
        expect(upstream).not.toHaveProperty("diff");
      }),
    ),
  );

  test.effect("names a file removed upstream in the diff", () =>
    withImportWorld(
      {
        declaration,
        files,
        commits: [first, { branch: "next", files: { "skills/pdf/logo.bin": null } }],
      },
      (world) =>
        Effect.gen(function* () {
          yield* importThenMove(world);
          expect(yield* upstreamOf(world, true)).toMatchObject({
            state: "changed",
            removed: ["logo.bin"],
            diff: [{ path: "logo.bin", text: false, lines: [] }],
          });
        }),
    ),
  );

  test.effect("names the source alone for a source whose skills entry is its top", () =>
    withImportWorld(
      {
        declaration: declare("personal-brain", "skills: [{ path: . }]"),
        files: { "a/SKILL.md": skillText("a") },
        commits: [first, second],
      },
      (world) =>
        Effect.gen(function* () {
          yield* importThenMove(world);
          const check = yield* checkImports(world.options, { diff: false });
          expect(check.imports[0]?.next[1]).toContain("personal-brain");
          expect(check.imports[0]?.next[1]).not.toContain("personal-brain:");
        }),
    ),
  );

  test.effect("takes a skill at the repository root with an unscoped location", () =>
    withImportWorld(
      {
        declaration,
        files,
        commits: [
          { files: { "SKILL.md": skillText("solo") } },
          { branch: "next", files: { "SKILL.md": `${skillText("solo")}\nMore.\n` } },
        ],
      },
      (world) =>
        Effect.gen(function* () {
          yield* importThenMove(world, { skills: ["solo"] });
          const check = yield* checkImports(world.options, { diff: false });
          expect(check.imports[0]).toMatchObject({
            upstreamPath: "",
            upstream: { state: "changed", changed: ["SKILL.md"] },
            next: [
              ["tack", "import", "remove", "personal-brain:solo", "--apply"],
              [
                "tack",
                "import",
                "add",
                "github:acme/skills",
                "--skill",
                "solo",
                "--into",
                "personal-brain:skills",
                "--apply",
              ],
            ],
          });
        }),
    ),
  );
});
