import { docsListOutcome } from "@tackup/extension-docs/commands";
import { docsList } from "@tackup/definitions";
import { outcomeBuildersOf } from "../envelope/outcomes.ts";
import { projectList } from "../commands/projects.ts";
import { sourceList } from "../commands/sources.ts";
import { fakeGit } from "#test/support/fake-git.ts";
import { write } from "#test/support/source-tree.ts";
import { beforeAll, describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Record, Schema } from "effect";
import { ExtensionListPayloadSchema } from "../../features/extensions/extensions.ts";
import {
  expectViewContract,
  flat,
  lines as linesOf,
  renderView,
  styleOf,
} from "./human.test-support.ts";
import { renderDedicated } from "./render.ts";
import { views } from "#test/support/views.ts";
import { commandNameOf } from "../commands/index.ts";
import { createPublicEnvelope, type PublicEnvelope } from "../envelope/public-outcome.ts";
import { projectsOutcome, resultOutcome, sourcesOutcome } from "../envelope/outcomes.ts";
import { appliedOutcome } from "../envelope/outcomes.test-support.ts";
import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { hintsIn, parseHintsIn } from "#test/support/hints.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";

type Captured = {
  readonly envelopes: Readonly<Record<string, PublicEnvelope>>;
  readonly root: string;
};

/** Drives real operations against a temporary state and keeps the envelopes they print. */
const capture = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-human-inspections-" });
  const canonicalRoot = yield* fileSystem.realPath(root);
  const directory = (...parts: ReadonlyArray<string>) => path.join(canonicalRoot, ...parts);
  const docsSource = (name: string) =>
    Effect.gen(function* () {
      const source = directory(name);
      yield* write(
        path.join(source, "tack.yaml"),
        `version: 1\nname: ${name}\nskills:\n  - path: skills\ndocs:\n  - name: ${name}\n    path: notes\n`,
      );
      yield* write(path.join(source, "notes", "index.md"), "# Notes\n");
      return source;
    });
  const writeReview = (source: string) =>
    write(
      path.join(source, "skills", "review", "SKILL.md"),
      "---\nname: review\ndescription: Review\n---\n",
    );
  const handbook = yield* docsSource("handbook");
  const guide = yield* docsSource("guide");
  const broken = yield* docsSource("broken");
  yield* write(directory("anchor", "keep"), "");
  yield* write(directory("project", "keep"), "");
  const git = fakeGit(directory("anchor"), [{ path: directory("project") }]);
  const state = directory("state");
  const invoke = (...arguments_: ReadonlyArray<string>) =>
    runHost({
      args: [...arguments_, "--json"],
      git,
      env: { HOME: root, TACK_STATE_DIR: state },
    }).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout)));
  const out: Record<string, PublicEnvelope> = {};
  const record = (name: string, ...arguments_: ReadonlyArray<string>) =>
    invoke(...arguments_).pipe(
      Effect.tap((envelope) =>
        Effect.sync(() => {
          out[name] = envelope;
        }),
      ),
    );

  yield* invoke("state", "init");
  yield* record("sourceInspectEmpty", "source");
  yield* record("choiceListEmpty", "pick");
  yield* record("adapterListEmpty", "adapter");
  yield* record("extensionListEmpty", "extension");
  yield* record("extensionEnable", "extension", "enable", "docs");
  yield* record("extensionEnableAgain", "extension", "enable", "docs");
  yield* invoke("extension", "enable", "scripts");
  yield* record("extensionList", "extension");
  yield* record("extensionDisable", "extension", "disable", "docs");
  yield* invoke("extension", "enable", "docs");
  yield* record("projectInspectEmpty", "project");
  yield* record("projectHooksEmpty", "project", "hooks");
  yield* record("docsListNoProject", "docs", "--project", "nope");
  yield* writeReview(handbook);
  yield* invoke("source", "add", handbook, "--apply");
  yield* invoke("source", "add", guide, "--apply");
  yield* invoke("source", "add", broken, "--apply");
  // A later edit gives each the skill review, a name `source add` refuses to share.
  yield* Effect.forEach([guide, broken], writeReview);
  yield* invoke("project", "add", "workspace", "--repository-cwd", directory("project"), "--apply");
  yield* record("projectInspect", "project");
  yield* record("projectHooksOff", "project", "hooks");
  yield* invoke("pick", "include", "handbook:skill:review", "--project", "workspace");
  yield* invoke("pick", "exclude", "guide:skill:review", "--user");
  yield* record("choiceListAll", "pick");
  yield* record("choiceListProject", "pick", "--project", "workspace");
  yield* invoke("adapter", "enable", "cursor", "codex", "--apply");
  yield* record("adapterList", "adapter");
  yield* invoke("project", "hooks", "enable", "codex", "--project", "workspace");
  yield* record("projectHooksOn", "project", "hooks", "--project", "workspace");
  yield* record("projectHooksNoProject", "project", "hooks", "--project", "nope");
  yield* record("docsListNone", "docs", "--project", "workspace");
  yield* record("docsTargetNone", "docs", "target", "--project", "workspace");
  yield* invoke("docs", "attach", "handbook", "--project", "workspace");
  yield* record("docsListOne", "docs", "--project", "workspace");
  yield* record("docsTargetUnmounted", "docs", "target", "--project", "workspace");
  yield* invoke("docs", "attach", "guide", "--project", "workspace");
  yield* record("docsListNoDefault", "docs", "--project", "workspace");
  yield* record("docsTargetNoDefault", "docs", "target", "--project", "workspace");
  yield* invoke("docs", "configure", "--project", "workspace", "--default", "handbook");
  yield* invoke("sync", "--no-adapters", "--project", "workspace", "--apply");
  yield* record("docsList", "docs", "--project", "workspace");
  yield* record("docsTarget", "docs", "target", "--project", "workspace");
  // Reader settings the reader refuses: the resource resolves, but it does not load.
  const handbookDeclaration = yield* fileSystem.readFileString(path.join(handbook, "tack.yaml"));
  yield* write(
    path.join(handbook, "tack.yaml"),
    `${handbookDeclaration}    reader:\n      navigation:\n        archive: []\n`,
  );
  yield* record("docsListUnloadable", "docs", "--project", "workspace");
  yield* write(path.join(handbook, "tack.yaml"), handbookDeclaration);
  yield* fileSystem.remove(directory("guide", "notes"), { recursive: true });
  yield* record("docsListPartial", "docs", "--project", "workspace");
  yield* fileSystem.remove(path.join(broken, "tack.yaml"));
  yield* record("sourceInspect", "source");
  yield* fileSystem.remove(directory("project"), { recursive: true });
  yield* record("projectInspectPartial", "project");
  return { envelopes: out, root: canonicalRoot } satisfies Captured;
});

