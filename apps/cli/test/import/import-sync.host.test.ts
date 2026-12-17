/* oxlint-disable typescript/no-unsafe-type-assertion -- Tests read JSON envelopes whose shape each test asserts; Public plans use Effect-style tagged unions. */
import { skillText } from "#test/support/source-tree.ts";
import { mkdir, readFile, readlink, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addProject, makeSystemWorld, type SystemWorld } from "#test/support/import-system.ts";

/** What the next sync does with an imported skill, against what it does for an equal source. */

const pdfCommit = { files: { "skills/pdf/SKILL.md": skillText("pdf") } } as const;
const importPdf = [
  "import",
  "add",
  "github:acme/skills",
  "--skill",
  "pdf",
  "--into",
  "personal-brain",
];

/**
 * Registers another source that holds the skills, as a plain directory, and delivers it as
 * `source add --apply` does: its outcome is `classification`.
 */
const addSource = async (
  world: SystemWorld,
  name: string,
  skills: Readonly<Record<string, string>>,
  classification: "success" | "partial" = "success",
) => {
  const directory = join(world.root, name);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "tack.yaml"),
    `version: 1\nname: ${name}\nskills:\n  - path: skills\n`,
  );
  for (const [skill, text] of Object.entries(skills)) {
    await mkdir(join(directory, "skills", skill), { recursive: true });
    await writeFile(join(directory, "skills", skill, "SKILL.md"), text);
  }
  const added = await world.json(["source", "add", directory, "--apply"]);
  expect(added.envelope.classification).toBe(classification);
  return directory;
};

type Unit = {
  readonly target: { readonly projectName?: string; readonly _tag: string };
  readonly collisions: ReadonlyArray<{ readonly name: string }>;
  readonly linkedForUser?: ReadonlyArray<{ readonly sourceRegistrationId: string }>;
  readonly summary: Readonly<Record<string, number>>;
  readonly actions: ReadonlyArray<{
    readonly _tag: string;
    readonly reason?: string;
    readonly destinationPath?: string;
    readonly evidence?: { readonly address: { readonly name: string } };
  }>;
};

/** The registration ID of the source with this label; the test fails when no source has it. */
const registrationIdOf = async (world: SystemWorld, label: string) => {
  const { sources } = (await world.json(["source"])).envelope.result as {
    readonly sources: ReadonlyArray<{ label?: string; registration: { id: string } }>;
  };
  const id = sources.find((source) => source.label === label)?.registration.id;
  expect(id, label).toBeTypeOf("string");
  return id ?? "";
};

/** The sync plan's units, in a form that does not depend on paths or registration IDs. */
const syncRows = async (world: SystemWorld, name: string) => {
  const run = await world.json(["sync", "--all"]);
  const { units } = (
    run.envelope.plan as { readonly resources: { readonly units: ReadonlyArray<Unit> } }
  ).resources;
  return units
    .map((unit) => ({
      target: unit.target.projectName ?? unit.target._tag,
      collisions: unit.collisions.map((collision) => collision.name).filter((n) => n === name),
      actions: unit.actions
        .filter((action) => (action.destinationPath ?? "").endsWith(`/${name}`))
        .map((action) => [action._tag, action.reason ?? ""]),
      summary: unit.summary,
    }))
    .sort((left, right) => (left.target < right.target ? -1 : 1));
};

describe("parity with source add", () => {
  it("refuses to import a name another source holds, as source add refuses a source that holds it, writing nothing", async () => {
    const world = await makeSystemWorld({ inProcess: true, commits: [pdfCommit] });
    const other = await addSource(world, "other", { pdf: skillText("pdf") });
    await addProject(world, "demo");
    expect((await world.json(["adapter", "enable", "codex", "--apply"])).exitCode).toBe(0);
    expect((await world.json(["sync", "--all", "--apply"])).exitCode).toBe(0);
    const link = join(world.root, "projects", "demo", ".agents", "skills", "pdf");
    expect(await readlink(link)).toContain("other/skills/pdf");
    const before = await readFile(join(world.brain, "tack.yaml"), "utf8");

    const taken = `the skill pdf of the source other at ${join(other, "skills", "pdf")}`;
    for (const apply of [[], ["--apply"]]) {
      const refused = await world.json([...importPdf, ...apply]);
      expect(refused.exitCode).toBe(2);
      expect(refused.envelope.diagnostics).toMatchObject([
        {
          code: "import-candidate-not-importable",
          message: expect.stringContaining(`The skill pdf to import has the name of ${taken}.`),
        },
      ]);
    }
    expect(await readFile(join(world.brain, "tack.yaml"), "utf8")).toBe(before);

    // The equivalent: registering a second source that holds a skill of the same name.
    const twin = join(world.root, "brain2");
    await mkdir(join(twin, "skills", "pdf"), { recursive: true });
    await writeFile(
      join(twin, "tack.yaml"),
      "version: 1\nname: brain2\nskills:\n  - path: skills\n",
    );
    await writeFile(join(twin, "skills", "pdf", "SKILL.md"), skillText("pdf"));
    for (const apply of [[], ["--apply"]]) {
      const refused = await world.json(["source", "add", twin, ...apply]);
      expect(refused.exitCode).toBe(2);
      expect(refused.envelope.diagnostics).toMatchObject([
        { code: "resource-name-taken", message: expect.stringContaining(`name of ${taken}.`) },
      ]);
    }
    expect(await readlink(link)).toContain("other/skills/pdf");
  }, 120_000);
});

