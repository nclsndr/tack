import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { Schema } from "effect";
import { builtinSourceNames, extensionIds, extensionManifests } from "@tackup/definitions";
import { builtinSkills, builtinWorld } from "#test/support/builtin-world.ts";

// Tack reads the folder of its built-ins once, when its modules load, so it is set before the
// imports. A copy between `earlier` and `later` lets a fixture sort on either side of it.
const machine = await vi.hoisted(async () => {
  const { scratchFolder } = await import("@tackup/test-kit/folders");
  const folder = await scratchFolder({ "earlier/.keep": "", "later/.keep": "" });
  process.env["TACK_BUILTINS_DIR"] = `${folder.root}/installed`;
  return folder;
});
afterAll(machine.remove);

const CatalogViewSchema = Schema.Struct({
  complete: Schema.Boolean,
  issues: Schema.Array(Schema.Unknown),
  resources: Schema.Array(
    Schema.Struct({
      address: Schema.Struct({ name: Schema.String, sourceRegistrationId: Schema.String }),
      sourcePath: Schema.String,
    }),
  ),
});
const decodeCatalog = Schema.decodeUnknownSync(CatalogViewSchema);

// Tack runs in process. The process-level smoke test is in `builtin-skills.system.test.ts`.
it("lists the docs extension's skills while docs is on, and unlinks them when it goes off", async () => {
  const { run, link } = await builtinWorld("in-process");
  const skills = ["use-tack-docs", "write-reader-figures"];
  const catalogNames = async () =>
    decodeCatalog((await run(["catalog"])).result).resources.map(({ address }) => address.name);
  await run(["sync", "--user", "--apply"]);
  expect(await catalogNames()).toEqual(expect.not.arrayContaining(skills));
  await run(["extension", "enable", "docs"]);
  expect(await catalogNames()).toEqual(expect.arrayContaining(skills));
  for (const name of skills) expect(existsSync(link(name)), name).toBe(true);

  const disabled = await run(["extension", "disable", "docs"]);
  expect(disabled.applied).toMatchObject({ changed: [expect.any(String)] });
  expect(JSON.stringify(disabled.applied)).toContain(link("use-tack-docs"));
  for (const name of skills) expect(existsSync(link(name)), name).toBe(false);
  expect(existsSync(link("use-tack"))).toBe(true);
  expect(await catalogNames()).toEqual(expect.not.arrayContaining(skills));
  const again = await run(["extension", "disable", "docs"]);
  expect(again.applied).toMatchObject({ changed: [] });
  expect(again.applied).not.toHaveProperty("unlinked");
});

it("ships the skills each extension's manifest names", async () => {
  const { run } = await builtinWorld("in-process");
  await run(["extension", "enable", ...extensionIds]);
  const { resources } = decodeCatalog((await run(["catalog"])).result);
  for (const id of extensionIds)
    expect(
      resources.flatMap(({ address }) =>
        address.sourceRegistrationId === extensionManifests[id].builtinSourceId
          ? [address.name]
          : [],
      ),
    ).toEqual(extensionManifests[id].skills);
});

it("names each built-in source by the label it declares while the extensions are on", async () => {
  const { run } = await builtinWorld("in-process");
  await run(["extension", "enable", "docs"]);
  await run(["extension", "enable", "scripts"]);
  for (const name of builtinSourceNames) await run(["sync", "--user", "--source", name, "--apply"]);
  expect(
    (await run(["pick", "exclude", "tack:skill:use-tack", "--user"], 2)).diagnostics,
  ).toMatchObject([{ code: "builtin-skill-locked" }]);
});

it("lists the scripts extension's skill while scripts is on, and unlinks it when it goes off", async () => {
  const { run, link } = await builtinWorld("in-process");
  const catalogNames = async () =>
    decodeCatalog((await run(["catalog"])).result).resources.map(({ address }) => address.name);
  expect(await catalogNames()).not.toContain("author-tack-scripts");
  await run(["extension", "enable", "scripts"]);
  expect(await catalogNames()).toContain("author-tack-scripts");
  await run(["sync", "--user", "--apply"]);
  expect(existsSync(link("author-tack-scripts"))).toBe(true);
  await run(["extension", "disable", "scripts"]);
  expect(existsSync(link("author-tack-scripts"))).toBe(false);
  expect(await catalogNames()).not.toContain("author-tack-scripts");
});