let captured: Captured;
beforeAll(async () => {
  captured = await Effect.runPromise(capture.pipe(Effect.scoped, Effect.provide(LiveTestLayer)));
});

const envelopeOf = (name: string): PublicEnvelope => {
  const envelope = captured.envelopes[name];
  if (envelope === undefined) throw new Error(`No captured envelope ${name}`);
  return envelope;
};

const render = (envelope: PublicEnvelope, width = 80) => renderView(envelope, { width, views });

/** The output with each line break and the indentation after it removed, so wrapped paths rejoin. */
const joined = (output: string) => output.replace(/\n */g, "");

/** The widest terminal the views lay out for: the temporary paths of these tests fit on one line. */
const wide = 160;

/** The sources a `resource-name-taken` error names: the one that takes the name and its holder. */
const TakenNameDetailsSchema = Schema.Struct({
  subject: Schema.Struct({ sourceRegistrationId: Schema.String }),
  holder: Schema.Struct({
    resource: Schema.StructWithRest(Schema.Struct({ sourceRegistrationId: Schema.String }), [
      Schema.Record(Schema.String, Schema.Unknown),
    ]),
  }),
});

/** The folder of each source `tack source` lists. */
const SourceFoldersSchema = Schema.Struct({
  sources: Schema.Array(
    Schema.Struct({
      registration: Schema.Struct({ id: Schema.String, canonicalPath: Schema.String }),
    }),
  ),
});

const capturedNames = [
  "sourceInspectEmpty",
  "choiceListEmpty",
  "adapterListEmpty",
  "extensionListEmpty",
  "extensionEnable",
  "extensionEnableAgain",
  "extensionList",
  "extensionDisable",
  "projectInspectEmpty",
  "docsListNoProject",
  "projectInspect",
  "projectHooksEmpty",
  "projectHooksOff",
  "projectHooksOn",
  "projectHooksNoProject",
  "choiceListAll",
  "choiceListProject",
  "adapterList",
  "docsListNone",
  "docsTargetNone",
  "docsListOne",
  "docsTargetUnmounted",
  "docsListNoDefault",
  "docsTargetNoDefault",
  "docsList",
  "docsTarget",
  "docsListUnloadable",
  "docsListPartial",
  "sourceInspect",
  "projectInspectPartial",
] as const;

describe("captured envelopes", () => {
  it("come from the real host with the statuses the views must show", () => {
    expect(envelopeOf("sourceInspect").status).toBe("partial");
    expect(envelopeOf("projectInspectPartial").status).toBe("partial");
    expect(envelopeOf("docsListPartial").status).toBe("partial");
    expect(envelopeOf("docsTargetUnmounted").status).toBe("failure");
  });

  it("render through a dedicated view that keeps the view contract", () => {
    for (const name of capturedNames) {
      const envelope = envelopeOf(name);
      expect(render(envelope).startsWith(`tack ${envelope.command}`), name).toBe(true);
      expectViewContract(envelope, { views });
    }
  });

  it.effect("only suggest commands the real grammar parses as the operation they name", () =>
    Effect.gen(function* () {
      let total = 0;
      for (const name of capturedNames) {
        const output = render(envelopeOf(name));
        const operations = yield* parseHintsIn(output);
        total += operations.length;
        expect(operations.length, name).toBe(hintsIn(output).length);
      }
      expect(total).toBeGreaterThan(10);
    }),
  );
});

