import { bareSkillText, declare, skillText } from "#test/support/source-tree.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { type TackRun } from "#test/support/tack-process.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { recordFilesOf } from "../../src/features/imports/import-files.ts";
import { writeImports } from "../../src/features/imports/import-write.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { onTackWorld, type TackWorld } from "#test/support/tack-world.ts";

const decodeReport = Schema.decodeUnknownSync(DoctorReportSchema, { onExcessProperty: "error" });
const doctorOf = (result: TackRun) => {
  expect(result.stderr).toBe("");
  const envelope = decodeEnvelope(result.stdout);
  const report = decodeReport(envelope.result);
  const check = (id: string) => report.checks.find((candidate) => candidate.id === id);
  return { envelope, report, check, exitCode: result.exitCode };
};

const snapshot = Effect.fnUntraced(function* (fixture: TackWorld) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Every file below the state directory, generated skills included, so a change anywhere shows.
  const entries = yield* fileSystem.readDirectory(fixture.stateDirectory, { recursive: true });
  const files = yield* Effect.filter(entries.toSorted(), (name) =>
    fileSystem
      .stat(path.join(fixture.stateDirectory, name))
      .pipe(Effect.map((info) => info.type === "File")),
  );
  return yield* Effect.forEach(files, (name) =>
    fileSystem
      .readFileString(path.join(fixture.stateDirectory, name))
      .pipe(Effect.map((text) => [name, text] as const)),
  );
});

/** A declaration of the world's skills without its guidance, followed by the given lines. */
const declaration = (...lines: ReadonlyArray<string>) =>
  declare("source", "skills:", "  - path: skills", ...lines);