describe("reach equals sync", () => {
  it("lists the projects and user decision that sync plans after apply", async () => {
    const world = await makeSystemWorld({
      inProcess: true,
      commits: [
        {
          files: {
            "skills/pdf/SKILL.md": skillText("pdf", {
              tack: ["projects: [alpha, beta]", "user-activation: default"],
            }),
          },
        },
      ],
    });
    for (const name of ["alpha", "beta", "gamma"]) await addProject(world, name);
    expect((await world.json(["adapter", "enable", "codex", "--apply"])).exitCode).toBe(0);
    expect((await world.json(["sync", "--all", "--apply"])).exitCode).toBe(0);

    const preview = await world.json(importPdf);
    expect(preview.envelope.classification).toBe("success");
    const [reach] = (
      preview.envelope.plan as {
        readonly reach: ReadonlyArray<{
          readonly projects: ReadonlyArray<{ project: string; receives: boolean; reason?: string }>;
          readonly user: { receives: boolean };
        }>;
      }
    ).reach;
    const received = (project: string) =>
      reach?.projects.find((entry) => entry.project === project);
    // alpha and beta receive it; gamma is outside the skill's own project list; the user
    // namespace takes it by upstream metadata.
    expect(received("alpha")).toMatchObject({ receives: true });
    expect(received("beta")).toMatchObject({ receives: true });
    expect(received("gamma")).toMatchObject({ receives: false });
    expect(received("gamma")?.reason).toContain("metadata.tack.projects");
    expect(reach?.user.receives).toBe(true);

    expect((await world.json([...importPdf, "--apply"])).envelope.classification).toBe("success");
    const run = await world.json(["sync", "--all"]);
    const { units } = (
      run.envelope.plan as { readonly resources: { readonly units: ReadonlyArray<Unit> } }
    ).resources;
    const brain = await registrationIdOf(world, "personal-brain");
    const unit = (target: string) =>
      units.find((entry) => (entry.target.projectName ?? entry.target._tag) === target);
    const involvesBrain = (entry: Unit | undefined) =>
      entry !== undefined &&
      (entry.actions.some(
        (action) =>
          action._tag === "link-create" &&
          (action.destinationPath ?? "").endsWith("/pdf") &&
          JSON.stringify(action).includes(brain),
      ) ||
        JSON.stringify(entry.collisions).includes(brain) ||
        (entry.linkedForUser ?? []).some((address) => address.sourceRegistrationId === brain));
    // What sync plans for each namespace agrees with the preview's reach: alpha and beta receive
    // it through the user's link, so their own units do not link it.
    for (const project of ["alpha", "beta"]) {
      expect(involvesBrain(unit(project)), project).toBe(true);
      expect(unit(project)?.linkedForUser, project).toHaveLength(1);
    }
    expect(involvesBrain(unit("gamma"))).toBe(false);
    expect(involvesBrain(unit("user"))).toBe(true);
    for (const target of ["alpha", "beta", "gamma", "user"])
      expect(unit(target)?.collisions, target).toEqual([]);
  }, 180_000);
});

describe("delivery after import", () => {
  it("catalogs the skill under the destination and sync links the folder, live for later edits", async () => {
    const world = await makeSystemWorld({ inProcess: true, commits: [pdfCommit] });
    const project = await addProject(world, "demo");
    expect((await world.json(["adapter", "enable", "codex", "--apply"])).exitCode).toBe(0);
    expect((await world.json([...importPdf, "--apply"])).envelope.classification).toBe("success");

    const catalog = await world.json(["catalog", "--kind", "skill"]);
    const brainId = await registrationIdOf(world, "personal-brain");
    const entry = (
      catalog.envelope.result as {
        readonly resources: ReadonlyArray<{
          address: { name: string; sourceRegistrationId: string };
          directoryPath: string;
        }>;
      }
    ).resources.find((resource) => resource.address.name === "pdf");
    expect(entry?.address.sourceRegistrationId).toBe(brainId);
    expect(entry?.directoryPath).toBe(join(world.brain, "skills", "pdf"));
    expect(catalog.envelope.result).toHaveProperty("issues", []);

    const rows = await syncRows(world, "pdf");
    expect(rows.find((row) => row.target === "demo")).toMatchObject({
      actions: [["link-create", ""]],
      collisions: [],
    });
    expect((await world.json(["sync", "--all", "--apply"])).envelope.classification).toBe(
      "success",
    );
    const link = join(project, ".agents", "skills", "pdf");
    expect(await realpath(link)).toBe(await realpath(join(world.brain, "skills", "pdf")));
    // The copy is the operator's: an edit in the destination is live through the link.
    await writeFile(
      join(world.brain, "skills", "pdf", "SKILL.md"),
      skillText("pdf", { frontmatter: "license: MIT\n" }),
    );
    expect(await readFile(join(link, "SKILL.md"), "utf8")).toContain("license: MIT");
    // And the edit is a local change the listing reports.
    const listed = (
      (await world.json(["import"])).envelope.result as {
        readonly imports: ReadonlyArray<{
          local: { state: string; changed: ReadonlyArray<string> };
        }>;
      }
    ).imports;
    expect(listed[0]?.local).toMatchObject({ state: "changed", changed: ["SKILL.md"] });
  }, 120_000);
});