describe("source", () => {
  it("shows an empty registry without hints", () => {
    const output = render(envelopeOf("sourceInspectEmpty"));
    expect(linesOf(output)[0]).toBe("tack source · 0 sources · ✓ success");
    expect(output).toContain("No sources are registered.");
    expect(hintsIn(output)).toEqual([]);
  });

  it("shows health per source and the diagnostic for each unhealthy one", () => {
    const envelope = envelopeOf("sourceInspect");
    const output = render(envelope, wide);
    const lines = linesOf(output);
    expect(lines[0]).toBe("tack source · 3 sources · ! partial");
    // The skill review that a later edit gave guide too is an error the summary counts, and
    // neither of the sources that hold it, handbook and guide, is counted or marked healthy.
    expect(output).toContain("0 healthy · 1 unhealthy · 1 taken name");
    // Each row leads with its mark and label, then its folder on the same line.
    expect(lines.filter((line) => line.startsWith("  ✓")).length).toBe(0);
    for (const folder of ["handbook", "guide", "broken"])
      expect(
        lines.find((line) => line.endsWith(`${captured.root}/${folder}`))?.startsWith("  ✗"),
        folder,
      ).toBe(true);
    expect(output).toContain("declaration-missing");
    expect(output).toMatch(/id +[0-9a-f-]{36}/);
    expect(output).toContain("Problems");
    expect(output).toContain("resource-name-taken");
    expect(output).toContain("source-unhealthy");
    expect(hintsIn(output)).toEqual(["tack catalog"]);
  });

  it("marks only the source that takes a name when a built-in or bundle-provided resource holds it", () => {
    const envelope = envelopeOf("sourceInspect");
    const clash = Schema.decodeUnknownSync(TakenNameDetailsSchema)(
      envelope.diagnostics.find(({ code }) => code === "resource-name-taken")?.details,
    );
    const { sources } = Schema.decodeUnknownSync(SourceFoldersSchema)(envelope.result);
    const folderOf = (id: string) =>
      sources.find(({ registration }) => registration.id === id)?.registration.canonicalPath;
    const fromBuiltin = {
      ...envelope,
      diagnostics: envelope.diagnostics.map((diagnostic) => {
        if (diagnostic.code !== "resource-name-taken") return diagnostic;
        const details = Schema.decodeUnknownSync(TakenNameDetailsSchema)(diagnostic.details);
        return {
          ...diagnostic,
          details: {
            ...details,
            holder: {
              ...details.holder,
              resource: { ...details.holder.resource, origin: "builtin" },
            },
          },
        };
      }),
    };
    const lines = linesOf(render(fromBuiltin, wide));
    const rowOf = (id: string) => {
      const folder = folderOf(id);
      return folder === undefined ? undefined : lines.find((line) => line.endsWith(folder));
    };
    // With the holder taken as built in, only the source that takes the name is marked, as a
    // built-in source is never the one to rename.
    expect(rowOf(clash.subject.sourceRegistrationId)?.startsWith("  ✗")).toBe(true);
    expect(rowOf(clash.holder.resource.sourceRegistrationId)?.startsWith("  ✓")).toBe(true);
  });

  it("marks a source whose every declaration loads nothing as broken and points to its check", () => {
    const healthy = { canonicalPath: "/srv/tools", id: "00000000-0000-4000-8000-000000000001" };
    const broken = { canonicalPath: "/srv/notes", id: "00000000-0000-4000-8000-000000000002" };
    const declaration = { kind: "skill", path: "skills" } as const;
    const problem = { code: "declaration-path-missing", message: "The folder is missing." };
    const envelope = createPublicEnvelope(
      "source",
      sourcesOutcome(outcomeBuildersOf(sourceList.payloads), [
        {
          declarations: [{ ...declaration, resources: 2, problems: [problem] }],
          registration: healthy,
          status: "healthy",
        },
        {
          declarations: [{ ...declaration, resources: 0, problems: [problem] }],
          registration: broken,
          status: "healthy",
        },
      ]),
    );
    const output = render(envelope, wide);
    const lines = linesOf(output);
    expect(lines[0]).toBe("tack source · 2 sources · ! partial");
    expect(output).toContain("1 healthy · 1 broken");
    expect(lines.find((line) => line.startsWith("  ✓"))).toContain(healthy.canonicalPath);
    expect(lines.find((line) => line.startsWith("  ✗"))).toContain(broken.canonicalPath);
    expect(output).toMatch(/status +broken/);
    expect(envelope.diagnostics).toMatchObject([
      { code: "source-loads-nothing", details: { sourceRegistrationId: broken.id } },
    ]);
    expect(hintsIn(output)).toEqual([`tack source check ${broken.canonicalPath}`, "tack catalog"]);
    expectViewContract(envelope);
  });

  it("leads with a usable label, names any other origin below, and aligns labels only when they fit", () => {
    const at = (canonicalPath: string, index: number) => ({
      canonicalPath,
      id: `00000000-0000-4000-8000-00000000000${index}`,
    });
    const envelope = createPublicEnvelope(
      "source",
      sourcesOutcome(outcomeBuildersOf(sourceList.payloads), [
        { declarations: [], registration: at("/srv/tools", 1), status: "healthy", label: "tools" },
        {
          declarations: [],
          registration: at("/srv/team-tools", 2),
          status: "healthy",
          label: "shared-team-tools",
          labelOrigin: "derived",
        },
        {
          declarations: [],
          registration: at("/srv/copy/tools", 3),
          status: "healthy",
          label: "tools",
          labelOrigin: "clashing",
        },
      ]),
    );
    const output = render(envelope, wide);
    const lines = linesOf(output);
    // A label the source does not declare is named below its row, with where it came from. A
    // source in a label clash is no success: it is marked as the error it is.
    expect(lines).toContain("  ✓ tools              /srv/tools");
    expect(lines).toContain("  ✓ shared-team-tools  /srv/team-tools");
    expect(lines).toContain("  ✗                    /srv/copy/tools");
    expect(output).toMatch(/status +label clash/);
    expect(output).toMatch(/label +tools \(none\)/);
    expect(output).toMatch(/label +shared-team-tools \(derived\)/);
    expect(output).toMatch(/label +tools \(clashing\)/);
    // Too narrow for a column of labels, each path follows its label directly.
    expect(linesOf(render(envelope, 40))).toContain("  ✓ shared-team-tools  /srv/team-tools");
    expect(linesOf(render(envelope, 40))).toContain("  ✓ tools  /srv/tools");
    expectViewContract(envelope);
  });

  it("abbreviates paths under the home directory", () => {
    const output = renderView(envelopeOf("sourceInspect"), {
      width: 120,
      homeDirectory: captured.root,
    });
    expect(output).toContain("~/broken");
  });

  it("keeps wide characters and long paths readable", () => {
    const registration = {
      canonicalPath: "/srv/スキル/日本語のソースディレクトリ/とても長いパス名",
      id: "00000000-0000-4000-8000-000000000001",
    };
    const envelope = createPublicEnvelope(
      "source",
      sourcesOutcome(outcomeBuildersOf(sourceList.payloads), [
        { declarations: [], registration, status: "healthy" },
        {
          issue: {
            code: "declaration-malformed",
            message: "宣言ファイルを読み取れません。構文を確認してください。再度お試しください。",
          },
          registration: { ...registration, id: "00000000-0000-4000-8000-000000000002" },
          status: "unhealthy",
        },
      ]),
    );
    expectViewContract(envelope);
    for (const width of [40, 80, 120])
      expect(joined(render(envelope, width))).toContain(registration.canonicalPath);
  });

  it("renders a failure as header and diagnostics", () => {
    const failure = createPublicEnvelope("source", {
      classification: "persistence",
      diagnostics: [
        {
          code: "state-unreadable",
          message: "Tack could not safely access persisted data.",
          severity: "error",
        },
      ],
    });
    const output = render(failure);
    expect(linesOf(output)[0]).toBe("tack source · ✗ persistence");
    expect(output).toContain("state-unreadable");
    expect(hintsIn(output)).toEqual([]);
  });
});

