import { fakeGit } from "#test/support/fake-git.ts";
import { skillText, write } from "#test/support/source-tree.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { runHost } from "#test/support/host-runner.ts";
import { enableAdapters } from "../../src/features/reconciliation/adapter.test-support.ts";
import { stateOptionsAt } from "#test/support/state-fixture.ts";

/*
 * Two sources, `team` and `me`, both provide the skill `review`; `team` also provides `lint`, which
 * requires `notes` from `me` without declaring it, and the docs `handbook`. Every command runs
 * through the real host in human mode, so the references come from the catalog the host reads.
 */

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/;

const fixture = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.realPath(
    yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-human-references-test-" }),
  );
  const stateDirectory = path.join(root, "state");
  const anchor = path.join(root, "anchor");
  const projectRoot = path.join(root, "project");
  const team = path.join(root, "team");
  const me = path.join(root, "me");
  yield* Effect.forEach([anchor, projectRoot], (directory) =>
    fileSystem.makeDirectory(directory, { recursive: true }),
  );
  yield* write(
    path.join(team, "tack.yaml"),
    "version: 1\nname: team\nskills:\n  - path: skills\ndocs:\n  - name: handbook\n    path: notes\n",
  );
  yield* write(path.join(team, "notes", "guide.md"), "# Guide\n");
  yield* write(
    path.join(team, "skills", "review", "SKILL.md"),
    skillText("review", { tack: ["activation: default"], body: "" }),
  );
  yield* write(
    path.join(team, "skills", "lint", "SKILL.md"),
    skillText("lint", {
      tack: [
        "activation: default",
        "dependencies:",
        "  - kind: skill",
        "    name: notes",
        "    source: me",
      ],
      body: "",
    }),
  );
  yield* write(path.join(me, "tack.yaml"), "version: 1\nname: me\nskills:\n  - path: skills\n");
  yield* write(
    path.join(me, "skills", "review", "SKILL.md"),
    skillText("review", { tack: ["activation: default"], body: "" }),
  );
  yield* write(
    path.join(me, "skills", "notes", "SKILL.md"),
    skillText("notes", { tack: ["activation: default"], body: "" }),
  );
  const git = fakeGit(anchor, [{ path: projectRoot }]);
  /** Runs one command and returns what the operator would read, without the exit result. */
  const tack = (arguments_: ReadonlyArray<string>) =>
    runHost({
      args: ["--state-dir", stateDirectory, ...arguments_],
      git,
      env: { HOME: root },
    }).pipe(Effect.map(({ stdout }) => stdout));
  yield* tack(["state", "init"]);
  yield* tack(["extension", "enable", "docs"]);
  yield* tack(["source", "add", team, "--apply"]);
  yield* tack(["source", "add", me, "--apply"]);
  yield* tack(["project", "add", "workspace", "--repository-cwd", projectRoot, "--apply"]);
  yield* enableAdapters(stateOptionsAt(stateDirectory, root), ["claude"]);
  return { tack };
});

