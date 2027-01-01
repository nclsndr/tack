import { fakeGit } from "#test/support/fake-git.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { skillText, write, writeUnder } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { commandPathOf } from "@tackup/definitions";
import { commandSpecs } from "../../src/cli/commands/command-specs.ts";
import { Effect, FileSystem, Path } from "effect";

/*
 * One source, `team`, declares the skill `review` and the docs `handbook`; one project, `app`. Docs
 * is off until a test turns it on, so each command that reads the catalog names the need.
 */
const fixture = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.realPath(
    yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-extension-needed-" }),
  );
  const projectRoot = path.join(root, "app");
  const team = path.join(root, "team");
  yield* fileSystem.makeDirectory(path.join(root, ".claude"), { recursive: true });
  yield* fileSystem.makeDirectory(projectRoot, { recursive: true });
  yield* fileSystem.makeDirectory(path.join(root, "anchor"), { recursive: true });
  yield* write(
    path.join(team, "tack.yaml"),
    "version: 1\nname: team\nguidance:\n  - when: Always.\n    body: Branch first.\nskills:\n  - path: skills\ndocs:\n  - name: handbook\n    path: notes\n",
  );
  yield* write(path.join(team, "notes", "guide.md"), "# Guide\n");
  yield* write(path.join(team, "skills", "review", "SKILL.md"), skillText("review"));
  const git = fakeGit(path.join(root, "anchor"), [{ path: projectRoot }]);
  const tack = (arguments_: ReadonlyArray<string>) =>
    runHost({
      args: ["--json", ...arguments_],
      git,
      env: { HOME: root, TACK_STATE_DIR: path.join(root, "state") },
    }).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout)));
  return { root, team, projectRoot, git, tack };
});

const need = {
  code: "extension-needed",
  details: {
    extension: "docs",
    sources: ["team"],
    kinds: ["docs"],
    next: ["tack", "extension", "enable", "docs"],
  },
  message:
    "Source team declares docs, which the docs extension handles, and it is off on this machine. Run tack extension enable docs to use them.",
};

const needsOf = (envelope: { readonly diagnostics: ReadonlyArray<{ readonly code: string }> }) =>
  envelope.diagnostics.filter(({ code }) => code === "extension-needed");