describe("project hooks", () => {
  it("shows each project's setting with the file in each root, and an adapter that is off", () => {
    const off = render(envelopeOf("projectHooksOff"), wide);
    expect(linesOf(off)[0]).toBe("tack project hooks · 0 of 1 on · ✓ success");
    expect(flat(off)).toContain(
      `workspace codex off codex is not enabled file ${captured.root}/project/.codex/hooks.json`,
    );
    const on = render(envelopeOf("projectHooksOn"), wide);
    expect(linesOf(on)[0]).toBe("tack project hooks · 1 of 1 on · ✓ success");
    expect(flat(on)).toContain(
      `workspace codex ! on file ${captured.root}/project/.codex/hooks.json`,
    );
  });

  it("says when no project is registered, and refuses an unknown one with the list", () => {
    expect(render(envelopeOf("projectHooksEmpty"))).toContain("No projects are registered.");
    const unknown = envelopeOf("projectHooksNoProject");
    expect(unknown.diagnostics).toMatchObject([{ code: "project-not-found" }]);
    expect(hintsIn(render(unknown))).toEqual(["tack project"]);
  });
});

describe("project", () => {
  it("shows the anchor and each root of a healthy project", () => {
    const output = render(envelopeOf("projectInspect"));
    const lines = linesOf(output);
    expect(lines[0]).toBe("tack project · 1 project · ✓ success");
    expect(output).toContain("all healthy");
    expect(lines.find((line) => line.includes("workspace"))).toContain("✓ active");
    expect(lines.some((line) => line.includes("anchor") && line.includes("✓ healthy"))).toBe(true);
    expect(lines.some((line) => line.includes("root") && line.includes("✓ active"))).toBe(true);
    expect(hintsIn(output)).toEqual(["tack status"]);
  });

  it("shows a missing root with its issue and the diagnostic, and offers a refresh preview", () => {
    const output = render(envelopeOf("projectInspectPartial"), wide);
    const lines = linesOf(output);
    expect(lines[0]).toBe("tack project · 1 project · ! partial");
    expect(output).toContain("0 healthy · 1 needs attention");
    expect(
      lines.some((line) => line.includes("! missing") && line.includes(`${captured.root}/project`)),
    ).toBe(true);
    expect(output).toContain(
      "        The registered project path is missing.\n        root-missing\n",
    );
    expect(output).toContain("Warnings");
    expect(hintsIn(output)).toEqual(["tack project refresh --project workspace"]);
  });

  it("shows removing projects, handoff roots and removal intent", () => {
    const envelope = createPublicEnvelope(
      "project",
      projectsOutcome(outcomeBuildersOf(projectList.payloads), [
        {
          anchor: { path: "/repo/.git", status: "healthy" },
          project: {
            gitCommonDirectory: "/repo/.git",
            name: "demo",
            removalIntent: "project",
            removingRoots: ["/repo/old-worktree"],
            roots: [],
          },
          roots: [],
        },
        {
          anchor: {
            issue: { code: "anchor-missing", message: "The registered project path is missing." },
            path: "/other/.git",
            status: "unhealthy",
          },
          project: { gitCommonDirectory: "/other/.git", name: "other", roots: ["/other"] },
          roots: [
            {
              issue: { code: "root-access-failed", message: "Permission denied." },
              root: "/other",
              status: "unhealthy",
            },
          ],
        },
      ]),
    );
    const output = render(envelope);
    expect(output).toContain("! removing");
    expect(output).toContain("removal requested");
    expect(output).toContain("/repo/old-worktree");
    expect(output).toContain(
      "        The registered project path is missing.\n        anchor-missing\n",
    );
    expect(output).toContain("        Permission denied.\n        root-access-failed\n");
    expect(output).toContain("0 healthy · 2 need attention");
    expect(hintsIn(output)).toEqual(["tack project refresh --project demo"]);
  });

  it("shows no projects without hints", () => {
    const output = render(envelopeOf("projectInspectEmpty"));
    expect(output).toContain("No projects are registered.");
    expect(hintsIn(output)).toEqual([]);
  });
});

