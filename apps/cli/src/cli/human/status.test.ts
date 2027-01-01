import { Schema } from "effect";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { StatusPayloadSchema, type StatusPayload } from "../../domain/status/status-schema.ts";
import {
  envelopeOf,
  expectViewContract,
  flat,
  hintRecorder,
  humanFixture,
} from "./human.test-support.ts";
import { renderDedicated } from "./render.ts";
import { views as humanViews } from "#test/support/views.ts";

const trouble = humanFixture("status-trouble");
const payload = Schema.decodeUnknownSync(StatusPayloadSchema)(trouble.result);
const root = "/fx/リポジトリ";
const sourceId = "0d5b3402-2162-4620-ae41-ddc81538eb23";
const [namespace] = payload.namespaces;
if (namespace === undefined) throw new Error("The status-trouble fixture has no namespace.");

/** The fixture's status envelope with `changes` applied. */
const envelopeFor = (changes: Partial<StatusPayload>) =>
  envelopeOf({
    command: "status",
    classification: trouble.classification,
    diagnostics: trouble.diagnostics,
    result: { ...payload, ...changes },
  });

/** Renders the fixture's status with `changes` applied, recording the Next hints. */
const render = (changes: Partial<StatusPayload>, details = false) => {
  const { hints, style } = hintRecorder();
  const text = renderDedicated(envelopeFor(changes), style, humanViews, details);
  if (text === undefined) throw new Error("The changed status payload no longer decodes.");
  return { hints, text, flatText: flat(text) };
};

const byPath = (left: { destinationPath: string }, right: { destinationPath: string }) =>
  left.destinationPath < right.destinationPath
    ? -1
    : left.destinationPath > right.destinationPath
      ? 1
      : 0;

