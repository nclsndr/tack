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
const declaration = declare("personal-brain", "skills: [{ path: skills }]");
const files = { "skills/a/SKILL.md": skillText("a") };

/** Imports pdf at the first commit, then moves the remote's default branch to the last one. */
const importThenMove = (world: ImportWorld) =>
  Effect.gen(function* () {
    yield* applyImport(world.options, importRequest({ into: "personal-brain", skills: ["pdf"] }));
    yield* runGit(`${world.base}/remotes/acme/skills.git`, [
      "update-ref",
      "refs/heads/main",
      world.revisions.at(-1) ?? "",
    ]);
  });

const upstreamOf = (world: ImportWorld, diff = false) =>
  checkImports(world.options, { diff }).pipe(Effect.map((check) => check.imports[0]?.upstream));

/** Rewrites the record's location in the source's tack.yaml, as a hand edit would. */
const editLocation = (world: ImportWorld, location: string) =>
  Effect.promise(async () => {
    const file = `${world.root}/tack.yaml`;
    const text = await readFile(file, "utf8");
    await writeFile(file, text.replace("location: github:acme/skills", `location: ${location}`));
  });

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

  test.effect("names the refusal of a new version import add would not take", () =>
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
            changed: ["SKILL.md"],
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
    ["a provider this Tack does not know", "gitlab:acme/skills", "import-provider-unknown"],
    ["a location its provider cannot read", "github:acme", "location-unsupported"],
  ] as const)("reports %s as unreachable", ([, location, code]) =>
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
        expect(yield* upstreamOf(world)).toMatchObject({ state: "unreachable", code });
      }),
    ),
  );
});