describe("pick", () => {
  it("groups choices by namespace with their decision and address", () => {
    const output = render(envelopeOf("choiceListAll"));
    const lines = linesOf(output);
    expect(lines[0]).toBe("tack pick · 2 choices · ✓ success");
    expect(output).toContain("Project workspace 1 choice");
    expect(output).toContain("User 1 choice");
    expect(lines.some((line) => /\+ include\s+[0-9a-f-]{36}:skill:review/.test(line))).toBe(true);
    expect(lines.some((line) => /− exclude\s+[0-9a-f-]{36}:skill:review/.test(line))).toBe(true);
    expect(hintsIn(output)).toEqual(["tack sync --project workspace"]);
  });

  it("suggests the user plan when only user choices exist", () => {
    const envelope = createPublicEnvelope(
      "pick",
      resultOutcome({
        kind: "choices",
        choices: [
          {
            address: {
              kind: "agent",
              name: "style",
              sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
            },
            decision: "include",
            namespace: { _tag: "user" },
          },
        ],
      }),
    );
    const output = render(envelope);
    expect(output).toContain("00000000-0000-4000-8000-000000000001:agent:style");
    expect(hintsIn(output)).toEqual(["tack sync --user"]);
  });

  it("shows an empty list and points at the catalog", () => {
    const output = render(envelopeOf("choiceListEmpty"));
    expect(output).toContain("No choices are stored.");
    expect(hintsIn(output)).toEqual(["tack catalog"]);
  });

  it("renders a failed project lookup as header and diagnostics", () => {
    const output = render(
      createPublicEnvelope("pick", {
        classification: "invalid-configuration",
        diagnostics: [
          {
            code: "project-not-found",
            message:
              'Project "nope" is not registered. Run `tack project` to list registered projects and roots.',
            severity: "error",
          },
        ],
        next: [["tack", "project"]],
      }),
    );
    expect(linesOf(output)[0]).toBe("tack pick · ✗ invalid-configuration");
    expect(hintsIn(output)).toEqual(["tack project"]);
  });
});

describe("adapter", () => {
  it("shows enabled and not enabled adapters", () => {
    const output = render(envelopeOf("adapterList"));
    expect(linesOf(output)[0]).toBe("tack adapter · 2 of 8 enabled · ✓ success");
    expect(output).toMatch(/Enabled\s+codex, cursor/);
    expect(output).toMatch(/Not enabled\s+claude, cline, copilot, gemini, opencode, pi\n/);
    expect(hintsIn(output)).toEqual(["tack status"]);
  });

  it("states that nothing is delivered when no adapter is enabled", () => {
    const output = render(envelopeOf("adapterListEmpty"));
    expect(output).toContain("No adapters are enabled, so no skills are delivered.");
    expect(output).toMatch(
      /Not enabled\s+claude, cline, codex, copilot, cursor, gemini, opencode, pi\n/,
    );
    expect(hintsIn(output)).toEqual(["tack adapter enable claude"]);
  });
});