it.layer(LiveTestLayer)("shortest references in human output", (referencesIt) => {
  referencesIt.effect(
    "names each selectable resource as source:kind:name and docs by their shortest reference",
    () =>
      Effect.gen(function* () {
        const { tack } = yield* fixture;
        const output = yield* tack(["catalog", "--kind", "skill"]);
        expect(output).toMatch(/^ {2}me:skill:review +me\b/m);
        expect(output).toMatch(/^ {2}team:skill:review +team\b/m);
        expect(output).toMatch(/^ {2}team:skill:lint +team\b/m);
        expect(output).toMatch(/^ {2}me:skill:notes +me\b/m);
        expect(output).not.toMatch(uuid);
        // Each separator joins two parts of the cell: none dangles before the description.
        for (const line of output.slice(output.indexOf("Skills (")).split("\n"))
          expect(line).not.toMatch(/ ·( {2,}|$)/);
        const docs = yield* tack(["catalog", "--kind", "docs"]);
        expect(docs).toMatch(/^ {2}handbook +team\b/m);
        expect(docs).not.toMatch(uuid);
      }),
  );

  referencesIt.effect("refuses a short reference and points to the catalog's references", () =>
    Effect.gen(function* () {
      const { tack } = yield* fixture;
      const output = yield* tack(["pick", "include", "review", "--project", "workspace"]);
      expect(output.replace(/\n\s+/g, " ")).toContain(
        "review is not a resource reference. Write source:kind:name, where kind is skill, command, or agent, such as tools:skill:review. Did you mean me:skill:review or team:skill:review? Run tack catalog to list each resource's reference.",
      );
      expect(output).toMatch(/^Next\n {2}tack catalog$/m);
      expect(output).not.toMatch(uuid);
      // Each source's reference names its own resource, whatever name the two share.
      for (const source of ["me", "team"])
        expect(
          yield* tack(["pick", "include", `${source}:skill:review`, "--project", "workspace"]),
        ).toContain(`Set ${source}:skill:review to include for project workspace.`);
    }),
  );

  referencesIt.effect("confirms a pick and lists it by reference, never by registration ID", () =>
    Effect.gen(function* () {
      const { tack } = yield* fixture;
      const set = yield* tack(["pick", "exclude", "me:skill:review", "--project", "workspace"]);
      expect(set).toContain("Set me:skill:review to exclude for project workspace.");
      expect(set).not.toMatch(uuid);
      yield* tack(["pick", "include", "team:skill:lint", "--project", "workspace"]);
      const list = yield* tack(["pick", "--project", "workspace"]);
      expect(list).toMatch(/− exclude +me:skill:review/);
      expect(list).toMatch(/\+ include +team:skill:lint/);
      expect(list).not.toMatch(uuid);
      const removed = yield* tack(["pick", "remove", "me:skill:review", "--project", "workspace"]);
      expect(removed).toContain("Removed the choice for me:skill:review from project workspace.");
      expect(removed).not.toMatch(uuid);
    }),
  );

  referencesIt.effect("names one exclude command for each collision candidate", () =>
    Effect.gen(function* () {
      const { tack } = yield* fixture;
      const output = yield* tack(["sync", "--project", "workspace"]);
      // A long cell wraps onto an indented line, so the row is matched with its wraps joined.
      expect(output.replace(/\n {3,}/g, " ")).toMatch(
        /collision +review +needed by skill (me:review, skill team:review|team:review, skill me:review)/,
      );
      // The two candidates come in registration order, which is not a property under test.
      const next = output.slice(output.indexOf("Next\n")).split("\n");
      expect(next.slice(1, 3).sort()).toEqual([
        "  tack pick exclude me:skill:review --project workspace",
        "  tack pick exclude team:skill:review --project workspace",
      ]);
      expect(next[3]).toBe("  tack sync --project workspace --apply");
      expect(output).not.toMatch(uuid);
    }),
  );

  referencesIt.effect("says why a dependency is blocked and how to fix it", () =>
    Effect.gen(function* () {
      const { tack } = yield* fixture;
      const output = yield* tack(["sync", "--project", "workspace"]);
      const flat = output.replace(/\n {4}/g, " ");
      expect(flat).toContain(
        "lint needs skill me:notes, from a source that team does not declare. Add me to depends-on in the tack.yaml of team.",
      );
    }),
  );

  referencesIt.effect("attaches docs and lists them by reference", () =>
    Effect.gen(function* () {
      const { tack } = yield* fixture;
      const attached = yield* tack(["docs", "attach", "handbook", "--project", "workspace"]);
      expect(attached).toMatch(/attached +handbook/);
      expect(attached).not.toMatch(/\bsource [0-9a-f-]{36}/);
      const listed = yield* tack(["docs", "--project", "workspace"]);
      expect(listed).toContain("✓ available");
      expect(listed).toMatch(/^ {2}✓ available {2}handbook {2}docs from source team$/m);
      expect(listed).toMatch(/^ {2}! unmounted +handbook$/m);
    }),
  );

  referencesIt.effect("names the .tack/.gitignore the first docs mount writes, not a line", () =>
    Effect.gen(function* () {
      const { tack } = yield* fixture;
      const sync = ["sync", "--project", "workspace", "--no-adapters"];
      yield* tack(["docs", "attach", "handbook", "--project", "workspace"]);
      // How a row wraps depends on the path's length, so it is read with its spacing collapsed.
      const flat = (text: string) => text.replaceAll(/\s+/g, " ");
      expect(flat(yield* tack(sync))).toMatch(/ \+ write \S*\/\.tack\/\.gitignore · /);
      expect(flat(yield* tack([...sync, "--apply"]))).toMatch(/ ✓ wrote \S*\/\.tack\/\.gitignore /);
      // Written once: the next preview has nothing to write.
      expect(yield* tack(sync)).not.toContain(".gitignore");
      expect(yield* tack(["status", "--project", "workspace", "--details"])).not.toMatch(
        /^\/\.tack\/$/m,
      );
    }),
  );
});