describe("status view", () => {
  it("counts the mounts an extension that is off keeps, and lists each under --details", () => {
    const mount = (name: string, state: "linked" | "absent") => ({
      destinationPath: `${root}/.tack/docs/${name}`,
      owner: "docs" as const,
      projectName: "demo",
      state,
    });
    const keptMounts = [mount("a", "linked"), mount("b", "absent")];
    expect(render({ keptMounts }).flatText).toContain(
      "Kept 2 mounts of docs, off on this machine, 1 gone or changed",
    );
    expect(render({ keptMounts: [mount("a", "linked")] }).flatText).not.toContain(
      "gone or changed",
    );
    expect(render({ keptMounts }).text).not.toContain("Kept mounts");
    expect(render({ keptMounts }, true).flatText).toContain(
      `Kept mounts ${root}/.tack/docs/a (docs) ${root}/.tack/docs/b (docs, absent)`,
    );
  });

  it("counts the links kept for a disabled adapter, per readers, and those gone or changed", () => {
    const project = { _tag: "project-root", canonicalPath: root, projectName: "demo" } as const;
    const user = { _tag: "user", canonicalPath: "/fx/home" } as const;
    const link = (
      name: string,
      target: typeof project | typeof user,
      by: readonly ["cursor"] | readonly ["copilot", "cursor"] | undefined,
      _tag: "matching" | "drift" | "expected-absent" = "matching",
    ) => ({
      _tag,
      adapter: "claude" as const,
      address: { kind: "skill" as const, name, sourceRegistrationId: sourceId },
      destinationPath: `${target.canonicalPath}/.claude/skills/${name}`,
      ...(by === undefined
        ? {}
        : {
            kept: {
              by,
              state: _tag === "expected-absent" ? ("absent" as const) : ("linked" as const),
            },
          }),
      target,
      targetHealth: "healthy" as const,
    });
    // Copilot CLI reads `.claude/skills` in a project only, so it reads none of the user's links.
    const destinations = [
      // Deselected and not synced yet: a sync removes it, and it is neither gone nor changed.
      link("notes", user, ["cursor"], "drift"),
      link("lint", project, ["copilot", "cursor"]),
      link("review", project, ["copilot", "cursor"], "expected-absent"),
      // A pick no sync has linked yet is not kept: there is no link.
      link("triage", project, undefined, "expected-absent"),
    ];
    const kept = { destinations, keptMounts: [] };
    expect(render(kept).flatText).toContain(
      "Kept 1 link of claude, read by cursor 2 links of claude, read by copilot, cursor, 1 gone or changed State",
    );
    expectViewContract(envelopeFor(kept), { homeDirectory: "/fx/home", views: humanViews });
    const mount = {
      destinationPath: `${root}/.tack/docs/a`,
      owner: "docs" as const,
      projectName: "demo",
      state: "linked" as const,
    };
    expect(
      render({ destinations: destinations.slice(0, 1), keptMounts: [mount] }).flatText,
    ).toContain("Kept 1 mount of docs, off on this machine 1 link of claude, read by cursor State");
    expect(render({ destinations: destinations.slice(3), keptMounts: [] }).flatText).not.toContain(
      "Kept",
    );
  });

  it("always lists the hook entries no sync plans, with why and what takes them out", () => {
    const file = (reason: "root-handed-off" | "root-unregistered" | "adapter-disabled") => ({
      settingsPath: `${root}/.claude/settings.local.json`,
      adapter: "claude" as const,
      target: { _tag: "project-root" as const, canonicalPath: root, projectName: "demo" },
      hooks: ["fmt", "lint"],
      reason,
    });
    const text = (reason: Parameters<typeof file>[0]) =>
      render({ unsyncedHookEntries: [file(reason)] }).flatText;
    expect(text("adapter-disabled")).toContain(
      `Hook entries left running ${root}/.claude/settings.local.json: fmt, lint No sync plans them: claude is not enabled. \`tack state clean --project demo\` previews taking them out, with the links of its targets.`,
    );
    expect(text("root-unregistered")).toContain(
      "No sync plans them: no registered project holds its root. `tack state clean --all` previews",
    );
    // An owed removal is a warning of the command, with its retry as the next step.
    expect(text("root-handed-off")).not.toContain("Hook entries left running");
    expect(text("root-handed-off")).toContain("tack state clean --pending");
  });

  it("lists the hooks a harness skips and those that stay, and leaves a pending change to its warning", () => {
    const hook = (name: string) => ({
      kind: "hook" as const,
      name,
      sourceRegistrationId: sourceId,
    });
    const settingsEntries = [
      {
        settingsPath: "/fx/home/.codex/hooks.json",
        adapter: "codex" as const,
        target: { _tag: "project-root" as const, canonicalPath: "/fx/home", projectName: "demo" },
        actions: [
          {
            _tag: "entry-add" as const,
            resource: hook("fmt"),
            entries: [{ event: "Stop", group: { hooks: [{ type: "command", command: "fmt" }] } }],
          },
        ],
        conflicts: [],
        skipped: [
          { resource: hook("ask"), events: ["Notification"], handlerTypes: [], handlerKeys: [] },
        ],
        staying: { sharedFile: "user-file" as const, resources: [hook("lint")] },
      },
    ];
    const { flatText } = render({ settingsEntries });
    expect(flatText).toContain(
      "Hook entries /fx/home/.codex/hooks.json · codex · project demo skip ask · codex runs no Notification hook stays lint · recorded for this project, and a sync of the user takes it out",
    );
    expect(flatText).toContain("tack sync --user --apply");
    expect(flatText).not.toContain("write fmt");
    // The note about what Tack writes into a team's file is for a command that writes.
    const [file] = settingsEntries;
    if (file === undefined) throw new Error("The test has no settings file.");
    const { staying: _none, ...skipOnly } = {
      ...file,
      settingsPath: `${root}/.codex/hooks.json`,
      target: { ...file.target, canonicalPath: root },
    };
    expect(render({ settingsEntries: [skipOnly] }).flatText).toContain(
      `Hook entries ${root}/.codex/hooks.json · codex skip ask`,
    );
    expectViewContract(envelopeFor({ settingsEntries }), {
      homeDirectory: "/fx/home",
      views: humanViews,
    });
  });

  it("says whether each project's hooks are on, only with --details", () => {
    const [demo] = payload.projects;
    if (demo === undefined) throw new Error("The status-trouble fixture has no project.");
    const projects = [demo, { ...demo, name: "web", projectHookAdapters: ["codex" as const] }];
    const text = `Project hooks codex on for web; off for ${demo.name}`;
    expect(render({ projects }, true).flatText).toContain(text);
    expect(render({ projects }).flatText).not.toContain("Project hooks");
    expect(render({ projects: [] }, true).flatText).not.toContain("Project hooks");
  });

  it("shows a directory alias once, naming each adapter's own directory", () => {
    const sharing = (adapter: "claude" | "codex") => ({
      adapters: ["claude", "codex"] as const,
      directory: `${root}/${adapter === "codex" ? ".agents" : ".claude"}/skills`,
      physicalDirectory: `${root}/.agents/skills`,
      role: adapter === "codex" ? ("writer" as const) : ("shared" as const),
      writer: "codex" as const,
    });
    const { text, flatText } = render(
      {
        destinations: payload.destinations.map((destination) => ({
          ...destination,
          sharing: sharing(destination.adapter === "codex" ? "codex" : "claude"),
        })),
      },
      true,
    );
    expect(text).toContain("\nAgent harness directories 1 shared directory\n");
    expect(flatText).toContain(
      "Agent harness directories 1 shared directory codex /fx/リポジトリ/.agents/skills (physical) claude /fx/リポジトリ/.claude/skills → /fx/リポジトリ/.agents/skills For .gitignore",
    );
  });

  it.each([
    [1, "needs"],
    [2, "need"],
  ])("agrees the verb with %i destination(s) needing attention", (count, verb) => {
    const attention = payload.destinations.filter(({ _tag }) => _tag !== "matching");
    if (attention.length < count) throw new Error("The fixture has too few troubled destinations.");
    const { flatText } = render({ destinations: attention.slice(0, count) });
    expect(flatText).toContain(`0 linked, ${count} ${verb} attention`);
  });

  it("prints one .gitignore line per project link, unwrapped, only with --details", () => {
    const second = "/fx/second-worktree";
    const inSecondRoot = payload.destinations
      .filter(({ destinationPath }) => destinationPath.endsWith("/tester"))
      .map((destination) => ({
        ...destination,
        destinationPath: destination.destinationPath.replace(root, second),
        target: { ...destination.target, canonicalPath: second },
      }));
    const handMade = {
      _tag: "hand-made" as const,
      adapter: "cursor" as const,
      destinationPath: `${root}/.cursor/skills/mine`,
      observed: { _tag: "entry" as const, entryType: "directory" as const },
      target: { _tag: "project-root" as const, canonicalPath: root, projectName: "demo" },
      targetHealth: "healthy" as const,
    };
    // A link outside its repository has no line in that repository's .gitignore.
    const [tester] = inSecondRoot;
    if (tester === undefined) throw new Error("The status-trouble fixture has no tester link.");
    const outside = { ...tester, destinationPath: "/fx/elsewhere/.claude/skills/tester" };
    const destinations = [...payload.destinations, ...inSecondRoot, handMade, outside].sort(byPath);
    const { text } = render({ destinations }, true);
    const section = text.split("\nFor .gitignore in project demo\n")[1]?.split("\n\n")[0];
    // Both roots share each path, so each line shows once; a drifted link keeps its line.
    expect(section?.split("\n").filter((line) => line.startsWith("/"))).toEqual([
      "/.agents/skills/localized",
      "/.agents/skills/planner",
      "/.agents/skills/review",
      "/.agents/skills/reviewer-with-a-very-long-skill-name-that-stretches-columns",
      "/.agents/skills/tester",
      "/.agents/skills/writer",
      "/.claude/skills/localized",
      "/.claude/skills/planner",
      "/.claude/skills/review",
      "/.claude/skills/reviewer-with-a-very-long-skill-name-that-stretches-columns",
      "/.claude/skills/tester",
      "/.claude/skills/writer",
    ]);
    expect(flat(section)).toContain("no trailing /");
    expect(flat(section)).toContain("A new link needs its own line");
    expect(render({ destinations }).text).not.toContain("For .gitignore");
  });

  it.each([
    [".tack/docs", "/.tack/"],
    ["vendor/docs", "/vendor/docs/"],
  ])("prints the folder of docs mounted under %s among the .gitignore lines", (folder, line) => {
    const projects = payload.projects.map((project) => ({ ...project, docsDestination: folder }));
    const ignored = (destinations: StatusPayload["destinations"]) =>
      render({ destinations, projects }, true)
        .text.split("\nFor .gitignore in project demo\n")[1]
        ?.split("\n\n")[0]
        ?.split("\n")
        .filter((entry) => entry.startsWith("/"));
    expect(ignored(payload.destinations)).toContain(line);
    const docsNote = "The docs mounts are in a folder, so their line ends with /.";
    expect(flat(render({ projects }, true).text)).toContain(docsNote);
    expect(flat(render({}, true).text)).not.toContain(docsNote);
    // A project with docs and no harness link still gets its docs line.
    expect(ignored([])).toEqual([line]);
    expect(render({ destinations: [], projects }).text).not.toContain("For .gitignore");
  });

  it("keeps the .gitignore lines of the mounts an extension that is off keeps", () => {
    const mount = (path: string, state: "linked" | "absent") => ({
      destinationPath: `${path}/handbook`,
      owner: "docs" as const,
      projectName: "demo",
      state,
    });
    const keptMounts = [
      mount("/fx/elsewhere/.tack/docs", "linked"),
      mount(`${root}/.tack/docs`, "linked"),
      mount(`${root}/.tack/docs/more`, "absent"),
      mount(`${root}/vendor/docs`, "linked"),
    ];
    const section = render({ destinations: [], keptMounts }, true)
      .text.split("\nFor .gitignore in project demo\n")[1]
      ?.split("\n\n")[0];
    // A mount outside .tack/, which Tack owns, is a link of its own.
    expect(section?.split("\n").filter((line) => line.startsWith("/"))).toEqual([
      "/.tack/",
      "/vendor/docs/handbook",
    ]);
    expect(flat(section)).toContain("The folder .tack holds mounts, so its line ends with /.");
  });

  it("prints no .gitignore lines for the user's links", () => {
    const user = humanFixture("status-user");
    const text = renderDedicated(user, hintRecorder().style, humanViews, true);
    expect(text).not.toContain("For .gitignore");
  });

  it("shows no harness directories when no destination is shared", () => {
    expect(render({}, true).text).not.toContain("Agent harness directories");
  });

  it("shows a fixed profile's issues and a removing namespace with nothing selected", () => {
    const address = { kind: "skill", name: "review", sourceRegistrationId: sourceId } as const;
    const { text, flatText } = render({
      namespaces: [
        {
          ...namespace,
          profile: {
            application: {
              namespace: namespace.namespace,
              profileName: "daily",
              sourceRegistrationId: sourceId,
              direct: [address],
              inventory: [address],
              targets: [root],
            },
            issues: ["review is not delivered by codex"],
            delivery: {
              notes: [],
              issues: ["claude cannot read commands"],
              skipped: [],
              incomplete: true,
            },
          },
          lifecycle: "suspended-removing",
          desired: [],
          choices: namespace.choices.map((choice, index) =>
            index === 0 ? { ...choice, decision: "exclude" as const } : choice,
          ),
          undelivered: [
            { address, reason: "no-enabled-adapter" },
            { address, reason: "no-enabled-adapter" },
          ],
        },
      ],
    });
    expect(text).toContain(
      "Fixed profile daily: 1 retained members\n  review is not delivered by codex\n  claude cannot read commands\nProject demo  (removing)\n",
    );
    expect(flatText).toContain("selected nothing");
    expect(flatText).toContain(`choices −skill ${sourceId}:localized +skill ${sourceId}:planner`);
    expect(flatText).toContain(`not delivered skill ${sourceId}:review (no adapter enabled)`);
  });

  it("names a destination outside its target by path, and one without a resource by path alone", () => {
    const outside = {
      _tag: "foreign-entry" as const,
      adapter: "claude" as const,
      destinationPath: "/home/me/elsewhere/skill",
      target: { _tag: "project-root" as const, canonicalPath: root, projectName: "demo" },
      targetHealth: "healthy" as const,
    };
    const { text } = render({ destinations: [...payload.destinations, outside].sort(byPath) });
    expect(text).toMatch(/ {2}foreign {2}claude {2}~\/elsewhere\/skill *\n/);
  });

  it("says a hand-made entry is kept and names the exclude that keeps it on purpose", () => {
    const address = { kind: "skill", name: "review", sourceRegistrationId: sourceId } as const;
    const handMade = {
      _tag: "hand-made" as const,
      adapter: "claude" as const,
      address,
      destinationPath: `${root}/.cursor/skills/review`,
      observed: { _tag: "entry" as const, entryType: "directory" as const },
      target: { _tag: "project-root" as const, canonicalPath: root, projectName: "demo" },
      targetHealth: "healthy" as const,
    };
    // An entry no resource is named for has no exclude to suggest.
    const { address: _address, ...unnamed } = {
      ...handMade,
      destinationPath: `${root}/.cursor/skills/zz`,
    };
    const { flatText, hints } = render({ destinations: [handMade, unnamed] });
    expect(flatText).toContain(
      `0 linked, 2 need attention hand-made claude demo:.cursor/skills/review kept; Tack's skill ${sourceId}:review is not linked hand-made claude demo:.cursor/skills/zz Adapters`,
    );
    expect(hints).toEqual([
      "tack catalog",
      `tack pick exclude ${sourceId}:skill:review --project demo`,
    ]);
  });

  it("shows one line per enabled adapter with what its harness lists and the description characters", () => {
    const { text } = render({
      descriptions: [
        { adapter: "claude", agents: 2, skills: 1, characters: 1 },
        { adapter: "codex", agents: 0, skills: 12, characters: 4210 },
      ],
    });
    expect(text).toContain(
      [
        "  Adapters  claude, codex",
        "  Listed    claude: 1 skill, 2 agents, 1 description character",
        "            codex: 12 skills, 4210 description characters",
        "  Sources ",
      ].join("\n"),
    );
    expect(render({ enabledAdapters: [], descriptions: [] }).text).not.toContain("Listed");
  });

  it("counts imports without local changes or problems", () => {
    const { flatText } = render({ imports: { total: 2, locallyChanged: 0, problems: [] } });
    expect(flatText).toContain("Imports 2 imported skills State");
  });

  it("counts imports, local changes, problems and owed docs removals, and offers the fixes", () => {
    const destinationPath = `${root}/.tack/docs/handbook`;
    const sourceDirectoryPath = "/fx/source/docs/handbook";
    const { flatText, hints } = render({
      imports: {
        total: 3,
        locallyChanged: 1,
        problems: [
          {
            code: "import-folder-not-cataloged",
            source: "personal-brain",
            registrationId: sourceId,
            reference: "personal-brain:writer",
            path: "skills/writer",
            message: "The imported folder is not in the catalog.",
          },
        ],
      },
      pendingRemovals: [
        {
          cause: "clean",
          destinationPath,
          evidence: {
            owner: "docs",
            projectName: "demo",
            root,
            resource: { kind: "docs", sourceRegistrationId: sourceId, name: "handbook" },
            destinationPath,
            sourceDirectoryPath,
            relativeTarget: posix.relative(posix.dirname(destinationPath), sourceDirectoryPath),
          },
        },
      ],
    });
    expect(flatText).toContain("Imports 3 imported skills, 1 locally changed, 1 problem");
    expect(flatText).toContain("Pending 1 cleanup obligation");
    expect(hints).toEqual([
      "tack sync --project demo",
      "tack sync --project demo --apply",
      "tack state clean --pending --project demo",
      "tack catalog",
    ]);
  });
});