describe("extension", () => {
  it("lists both extensions off, with the package docs needs, and offers to enable the first", () => {
    const output = render(envelopeOf("extensionListEmpty"), wide);
    expect(linesOf(output)[0]).toBe("tack extension · 0 of 2 enabled · ✓ success");
    expect(output).toMatch(
      /off\s+docs\s+attach, mount, search and serve documentation · @tackup\/docs included/,
    );
    expect(output).toMatch(/off\s+scripts\s+run the scripts sources declare\n/);
    expect(output).toMatch(/needed by\s+no registered source/);
    expect(output).toMatch(/commands\s+docs, docs attach/);
    expect(output).toMatch(/skills\s+author-tack-scripts/);
    expect(hintsIn(output)).toEqual(["tack extension enable docs"]);
  });

  it.each([
    [{ name: "@tackup/docs", state: "missing" }, "@tackup/docs not installed"],
    [{ name: "@tackup/docs", state: "installed", version: "0.4.0" }, "@tackup/docs 0.4.0"],
  ])("names what a package run finds of the docs package: %o", (payloadPackage, text) => {
    const envelope = envelopeOf("extensionListEmpty");
    const result = Schema.decodeUnknownSync(ExtensionListPayloadSchema)(envelope.result);
    const [docs, ...rest] = result.extensions;
    const output = render(
      { ...envelope, result: { ...result, extensions: [{ ...docs, payloadPackage }, ...rest] } },
      wide,
    );
    expect(output).toContain(`documentation · ${text}\n`);
  });

  it("leaves a refused enable to the failure view", () => {
    const envelope = envelopeOf("extensionEnable");
    const output = render({ ...envelope, status: "failure", applied: null });
    expect(output).not.toContain("is now on");
  });

  it("points at status once every extension is on", () => {
    const output = render(envelopeOf("extensionList"));
    expect(linesOf(output)[0]).toBe("tack extension · 2 of 2 enabled · ✓ success");
    expect(output).toMatch(/on\s+scripts/);
    expect(hintsIn(output)).toEqual(["tack status"]);
  });

  it.each([
    ["extensionEnable", "The docs extension is now on for this machine.", ["tack extension"]],
    [
      "extensionEnableAgain",
      "The docs extension was already on; nothing changed.",
      ["tack extension"],
    ],
    ["extensionDisable", "The docs extension is now off for this machine.", ["tack extension"]],
  ])("says what %s changed", (name, sentence, hints) => {
    const output = render(envelopeOf(name));
    expect(output).toContain(sentence);
    expect(hintsIn(output)).toEqual(hints);
  });

  it("says that disabling keeps the extension's other links and data", () => {
    expect(joined(render(envelopeOf("extensionDisable")))).toContain(
      "Its data stays; tack extension enable docs uses it again.",
    );
    expect(render(envelopeOf("extensionEnable"))).not.toContain("Its data stays");
  });

  it("names a switch's kept mounts, its failed removals and the syncs its projects need", () => {
    const change = {
      kind: "extension-change",
      extensions: ["docs"],
      changed: ["docs"],
      enabledExtensions: [],
    } as const;
    const shown = (fields: object) =>
      render(createPublicEnvelope("extension disable", appliedOutcome({ ...change, ...fields })));
    const kept = shown({ kept: ["/app/.tack/docs/a/handbook"] });
    expect(kept).toContain("Kept\n  /app/.tack/docs/a/handbook");
    expect(joined(kept)).toContain("Its mounts and data stay");
    expect(hintsIn(shown({ projects: ["app"] }))).toContain("tack sync --project app");
    expect(hintsIn(shown({ projects: ["app", "web"] }))).toContain("tack sync --all");
    const failed = shown({
      changed: [],
      enabledExtensions: ["docs"],
      failures: [{ path: "/home/ada/.claude/skills/use-tack-docs", message: "denied" }],
    });
    expect(joined(failed)).toContain(
      "The docs extension is still on: 1 link of the built-in skills",
    );
    expect(hintsIn(failed)).toContain("tack extension disable docs");
    const enabling = (fields: object) =>
      render(
        createPublicEnvelope(
          "extension enable",
          appliedOutcome({ ...change, changed: [], enabledExtensions: ["docs"], ...fields }),
        ),
      );
    expect(joined(enabling({ linked: ["/home/ada/.claude/skills/use-tack-docs"] }))).toContain(
      "The docs extension was already on. Its built-in skills are linked",
    );
    const missing = enabling({
      failures: [{ path: "/home/ada/.claude/skills/use-tack-docs", message: "denied" }],
    });
    expect(joined(missing)).toContain("Not linked: 1 link of the built-in skills.");
    expect(hintsIn(missing)).toContain("tack extension enable docs");
    const both = shown({ extensions: ["docs", "scripts"], changed: ["docs", "scripts"] });
    expect(joined(both)).toContain("The docs and scripts extensions are now off");
    expect(joined(both)).toContain(
      "Their data stays; tack extension enable docs scripts uses it again.",
    );
    expect(
      joined(enabling({ extensions: ["docs", "scripts"], enabledExtensions: ["docs", "scripts"] })),
    ).toContain("The docs and scripts extensions were already on; nothing changed.");
  });
});