it.layer(LiveTestLayer)("an extension a source needs while it is off", (test) => {
  test.effect("is named once by init, in its plan, its application and its next commands", () =>
    Effect.gen(function* () {
      const { team, tack } = yield* fixture;
      const first = yield* tack(["init"]);
      expect(first.plan).toMatchObject({ extensionsNeeded: [] });
      expect(needsOf(first)).toEqual([]);
      yield* tack(["source", "add", team, "--apply"]);
      const again = yield* tack(["init"]);
      const listed = {
        extension: "docs",
        sources: ["team"],
        kinds: ["docs"],
        command: ["tack", "extension", "enable", "docs"],
      };
      expect(again.plan).toMatchObject({ extensionsNeeded: [listed] });
      expect(again.applied).toMatchObject({ extensionsNeeded: [listed] });
      expect(needsOf(again)).toEqual([{ ...need, severity: "info" }]);
      expect(again.next).toContain("tack extension enable docs");
      expect(again.status).toBe("success");
    }),
  );

  test.effect("is an info line of source add, before and after it registers the source", () =>
    Effect.gen(function* () {
      const { team, tack } = yield* fixture;
      yield* tack(["init"]);
      expect(needsOf(yield* tack(["source", "add", team]))).toEqual([
        { ...need, severity: "info" },
      ]);
      const added = yield* tack(["source", "add", team, "--apply"]);
      expect(needsOf(added)).toEqual([{ ...need, severity: "info" }]);
      expect(needsOf(yield* tack(["catalog"]))).toEqual([{ ...need, severity: "info" }]);
    }),
  );

  test.effect("warns sync and status without making them partial, until docs is on", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { root, team, projectRoot, tack } = yield* fixture;
      yield* tack(["init"]);
      yield* tack(["source", "add", team, "--apply"]);
      yield* tack(["project", "add", "app", "--repository-cwd", projectRoot, "--apply"]);
      for (const command of [
        ["sync", "--project", "app"],
        ["sync", "--project", "app", "--apply"],
        ["status", "--project", "app"],
      ]) {
        const envelope = yield* tack(command);
        expect(needsOf(envelope), command.join(" ")).toEqual([{ ...need, severity: "warning" }]);
        expect(envelope.status, command.join(" ")).toBe("success");
      }
      const doctor = yield* tack(["doctor"]);
      expect(doctor.result).toMatchObject({
        checks: expect.arrayContaining([
          expect.objectContaining({
            id: "extensions",
            outcome: "warning",
            message: need.message,
            subjects: ["docs"],
            // Like every check, it names the state this run read, when the operator chose one.
            next: ["tack", "--state-dir", path.join(root, "state"), "extension", "enable", "docs"],
          }),
        ]),
      });
      yield* tack(["extension", "enable", "docs"]);
      expect(needsOf(yield* tack(["sync", "--project", "app"]))).toEqual([]);
      expect(needsOf(yield* tack(["status", "--project", "app"]))).toEqual([]);
      expect(needsOf(yield* tack(["catalog"]))).toEqual([]);
    }),
  );

  test.effect("runs no document rule of source check while docs is off, and says so once", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { team, tack } = yield* fixture;
      const page = path.join(team, "notes", "guide.md");
      yield* tack(["init"]);
      const off = yield* tack(["source", "check", page]);
      expect(off.status).toBe("success");
      // A page checks its whole source, with the pages it holds.
      expect(off.result).toMatchObject({
        checks: expect.arrayContaining([{ kind: "docs", path: page, details: [] }]),
      });
      expect(needsOf(off)).toEqual([
        {
          code: "extension-needed",
          details: {
            extension: "docs",
            kinds: ["docs"],
            paths: [page],
            next: ["tack", "extension", "enable", "docs"],
          },
          message:
            "The check found a document, which the docs extension checks, and it is off on this machine. Run tack extension enable docs to check their figures, icons, components, imports and frontmatter, and any reader settings.",
          severity: "info",
        },
      ]);
      const second = path.join(team, "notes", "second.md");
      yield* write(second, "# Second\n");
      expect(needsOf(yield* tack(["source", "check", page, second]))).toMatchObject([
        { message: expect.stringMatching(/^The check found 2 documents, which/) },
      ]);
      yield* tack(["extension", "enable", "docs"]);
      const on = yield* tack(["source", "check", page]);
      expect(needsOf(on)).toEqual([]);
      expect(on.result).toMatchObject({
        checks: expect.arrayContaining([
          { kind: "docs", path: page, details: expect.arrayContaining(["Figures (0)"]) },
        ]),
      });
    }),
  );

  test.effect("warns in the text and the preview of a profile whose docs stay unused", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { root, team, projectRoot, git, tack } = yield* fixture;
      const writeTeam = writeUnder(team);
      yield* writeTeam(
        "tack.yaml",
        "version: 1\nname: team\nskills:\n  - path: skills\ndocs:\n  - name: handbook\n    path: notes\nprofiles:\n  - name: ci\n    path: ci.yaml\nbundle-support:\n  - {kind: docs, name: handbook, complete: true, files: [], prerequisites: []}\n",
      );
      yield* writeTeam(
        "ci.yaml",
        "version: 1\nname: ci\nmembers: [team:skill:review, team:docs:handbook]\n",
      );
      const target = ["--project", "app", "--target-root", projectRoot];
      const text = (arguments_: ReadonlyArray<string>, state: string) =>
        runHost({
          args: ["--state-dir", path.join(root, state), ...arguments_],
          git,
          env: { HOME: root, NO_COLOR: "1" },
        }).pipe(Effect.map(({ stdout }) => stdout));
      yield* tack(["init"]);
      yield* tack(["source", "add", team, "--apply"]);
      yield* tack(["project", "add", "app", "--repository-cwd", projectRoot, "--apply"]);
      const applied = yield* text(["profile", "apply", "team:ci", ...target], "state");
      expect(applied).toContain("extension-needed");
      expect(applied).toContain("unused while the docs extension is off");

      const enabling = yield* tack(["profile", "enable", "team:ci", "--project", "app"]);
      expect(needsOf(enabling)).toEqual([{ ...need, severity: "warning" }]);
      const enabled = yield* text(["profile", "enable", "team:ci", "--project", "app"], "state");
      expect(enabled).toContain("extension-needed");
      expect(enabled).toContain("unused while the docs extension is off");

      const file = path.join(root, "ci.tar.gz");
      expect((yield* tack(["bundle", "export", "team:ci", file, "--apply"])).status).toBe(
        "success",
      );
      // A state with no source: only the bundle says what it would need.
      const bundle = ["bundle", "apply", file, ...target];
      yield* text(["init"], "fresh");
      yield* text(["project", "add", "app", "--repository-cwd", projectRoot, "--apply"], "fresh");
      const preview = decodeEnvelope(yield* text(["--json", ...bundle], "fresh"));
      const [previewed] = needsOf(preview);
      expect(previewed).toMatchObject({ details: { extension: "docs", kinds: ["docs"] } });
      expect(yield* text(bundle, "fresh")).toContain("extension-needed");
      // The preview names the source as the application registers it.
      const done = decodeEnvelope(yield* text(["--json", ...bundle, "--apply"], "fresh"));
      expect(needsOf(done)).toEqual([previewed]);
    }),
  );

  test.effect("lists the sources that need each extension, off or on", () =>
    Effect.gen(function* () {
      const { team, tack } = yield* fixture;
      yield* tack(["init"]);
      yield* tack(["source", "add", team, "--apply"]);
      const listed = {
        extensions: [
          { id: "docs", sources: ["team"] },
          { id: "scripts", sources: [] },
        ],
      };
      expect((yield* tack(["extension"])).result).toMatchObject(listed);
      yield* tack(["extension", "enable", "docs"]);
      expect((yield* tack(["extension"])).result).toMatchObject(listed);
    }),
  );

  test.effect("leaves docs out of the root help while it is off, and lists it once on", () =>
    Effect.gen(function* () {
      const { root, git, tack } = yield* fixture;
      const rootHelp = runHost({
        git,
        args: ["--help", "--state-dir", `${root}/state`],
        env: { HOME: root, NO_COLOR: "1" },
      }).pipe(Effect.map(({ stdout }) => stdout));
      yield* tack(["init"]);
      expect(yield* rootHelp).not.toMatch(/\bdocs\b|\bmounts?\b/i);
      yield* tack(["extension", "enable", "docs"]);
      expect(yield* rootHelp).toMatch(/\bdocs attach\b/);
    }),
  );

  test.effect("leaves every docs word out of core help, guides and skills while it is off", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const fileSystem = yield* FileSystem.FileSystem;
      const { root, team, projectRoot, git, tack } = yield* fixture;
      const text = (arguments_: ReadonlyArray<string>) =>
        runHost({
          git,
          args: ["--state-dir", path.join(root, "state"), ...arguments_],
          env: { HOME: root, NO_COLOR: "1" },
        }).pipe(Effect.map(({ stdout }) => stdout));
      yield* tack(["init"]);
      yield* tack(["source", "add", team, "--apply"]);
      yield* tack(["project", "add", "app", "--repository-cwd", projectRoot, "--apply"]);
      yield* tack(["pick", "include", "team:skill:review", "--user"]);
      yield* tack(["sync", "--user", "--apply"]);
      const docsWord = /\b(docs|mounts?)\b/i;
      // `extension` names the extensions on purpose, and `catalog` lists its kinds from the kind table.
      const words = commandSpecs
        .filter((spec) => spec.owner === "core")
        .map((spec) => commandPathOf(spec.tag, spec.path))
        .filter(([first]) => first !== "extension" && first !== "catalog");
      for (const command of words)
        expect(yield* text([...command, "--help"]), command.join(" ")).not.toMatch(docsWord);
      expect(yield* text(["guide", "agent-instructions"])).not.toMatch(docsWord);
      // Every skill Tack generates, the guidance skill of a source with docs included.
      const generated = path.join(root, "state", "generated");
      const skills = (yield* fileSystem.readDirectory(generated, { recursive: true })).filter(
        (file) => path.basename(file) === "SKILL.md",
      );
      expect(skills.map((file) => path.dirname(file)).sort()).toEqual([
        path.join("projects", "app", "team-guidance-tk"),
        path.join("user", "tack-user-resources"),
        path.join("user", "team-guidance-tk"),
      ]);
      for (const file of skills)
        expect(yield* fileSystem.readFileString(path.join(generated, file)), file).not.toMatch(
          docsWord,
        );
      expect(yield* tack(["sync", "--no-docs"])).toMatchObject({
        command: "sync",
        diagnostics: [{ code: "extension-disabled" }],
        next: ["tack extension enable docs"],
      });
      yield* tack(["extension", "enable", "docs"]);
      expect(yield* text(["sync", "--help"])).toContain("--no-docs");
    }),
  );

  test.effect(
    "leaves scripts and the run mode out of the root help while it is off, and lists them once on",
    () =>
      Effect.gen(function* () {
        const { root, git, tack } = yield* fixture;
        const rootHelp = runHost({
          git,
          args: ["--help", "--state-dir", `${root}/state`],
          env: { HOME: root, NO_COLOR: "1" },
        }).pipe(Effect.map(({ stdout }) => stdout));
        yield* tack(["init"]);
        expect(yield* rootHelp).not.toMatch(/\bscripts?\b|\btypes\b|\brun\b/i);
        yield* tack(["extension", "enable", "scripts"]);
        const on = yield* rootHelp;
        expect(on).toMatch(/^ {2}\(run\) {10}executes a declared script$/m);
        expect(on).toMatch(/\bscript run <reference>/);
      }),
  );

  test.effect(
    "keeps its mounts while it is off, and leaves its part out of sync, status and doctor",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { team, projectRoot, tack } = yield* fixture;
        yield* tack(["init"]);
        yield* tack(["source", "add", team, "--apply"]);
        yield* tack(["project", "add", "app", "--repository-cwd", projectRoot, "--apply"]);
        yield* tack(["extension", "enable", "docs"]);
        yield* tack(["docs", "attach", "team:handbook", "--project", "app"]);
        yield* tack(["sync", "--project", "app", "--apply"]);
        const before = yield* tack(["status", "--project", "app"]);
        expect(before.result).toMatchObject({ projects: [{ docsDestination: ".tack/docs" }] });
        const mounts = path.join(projectRoot, ".tack", "docs");
        const [registration = ""] = yield* fileSystem.readDirectory(mounts);
        const guide = path.join(mounts, registration, "handbook", "guide.md");
        expect(yield* fileSystem.readFileString(guide)).toBe("# Guide\n");
        yield* tack(["extension", "disable", "docs"]);

        const sync = yield* tack(["sync", "--project", "app", "--apply"]);
        expect(sync.status).toBe("success");
        expect(needsOf(sync)).toEqual([{ ...need, severity: "warning" }]);
        expect(sync).toMatchObject({ plan: { mounts: [] } });
        expect(yield* fileSystem.readFileString(guide)).toBe("# Guide\n");
        const status = yield* tack(["status", "--project", "app"]);
        expect(JSON.stringify(status.result)).not.toContain("docsDestination");
        const doctor = yield* tack(["doctor"]);
        expect(doctor.result).toMatchObject({
          checks: expect.not.arrayContaining([expect.objectContaining({ id: "docs" })]),
        });

        yield* tack(["extension", "enable", "docs"]);
        const again = yield* tack(["status", "--project", "app"]);
        expect(again.result).toMatchObject({ projects: [{ docsDestination: ".tack/docs" }] });
      }),
  );
});