// The doctor command's process-level smoke test is in `doctor.system.test.ts`.
it.layer(LiveTestLayer)("doctor", (doctorIt) => {
  doctorIt.effect(
    "is healthy on delivered links, built-in skills included, and changes nothing",
    () =>
      onTackWorld(function* ({ must, tack, ...world }) {
        yield* must("adapter", "enable", "codex", "--apply");
        yield* must("sync", "--project", "workspace", "--apply");
        yield* must("sync", "--user", "--apply");
        const before = yield* snapshot(world);
        const { report, check, exitCode } = doctorOf(yield* tack("doctor"));
        expect(exitCode).toBe(0);
        expect(check("state")?.outcome).toBe("ok");
        expect(check("projects")?.outcome).toBe("ok");
        expect(check("links")?.outcome).toBe("ok");
        expect(report.summary.failed).toBe(0);
        expect(yield* snapshot(world)).toEqual(before);
      }),
  );

  doctorIt.effect("checks imported skills, treating local edits as information", () =>
    onTackWorld(function* ({ fs, path, sourceDirectory, stateDirectory, tack, writeSource }) {
      const files = [
        {
          path: "SKILL.md",
          bytes: new TextEncoder().encode(bareSkillText("pdf")),
          executable: false,
        },
      ];
      const recorded = recordFilesOf(files);
      yield* writeImports(sourceDirectory, [
        {
          name: "pdf",
          path: "skills/pdf",
          files,
          newFolders: [],
          record: {
            path: "skills/pdf",
            location: "github:acme/skills",
            transport: "https",
            "ref-kind": "default",
            revision: "a".repeat(40),
            "upstream-path": "skills/pdf",
            "upstream-tree": "b".repeat(40),
            "imported-at": "2026-11-11T12:40:00Z",
            digest: recorded.digest,
            files: recorded.files,
          },
        },
      ]);
      expect(doctorOf(yield* tack("doctor")).check("imports")).toMatchObject({
        outcome: "ok",
        message: expect.stringContaining("1 imported skill, all present and cataloged"),
      });
      yield* writeSource({
        "skills/pdf/SKILL.md": skillText("pdf", { description: "edited", body: "" }),
      });
      expect(doctorOf(yield* tack("doctor")).check("imports")).toMatchObject({ outcome: "ok" });
      yield* fs.remove(path.join(sourceDirectory, "skills/pdf"), { recursive: true });
      const pdf = expect.stringMatching(/:pdf$/);
      expect(doctorOf(yield* tack("doctor")).check("imports")).toMatchObject({
        outcome: "failed",
        subjects: [pdf],
        next: ["tack", "--state-dir", stateDirectory, "import", "remove", pdf],
      });
    }),
  );

  doctorIt.effect("warns about a source that declares nothing without failing the report", () =>
    onTackWorld(function* ({ fs, path, sourceDirectory, tack, writeSource }) {
      yield* fs.remove(path.join(sourceDirectory, "skills"), { recursive: true });
      yield* writeSource({ "tack.yaml": declare("source") });
      const { check, exitCode } = doctorOf(yield* tack("doctor"));
      expect(exitCode).toBe(0);
      expect(check("sources")).toMatchObject({
        outcome: "warning",
        message: expect.stringContaining("manage-tack-sources"),
        subjects: [sourceDirectory],
      });
    }),
  );

  doctorIt.effect(
    "fails the sources check for a source with undeclared resource folders and carries its message",
    () =>
      onTackWorld(function* ({ tack, writeSource }) {
        yield* writeSource({ "tack.yaml": declare("source") });
        const { check, exitCode } = doctorOf(yield* tack("doctor"));
        expect(exitCode).toBe(1);
        expect(check("sources")).toMatchObject({
          outcome: "failed",
          message: expect.stringContaining("Tack reads resources only from declarations"),
        });
        expect(check("sources")?.message).toContain("`skills/`");
      }),
  );

  doctorIt.effect("groups declaration problems per source in the sources check", () =>
    onTackWorld(function* ({ sourceDirectory, stateDirectory, tack, writeSource }) {
      yield* writeSource({
        "tack.yaml": declaration("  - path: nowhere", "  - pth: typo"),
        "skills/broken/SKILL.md": "no frontmatter",
      });
      const { check, exitCode } = doctorOf(yield* tack("doctor"));
      expect(exitCode).toBe(0);
      expect(check("sources")).toMatchObject({
        outcome: "warning",
        subjects: [sourceDirectory],
        next: ["tack", "--state-dir", stateDirectory, "catalog"],
      });
      const message = check("sources")?.message;
      expect(message).toContain("3 catalog candidates quarantined in 1 source");
      expect(message).toContain("2 declaration problems");
      expect(message).toContain("1 other problem");
    }),
  );

  doctorIt.effect(
    "reports every pick as pinned and names dependency sources that need registration",
    () =>
      onTackWorld(function* ({ must, tack, writeSource }) {
        yield* must("pick", "include", "source:skill:valid", "--project", "workspace");
        yield* writeSource({
          "tack.yaml": declaration("depends-on:", "  - missing"),
          "skills/needs-lint/SKILL.md": skillText("needs-lint", {
            description: "Needs lint",
            tack: ["dependencies:", "  - missing:skill:lint"],
            body: "",
          }),
        });
        const { check } = doctorOf(yield* tack("doctor"));
        expect(check("unregistered-dependency-source")).toMatchObject({
          outcome: "warning",
          message: expect.stringContaining("tack source add"),
        });
      }),
  );

  doctorIt.effect("fails on a drifted link, names the project preview and exits 1", () =>
    onTackWorld(function* ({ fs, must, path, tack, ...world }) {
      yield* must("adapter", "enable", "codex", "--apply");
      yield* must("sync", "--project", "workspace", "--apply");
      yield* must("sync", "--user", "--apply");
      const link = path.join(world.primaryRoot, ".agents", "skills", "valid");
      yield* fs.remove(link);
      yield* fs.symlink(world.repositoryRoot, link);
      const before = yield* snapshot(world);
      const { envelope, check, exitCode } = doctorOf(yield* tack("doctor"));
      expect(exitCode).toBe(1);
      expect(envelope).toMatchObject({ classification: "domain", status: "failure" });
      expect(envelope.diagnostics).toEqual([
        expect.objectContaining({ code: "doctor-check-failed", details: { check: "links" } }),
      ]);
      expect(check("links")).toMatchObject({
        outcome: "failed",
        subjects: ["workspace"],
        next: ["tack", "--state-dir", world.stateDirectory, "sync", "--project", "workspace"],
      });
      expect(check("projects")?.outcome).toBe("ok");
      expect(yield* snapshot(world)).toEqual(before);
      expect(yield* fs.readLink(link)).toBe(world.repositoryRoot);
    }),
  );

  doctorIt.effect("points an unmounted attached docs resource at its mount preview", () =>
    onTackWorld(function* ({ must, stateDirectory, tack, writeSource }) {
      yield* writeSource({
        "notes/a.md": "# A\n",
        "tack.yaml": declaration("docs:", "  - name: notes", "    path: notes"),
      });
      yield* must("docs", "attach", "notes", "--project", "workspace");
      const { check, exitCode } = doctorOf(yield* tack("doctor"));
      expect(exitCode).toBe(0);
      expect(check("docs")).toMatchObject({
        outcome: "warning",
        subjects: ["workspace"],
        next: ["tack", "--state-dir", stateDirectory, "sync", "--project", "workspace"],
      });
    }),
  );

  doctorIt.effect("fails on a docs resource whose reader configuration is broken", () =>
    onTackWorld(function* ({ must, tack, writeSource }) {
      yield* writeSource({
        "broken/a.md": "# A\n",
        "broken.reader.yaml": "version: 1\ncontent: [unterminated\n",
        "tack.yaml": declaration(
          "docs:",
          "  - name: broken",
          "    path: broken",
          "    reader: broken.reader.yaml",
        ),
      });
      yield* must("docs", "attach", "broken", "--project", "workspace");
      const { check, exitCode } = doctorOf(yield* tack("doctor"));
      expect(exitCode).toBe(1);
      expect(check("docs")).toMatchObject({ outcome: "failed", subjects: ["workspace"] });
    }),
  );

  doctorIt.effect("fails the state check on a newer format and skips the rest", () =>
    onTackWorld(function* ({ fs, stateDirectory, tack }) {
      yield* fs.writeFileString(`${stateDirectory}/state.json`, '{"format":99,"data":{}}\n');
      const { check, exitCode } = doctorOf(yield* tack("doctor"));
      expect(exitCode).toBe(1);
      expect(check("state")).toMatchObject({ outcome: "failed", next: ["tack", "upgrade"] });
      expect(check("links")?.outcome).toBe("skipped");
    }),
  );

  doctorIt.effect("exits 3 when the state document is corrupt", () =>
    onTackWorld(function* ({ fs, stateDirectory, tack }) {
      yield* fs.writeFileString(`${stateDirectory}/state.json`, '{"format":1,');
      const result = yield* tack("doctor");
      expect(result.exitCode).toBe(3);
      expect(decodeEnvelope(result.stdout)).toMatchObject({
        classification: "persistence",
        result: null,
      });
    }),
  );
});