describe("docs", () => {
  it("reports no attachments", () => {
    const output = render(envelopeOf("docsListNone"));
    expect(linesOf(output)[0]).toBe("tack docs · project workspace · ! partial");
    expect(output).toContain("No docs resources are attached.");
    expect(output).toMatch(/default writing\s+none set/);
    expect(hintsIn(output)).toHaveLength(1);
    expect(hintsIn(output)[0]).toMatch(/^tack docs attach \w+ --project workspace$/);
  });

  it("points a single attachment at the writing target", () => {
    const output = render(envelopeOf("docsListOne"));
    expect(output).toContain("✓ available");
    expect(output).not.toContain("Fix ");
    expect(output).toContain("handbook");
    expect(hintsIn(output)).toEqual([
      "tack sync --project workspace",
      "tack docs target --project workspace",
    ]);
  });

  it("points several attachments without a default at choosing one", () => {
    const output = render(envelopeOf("docsListNoDefault"));
    const hint = hintsIn(output)[1];
    expect(hintsIn(output)).toHaveLength(2);
    expect(hintsIn(output)[0]).toBe("tack sync --project workspace");
    expect(hint).toMatch(
      /^tack docs configure --project workspace --default [0-9a-f-]{36}:[a-z]+$/,
    );
  });

  it("shows the default writing resource, the destination and each resource's locations", () => {
    const output = render(envelopeOf("docsList"), wide);
    expect(output).toContain("2 resources");
    expect(output).toMatch(/destination\s+default/);
    expect(output).toMatch(/default writing\s+[0-9a-f-]{36}:handbook/);
    expect(output).toContain("default writing");
    expect(flat(output)).toContain(`docs ${captured.root}/handbook/notes`);
    expect(flat(output)).toContain(`source path ${captured.root}/guide`);
    expect(hintsIn(output)).toEqual(["tack docs target --project workspace"]);
  });

  it("shows unavailable resources with their issues and the partial diagnostic", () => {
    const output = render(envelopeOf("docsListPartial"));
    const lines = linesOf(output);
    expect(lines[0]).toBe("tack docs · project workspace · ! partial");
    expect(output).toContain("2 resources · 1 unavailable");
    expect(lines.some((line) => line.includes("! unavailable") && line.includes("guide"))).toBe(
      true,
    );
    expect(output).toContain("docs-partial");
    expect(joined(output)).toContain("1 attached docs resource does not load: guide.");
    expect(hintsIn(output)).toEqual([
      "tack sync --project workspace",
      "tack docs target --project workspace",
    ]);
  });

  it("lists a resource that resolves but does not load once, with its cause and its files", () => {
    const output = renderView(envelopeOf("docsListUnloadable"), {
      width: wide,
      views,
      homeDirectory: captured.root,
    });
    const heads = linesOf(output).filter((line) => /^ {2}[✓!] (available|unavailable)/.test(line));
    expect(heads).toHaveLength(2);
    expect(heads.filter((line) => line.includes("handbook"))).toEqual([
      expect.stringMatching(/^ {2}! unavailable\s+\S*handbook\s+docs from source \S+$/),
    ]);
    expect(output).toContain("Attached docs 2 resources · 1 unavailable");
    expect(flat(output)).toContain("docs ~/handbook/notes");
    expect(flat(output)).toContain("reader settings ~/handbook/tack.yaml");
    expect(output).toMatch(
      /Does not load: ~\/handbook\/tack\.yaml: reader\.navigation\.archive: .+\n {4}resource-load\n/,
    );
    expect(output).not.toContain(captured.root);
    expect(joined(output)).toContain("1 attached docs resource does not load: handbook.");
    expect(flat(output)).toContain(
      "Fix reader.navigation.archive in ~/handbook/tack.yaml, then run tack docs --project workspace again.",
    );
    expect(output).not.toContain("\nNext\n");
    expect(envelopeOf("docsListUnloadable").next).toEqual([]);
  });

  it("names the source to fix when a resource fails to load for another reason", () => {
    const resource = {
      name: "handbook",
      sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
    };
    const payload = {
      complete: false,
      documents: 0,
      issues: [
        {
          code: "resource-load",
          message: "Reader path notes/nav.tsx does not exist or cannot be read.",
          resource,
          sourcePath: "/work/team",
        },
      ],
      mounts: [],
      project: { name: "demo", root: "/work/demo" },
      resources: [{ ...resource, sourcePath: "/work/team", directoryPath: "/work/team/notes" }],
      settings: {},
    };
    const envelope = createPublicEnvelope(
      "docs",
      docsListOutcome(outcomeBuildersOf(docsList.payloads), payload),
    );
    const output = render(envelope, wide);
    expect(flat(output)).toContain(
      "Fix the cause above in source 00000000-0000-4000-8000-000000000001, then run tack docs --project demo again.",
    );
    expect(hintsIn(output)).toEqual([]);
    expectViewContract(envelope, { views });
  });

  // Node's errors quote a path, and a cause may put one in parentheses: each prints shortened, as
  // the diagnostics block prints the same message.
  it("shortens a path a cause quotes, then names the code of each failure under it", () => {
    const resource = { name: "team", sourceRegistrationId: "00000000-0000-4000-8000-000000000001" };
    const sourcePath = "/home/me/team";
    const payload = {
      complete: false,
      documents: 1,
      issues: [
        {
          code: "resource-load",
          message: "ENOENT: no such file or directory, open '/home/me/team/tack.docs.yaml'",
          resource,
          sourcePath,
        },
        {
          code: "document-load",
          message: "Cannot read the docs folder (/home/me/team/notes/drafts).",
          path: "/home/me/team/notes/drafts/a.md",
          resource,
          sourcePath,
        },
      ],
      mounts: [],
      project: { name: "demo", root: "/home/me/demo" },
      resources: [{ ...resource, sourcePath, directoryPath: `${sourcePath}/notes` }],
      settings: {},
    };
    const envelope = createPublicEnvelope(
      "docs",
      docsListOutcome(outcomeBuildersOf(docsList.payloads), payload),
    );
    const output = renderView(envelope, { width: wide, views, homeDirectory: "/home/me" });
    expect(output).toContain(
      "    Does not load: ENOENT: no such file or directory, open '~/team/tack.docs.yaml'\n    resource-load\n",
    );
    expect(output).toContain(
      "    Cannot read the docs folder (~/team/notes/drafts).\n    document-load\n",
    );
    expect(output).not.toContain("/home/me/");
  });

  it("shows a custom destination and reader config", () => {
    const resource = {
      name: "handbook",

      sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
    };
    const payload = {
      complete: true,
      documents: 0,
      issues: [],
      mounts: [],
      project: { name: "demo", root: "/work/demo" },
      resources: [
        {
          ...resource,
          directoryPath: "/src/notes",
          readerConfig: { kind: "source" as const, path: "/src/tack.yaml" },
          sourcePath: "/src",
        },
      ],
      settings: { defaultWritingResource: resource, destination: "docs/mounts" },
    };
    const envelope = createPublicEnvelope(
      "docs",
      docsListOutcome(outcomeBuildersOf(docsList.payloads), payload),
    );
    const output = render(envelope);
    expect(output).toMatch(/destination\s+docs\/mounts/);
    expect(flat(output)).toContain("reader settings /src/tack.yaml");
  });

  it("fits wide characters", () => {
    const resource = {
      name: "handbook",

      sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
    };
    const payload = {
      complete: false,
      documents: 0,
      issues: [
        {
          code: "docs-resource-unavailable",
          message: "登録されたソースはもう利用できません。ソースの場所を確認してください。",
          resource,
          sourcePath: "",
        },
      ],
      mounts: [],
      project: { name: "demo", root: "/work/デモ" },
      resources: [],
      settings: {},
    };
    const envelope = createPublicEnvelope(
      "docs",
      docsListOutcome(outcomeBuildersOf(docsList.payloads), payload),
    );
    expectViewContract(envelope, { views });
    for (const width of [40, 80, 120])
      expect(render(envelope, width)).toContain("登録されたソース");
  });

  it("fails as header, diagnostics and the command the message names", () => {
    const output = render(envelopeOf("docsListNoProject"));
    expect(linesOf(output)[0]).toBe("tack docs · ✗ invalid-configuration");
    expect(output).toContain("project-not-found");
    expect(hintsIn(output)).toEqual(["tack project"]);
  });
});