it("requires a global choice for ordinary skills and preserves dependency selection", async () => {
  const { run, addSkill, link } = await builtinWorld("in-process");
  const source = addSkill(
    "review",
    "metadata:\n  tack: |\n    version: 1\n    dependencies:\n      - source:skill:git\n",
  );
  addSkill("git");
  addSkill(
    "global-default",
    "metadata:\n  tack: |\n    version: 1\n    activation: opt-in\n    user-activation: default\n",
  );
  await run(["source", "add", source, "--apply"]);
  await run(["sync", "--user", "--apply"]);
  expect(existsSync(link("review"))).toBe(false);
  expect(existsSync(link("git"))).toBe(false);
  expect(existsSync(link("global-default"))).toBe(true);
  await run(["pick", "include", "source:skill:review", "--user"]);
  await run(["sync", "--user", "--apply"]);
  expect(existsSync(link("review"))).toBe(true);
  expect(existsSync(link("git"))).toBe(true);
  await run(["pick", "remove", "source:skill:review", "--user"]);
  await run(["sync", "--user", "--apply"]);
  expect(existsSync(link("review"))).toBe(false);
  expect(existsSync(link("git"))).toBe(false);
});

const locations = [
  ["after", join(machine.root, "later")],
  ["before", join(machine.root, "earlier")],
] as const;

it.each(locations)(
  "keeps same-name resources healthy and refuses a built-in include, with the fixture sorting %s the built-ins",
  async (_, base) => {
    const { run, addThenGiveSkill, link } = await builtinWorld("in-process", base);
    await run(["sync", "--user", "--apply"]);
    const source = await addThenGiveSkill("use-tack");
    // The shared name is an error, on the source's skill whichever way the paths sort: the
    // built-in source holds its names first, and its skill is never the one to rename.
    const { resources, ...rest } = decodeCatalog((await run(["catalog"], 1)).result);
    expect(rest).toEqual({
      complete: false,
      issues: [
        expect.objectContaining({
          code: "resource-name-taken",
          message: expect.stringMatching(
            new RegExp(
              `^The skill use-tack of the source source at ${join(source, "skills/use-tack")} has the name of the skill use-tack of the built-in source tack at .+ Rename the skill use-tack of the source source at `,
              "u",
            ),
          ),
        }),
      ],
    });
    const names = resources.map(({ address }) => address.name).sort();
    expect(names).toEqual([
      "author-tack-profiles",
      "manage-tack-sources",
      "prepare-tack-checkout",
      "use-tack",
      "use-tack",
    ]);
    expect(resources.filter(({ sourcePath }) => sourcePath === source)).toHaveLength(1);
    expect(resources.filter(({ sourcePath }) => sourcePath !== source)).toHaveLength(
      builtinSkills.length,
    );
    // The include names the source's skill; the built-in one, only default-activated, steps aside.
    await run(["pick", "include", "source:skill:use-tack", "--user"]);
    await run(["sync", "--user", "--apply"]);
    expect(realpathSync(link("use-tack"))).toBe(realpathSync(join(source, "skills/use-tack")));
    // A built-in include is refused, so it cannot create a second saved choice or a collision.
    expect(
      (await run(["pick", "include", "tack:skill:use-tack", "--user"], 2)).diagnostics,
    ).toMatchObject([{ code: "builtin-skill-locked" }]);
    await run(["sync", "--user", "--apply"]);
    expect(realpathSync(link("use-tack"))).toBe(realpathSync(join(source, "skills/use-tack")));
    expect(existsSync(join(source, "skills/use-tack/SKILL.md"))).toBe(true);
  },
);

it.each(locations)(
  "orders the catalog by source path whichever side the fixture sorts on (%s the built-ins)",
  async (side, base) => {
    const { run, addThenGiveSkill } = await builtinWorld("in-process", base);
    const source = await addThenGiveSkill("use-tack");
    const { resources } = decodeCatalog((await run(["catalog"], 1)).result);
    const paths = resources.map(({ sourcePath }) => sourcePath);
    expect(paths).toEqual(
      [...paths].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)),
    );
    expect(new Set(paths).size).toBe(2);
    expect(paths[0] === source).toBe(side === "before");
  },
);

it("preserves a foreign file at a built-in destination", async () => {
  const { run, link } = await builtinWorld("in-process");
  mkdirSync(dirname(link("use-tack")), { recursive: true });
  writeFileSync(link("use-tack"), "operator-owned\n");
  await run(["sync", "--user", "--apply"], 1);
  expect(readFileSync(link("use-tack"), "utf8")).toBe("operator-owned\n");
  expect(lstatSync(link("use-tack", ".cursor")).isSymbolicLink()).toBe(true);
});