describe("docs target", () => {
  it("shows the verified writing mount", () => {
    const output = render(envelopeOf("docsTarget"), wide);
    const lines = linesOf(output);
    expect(lines[0]).toBe("tack docs target · project workspace · ✓ success");
    expect(output).toContain("Verified writing target");
    // The mount from the project root, which every teammate shares, beside the source folder.
    expect(flat(output)).toContain("mount .tack/docs/handbook/handbook ");
    expect(flat(output)).toContain("resource ");
    expect(flat(output)).toMatch(/docs directory \S*handbook\/notes/);
    expect(flat(output)).toMatch(/project root \S*\/project/);
    expect(hintsIn(output)).toEqual([]);
  });

  it("names the reconcile command a mount failure already names", () => {
    const envelope = envelopeOf("docsTargetUnmounted");
    const output = render(envelope);
    expect(linesOf(output)[0]).toBe("tack docs target · ✗ domain");
    expect(output).toContain("docs-mount-unavailable");
    expect(hintsIn(output)).toEqual(["tack sync --no-adapters --project workspace --apply"]);
  });

  it("names every configure command an unset default offers", () => {
    const output = render(envelopeOf("docsTargetNoDefault"));
    expect(output).toContain("docs-default-unset");
    const hints = hintsIn(output);
    expect(hints).toHaveLength(2);
    for (const hint of hints)
      expect(hint).toMatch(/^tack docs configure --project workspace --default [a-z]+$/);
  });

  it("skips the attach template and keeps the reconcile command when nothing is attached", () => {
    const output = render(envelopeOf("docsTargetNone"));
    expect(output).toContain("docs-default-unset");
    expect(hintsIn(output)).toEqual(["tack sync --no-adapters --project workspace --apply"]);
  });
});

describe("undecodable payloads", () => {
  it("returns undefined so the generic view is used", () => {
    for (const tag of ["source-list", "project-list", "pick-list"] as const) {
      const command = commandNameOf(tag);
      for (const payload of [{ unexpected: true }, [], null]) {
        const envelope = createPublicEnvelope(command, resultOutcome(payload));
        expect(renderDedicated(envelope, styleOf(), views), command).toBeUndefined();
        expect(render(envelope)).toContain(`tack ${command}`);
      }
    }
  });
});
