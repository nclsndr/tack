import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { adapterIds } from "../../domain/adapters/adapter.ts";
import { HelpPayloadSchema } from "../commands/index.ts";
import {
  envelopeOf,
  expectViewContract,
  flat,
  hintRecorder,
  humanFixture,
  plainStyle,
} from "./human.test-support.ts";
import { renderDedicated as renderWith } from "./render.ts";
import type { HumanViewRegistry } from "./human-view.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import type { Style } from "./style.ts";
import { views } from "#test/support/views.ts";

/** The dedicated view of `envelope`, from the views every command declares unless one is given. */
const renderDedicated = (
  envelope: PublicEnvelope,
  style: Style,
  registry: HumanViewRegistry = views,
) => renderWith(envelope, style, registry);
import { diagnosticLines } from "./view.ts";
import { period } from "./run-text.ts";
import { makeStyle, withReferences } from "./style.ts";
import { displayWidth, truncate } from "./text.ts";

const sourceId = "00000000-0000-4000-8000-000000000001";

describe("dedicated result views", () => {
  it.each(["source check", "profile check", "bundle check", "doctor", "upgrade"])(
    "%s declines a result it cannot decode",
    (command) => {
      expect(renderDedicated(envelopeOf({ command, result: { kind: "other" } }), plainStyle)).toBe(
        undefined,
      );
    },
  );
});

describe("check view", () => {
  const finding = {
    code: "skill-name-mismatch",
    severity: "error",
    file: "/home/me/source/skills/lint/SKILL.md",
    line: 2,
    message: "The skill folder name must equal name.",
  } as const;
  it.each([
    { findings: [], loop: false },
    { findings: [finding], loop: true },
  ])("asks to repeat until clean only while findings remain: $loop", ({ findings, loop }) => {
    const text = renderDedicated(
      envelopeOf({
        command: "source check",
        result: {
          kind: "check-report",
          checks: [{ kind: "source", path: "/home/me/source", details: [] }],
          findings,
          summary: { checked: 1, errors: findings.length, warnings: 0 },
        },
      }),
      plainStyle,
    );
    expect(text?.includes("run tack source check again, and repeat until clean")).toBe(loop);
  });

  it("lists the envelope's notes after the checks, one blank line between each part", () => {
    const note = {
      code: "extension-needed",
      message: "The check found a document, which the docs extension checks.",
      severity: "info",
    } as const;
    const text = renderDedicated(
      envelopeOf({
        command: "source check",
        diagnostics: [note],
        result: {
          kind: "check-report",
          checks: [
            { kind: "docs", path: "/home/me/docs/a.md", details: [] },
            { kind: "docs", path: "/home/me/docs/b.md", details: [] },
          ],
          findings: [],
          summary: { checked: 2, errors: 0, warnings: 0 },
        },
      }),
      plainStyle,
    );
    expect(text).toContain(
      "docs ~/docs/a.md\n\ndocs ~/docs/b.md\n\nNotes\n  i The check found a document",
    );
  });
});

describe("doctor view", () => {
  const report = (
    checks: ReadonlyArray<{ readonly outcome: string } & Record<string, unknown>>,
  ) => {
    const count = (outcome: string) => checks.filter((check) => check.outcome === outcome).length;
    return {
      kind: "doctor-report",
      release: { stamp: "0.2.0+gaaaaaaa", sourceRun: false },
      stateDirectory: "/home/me/.tack",
      summary: {
        ok: count("ok"),
        warning: count("warning"),
        failed: count("failed"),
        skipped: count("skipped"),
        total: checks.length,
      },
      checks,
    };
  };

  it("says no problems were found and counts what was skipped", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "doctor",
        result: report([
          { id: "release", outcome: "ok", message: "The release is active." },
          { id: "state", outcome: "skipped", message: "No state yet." },
        ]),
      }),
      plainStyle,
    );
    expect(text?.split("\n")[0]).toBe(
      "tack doctor · 0.2.0+gaaaaaaa · 1 ok · 1 skipped · ✓ success",
    );
    expect(text).toContain("\nNo problems found.\n");
    expect(text).toContain("Checked");
  });

  it("lists a warning without a command and no checked section when every check needs a look", () => {
    const { hints, style } = hintRecorder();
    const text = renderDedicated(
      envelopeOf({
        command: "doctor",
        result: report([{ id: "links", outcome: "warning", message: "A link drifted." }]),
      }),
      style,
    );
    expect(text?.split("\n")[0]).toBe(
      "tack doctor · 0.2.0+gaaaaaaa · 1 warning · 0 ok · ✓ success",
    );
    expect(text).toContain("Problems");
    expect(text).not.toContain("Checked");
    expect(hints).toEqual([]);
  });
});

describe("diagnostic lines", () => {
  it("names a subject by its unresolved address, its destinations, or nothing", () => {
    const lines = diagnosticLines(
      [
        {
          code: "dependency-missing",
          message: "A dependency is missing.",
          severity: "error",
          details: { subject: { address: { kind: "skill", name: "helper" } } },
        },
        {
          code: "destination-drift",
          message: "One link drifted.",
          severity: "warning",
          details: { subject: { destinationPaths: ["/home/me/a"] } },
        },
        {
          code: "destination-drift",
          message: "Links drifted.",
          severity: "warning",
          details: { subject: { destinationPaths: ["/home/me/a", "/home/me/b", "/home/me/c"] } },
        },
        {
          code: "pending-removals-outside-scope",
          message: "Other projects still owe removals.",
          severity: "info",
        },
      ],
      plainStyle,
    );
    expect(lines).toEqual([
      "Problems",
      "  ✗ A dependency is missing.",
      "    error dependency-missing · skill helper",
      "  ! One link drifted.",
      "    warning destination-drift · ~/a",
      "  ! Links drifted.",
      "    warning destination-drift · ~/a and 2 more",
      "  Other projects still owe removals.",
    ]);
  });
});

describe("help view", () => {
  it("marks required flags, lists flag choices, optional variadic arguments and example notes", () => {
    const result = Schema.decodeUnknownSync(HelpPayloadSchema)(
      humanFixture("help-choice-set").result,
    );
    const text = renderDedicated(
      envelopeOf({
        command: "help",
        result: {
          ...result,
          flags: [
            {
              name: "mode",
              required: true,
              type: "choice",
              choices: ["fast", "slow"],
              description: "How",
            },
          ],
          arguments: [{ name: "names", required: false, type: "string", variadic: true }],
          examples: [
            {
              command: "tack pick include tools:skill:review --user",
              description: "Include it for you.",
            },
          ],
        },
      }),
      plainStyle,
    );
    expect(flat(text)).toContain("--mode <fast|slow> (required) How");
    expect(flat(text)).toContain("<names>... (optional)");
    expect(flat(text)).toContain("tack pick include tools:skill:review --user Include it for you.");
  });

  it("points the adapter group at the help of both enable and disable", () => {
    const result = Schema.decodeUnknownSync(HelpPayloadSchema)(
      humanFixture("help-choice-set").result,
    );
    const text = renderDedicated(
      envelopeOf({
        command: "help",
        result: {
          ...result,
          commandPath: ["adapter"],
          subcommands: [
            { name: "enable", description: "Enable adapters", executable: true },
            { name: "disable", description: "Disable an adapter", executable: true },
          ],
        },
      }),
      plainStyle,
    );
    expect(text?.split("Next\n")[1]).toBe(
      "  tack adapter enable --help\n  tack adapter disable --help\n",
    );
  });
  const profileGroupHelp = (style: Style) =>
    renderDedicated(
      envelopeOf({
        command: "help",
        result: {
          ...Schema.decodeUnknownSync(HelpPayloadSchema)(humanFixture("help-choice-set").result),
          commandPath: ["profile"],
          mutation: "read-only",
          subcommands: [
            { name: "check", description: "Check a profile", executable: true },
            { name: "enable", description: "Turn a profile on", executable: true },
            { name: "apply", description: "Apply a profile", executable: true },
            { name: "drafts", description: "A group of its own", executable: false },
          ],
        },
      }),
      style,
    ) ?? "";

  it("marks the group's own mode and the mode of each subcommand it lists", () => {
    const text = profileGroupHelp(plainStyle);
    expect(text).toMatch(/\n {2}Mode {3}\(read\) changes nothing\n/);
    expect(text).toContain("  check   (read)  Check a profile\n");
    expect(text).toContain("  enable  (now)   Turn a profile on\n");
    expect(text).toContain("  apply   (plan)  Apply a profile\n");
    expect(text).toContain("  drafts          A group of its own\n");
  });

  it("dims each mode marker on a color terminal", () => {
    const text = profileGroupHelp(makeStyle({ color: true, homeDirectory: undefined, width: 80 }));
    expect(text).toContain("\u001b[2m(read)\u001b[22m changes nothing");
    expect(text).toContain("\u001b[2m(plan)\u001b[22m");
  });

  it.each(["source", "project", "pick", "import", "docs", "profile", "script", "state"])(
    "points the %s group at the help of every subcommand",
    (group) => {
      const result = Schema.decodeUnknownSync(HelpPayloadSchema)(
        humanFixture("help-choice-set").result,
      );
      const text = renderDedicated(
        envelopeOf({
          command: "help",
          result: {
            ...result,
            commandPath: [group],
            subcommands: [
              { name: "first", description: "First", executable: true },
              { name: "second", description: "Second", executable: true },
            ],
          },
        }),
        plainStyle,
      );
      expect(text?.split("Next\n")[1]).toBe(
        `  tack ${group} first --help\n  tack ${group} second --help\n`,
      );
    },
  );
});

describe("docs icons view", () => {
  it("shows a failure without a payload", () => {
    const failure = renderDedicated(
      envelopeOf({
        command: "docs icons",
        classification: "invalid-invocation",
        diagnostics: [{ code: "docs-icons-query", message: "Name one icon.", severity: "error" }],
      }),
      plainStyle,
      views,
    );
    expect(failure).toContain("Name one icon.");
  });
});

describe("docs icons lookup", () => {
  it("lists an icon that was never renamed by its name alone", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "docs icons",
        result: {
          kind: "docs-icons",
          lucideVersion: "0.500.0",
          count: 1,
          categories: [{ category: "Objects and places", icons: [{ name: "house" }] }],
        },
      }),
      plainStyle,
      views,
    );
    expect(text).toContain("Objects and places\n  house\n");
  });
});

describe("run text", () => {
  it("shows a period whose ends are not ISO timestamps as given, and repeats a changed date", () => {
    expect(period("yesterday", "today")).toBe("yesterday → today");
    expect(period("2026-11-07T23:59:00Z", "2026-11-08T00:01:00Z")).toBe(
      "2026-11-07 23:59:00 → 2026-11-08 00:01:00 UTC",
    );
  });
});

describe("text truncation", () => {
  it("keeps only an ellipsis in one column and nothing in none", () => {
    expect(truncate("review", 1)).toBe("…");
    expect(truncate("review", 0)).toBe("");
  });
});

describe("display width", () => {
  it("gives control characters and lone format marks no columns", () => {
    expect(displayWidth("\u0007")).toBe(0);
    expect(displayWidth("a\u200bb")).toBe(2);
  });
});

describe("adapter list view", () => {
  it("lists no disabled adapters when all are on", () => {
    const { hints, style } = hintRecorder();
    const text = renderDedicated(
      envelopeOf({
        command: "adapter",
        result: {
          kind: "adapters",
          enabledAdapters: adapterIds,
        },
      }),
      style,
      views,
    );
    expect(flat(text)).toContain(
      "Enabled claude, cline, codex, copilot, cursor, gemini, opencode, pi",
    );
    expect(text).not.toContain("Not enabled");
    expect(hints).toEqual(["tack status"]);
  });
});

describe("mutation failure hints", () => {
  it("offers no command when a failure's details cannot be read", () => {
    const { hints, style } = hintRecorder();
    const text = renderDedicated(
      envelopeOf({
        command: "project add",
        classification: "domain",
        diagnostics: [
          {
            code: "project-registration-conflict",
            message: "The project is registered elsewhere.",
            severity: "error",
            details: { unexpected: true },
          },
        ],
      }),
      style,
    );
    expect(text).toContain("The project is registered elsewhere.");
    expect(hints).toEqual([]);
  });
});

describe("references", () => {
  it("names a source by the label the given catalog holds", () => {
    const style = withReferences(plainStyle, {
      entries: [],
      sources: [
        { registration: { id: sourceId }, label: "personal-brain", labelOrigin: "declared" },
      ],
    });
    expect(style.source(sourceId)).toBe("personal-brain");
  });
});

describe("sync view", () => {
  it("says no docs mounts are attached when a docs-only sync has nothing to plan", () => {
    expect(
      renderDedicated(
        envelopeOf({ command: "sync", plan: { kind: "sync-plan", resources: null, mounts: [] } }),
        plainStyle,
      ),
    ).toBe("tack sync · docs only · ✓ success\n\nNo docs mounts are attached.\n");
  });

  it("names each sources skill a sync writes, and leaves out a current one", () => {
    const resources = humanFixture("reconcile-apply").plan;
    const skill = (state: string, projectName: string, name = "team-guidance-tk") => ({
      namespace: { _tag: "project", projectName },
      name,
      path: `/state/generated/projects/${projectName}/${name}/SKILL.md`,
      inputs: "0123456789abcdef",
      state,
    });
    const plan = {
      kind: "sync-plan",
      resources,
      mounts: [],
      generatedSkills: [
        skill("stale", "shop"),
        skill("stale", "shop", "handbook-guidance-tk"),
        skill("current", "blog"),
        skill("missing", "wiki"),
      ],
    };
    const preview = flat(renderDedicated(envelopeOf({ command: "sync", plan }), plainStyle) ?? "");
    expect(preview).toContain(
      "Generated skills write team-guidance-tk · project shop · stale write handbook-guidance-tk · project shop · stale write team-guidance-tk · project wiki · missing",
    );
    expect(preview).not.toContain("project blog");
    const applied = flat(
      renderDedicated(
        envelopeOf({
          command: "sync",
          plan,
          applied: {
            kind: "sync-application",
            resources: humanFixture("reconcile-apply").applied,
            mounts: [],
          },
        }),
        plainStyle,
      ) ?? "",
    );
    expect(applied).toContain(
      "Generated skills wrote team-guidance-tk · project shop wrote handbook-guidance-tk · project shop wrote team-guidance-tk · project wiki",
    );
  });

  it("counts each generated skill a sync rewrites as a change in the statement, and no current one", () => {
    // A plan whose links are all up to date, so only the stale generated skill is work.
    const skill = (state: string) => ({
      namespace: { _tag: "user" },
      name: `${state}-guidance-tk`,
      path: `/state/generated/user/${state}-guidance-tk/SKILL.md`,
      inputs: "0123456789abcdef",
      state,
    });
    const plan = {
      kind: "sync-plan",
      resources: humanFixture("plan-after").plan,
      mounts: [],
      generatedSkills: [skill("stale"), skill("current")],
    };
    const rendered = (applied?: unknown) =>
      flat(
        renderDedicated(
          envelopeOf({ command: "sync", plan, ...(applied === undefined ? {} : { applied }) }),
          plainStyle,
        ) ?? "",
      );
    const preview = rendered();
    expect(preview).toContain("Nothing was written. 1 change planned.");
    expect(preview).not.toContain("No change is planned.");
    expect(
      rendered({
        kind: "sync-application",
        resources: { kind: "skill-reconciliation-application", units: [], version: 1 },
        mounts: [],
      }),
    ).toContain("No link changed; 1 other change applied.");
  });

  it("names each hook a sync writes into a settings file, and counts it in the statement", () => {
    // A plan whose links are all up to date, so only the hook entries are work.
    const resources = humanFixture("plan-after").plan;
    const record = (name: string) => ({
      settingsPath: "/Users/ada/.claude/settings.json",
      adapter: "claude",
      target: { _tag: "user", canonicalPath: "/Users/ada" },
      resource: {
        kind: "hook",
        name,
        sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
      },
      entries: [{ event: "Stop", group: { hooks: [{ type: "command", command: name }] } }],
    });
    const plan = {
      kind: "sync-plan",
      resources,
      mounts: [],
      settingsEntries: [
        {
          ...record("unused"),
          actions: [
            {
              _tag: "entry-add",
              resource: record("review").resource,
              entries: record("review").entries,
            },
            { _tag: "entry-retire", record: record("lint"), reason: "absent", left: [] },
          ],
          conflicts: [],
          skipped: [],
        },
      ],
    };
    const rendered = (applied?: unknown) =>
      flat(
        renderDedicated(
          envelopeOf({ command: "sync", plan, ...(applied === undefined ? {} : { applied }) }),
          plainStyle,
        ) ?? "",
      );
    const preview = rendered();
    expect(preview).toContain(
      "Hook entries /Users/ada/.claude/settings.json · claude write review forget lint · absent",
    );
    expect(preview).toContain("Next tack sync");
    const application = (file: Record<string, string>) => ({
      kind: "sync-application",
      resources: { kind: "skill-reconciliation-application", units: [], version: 1 },
      mounts: [],
      settingsEntries: [
        {
          settingsPath: "/Users/ada/.claude/settings.json",
          target: record("review").target,
          ...file,
        },
      ],
    });
    const applied = rendered(application({ _tag: "applied" }));
    expect(applied).toContain("No link changed; 2 other changes applied.");
    expect(applied).toContain("wrote review forgot lint · absent");
    // A file applying left unwritten claims no change, and keeps the words of a preview.
    const failed = rendered(application({ _tag: "failed", issue: "cannot-write" }));
    expect(failed).toContain("Nothing was applied; 1 item needs attention.");
    expect(failed).toContain(
      "/Users/ada/.claude/settings.json · claude · not written write review forget lint · absent",
    );
    // Links and settings entries applied by one sync are counted in one statement.
    const linked = humanFixture("reconcile-apply");
    const withLinks = flat(
      renderDedicated(
        envelopeOf({
          command: "sync",
          plan: { ...plan, resources: linked.plan },
          applied: { ...application({ _tag: "applied" }), resources: linked.applied },
        }),
        plainStyle,
      ) ?? "",
    );
    expect(withLinks).toContain(
      "Applied 2 units: 14 actions applied, 0 failed, 0 skipped. 2 other changes applied.",
    );
  });

  it("names each edited handler a forced rewrite replaces, or writes beside, and each it never wrote", () => {
    const record = {
      settingsPath: "/Users/ada/.claude/settings.json",
      adapter: "claude",
      target: { _tag: "user", canonicalPath: "/Users/ada" },
      resource: {
        kind: "hook",
        name: "fmt",
        sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
      },
      entries: [
        {
          event: "PostToolUse",
          group: {
            matcher: "Edit|Write",
            hooks: [
              { type: "command", command: "lab-fmt --changed" },
              { type: "command", command: "lab-lint" },
            ],
          },
        },
      ],
    };
    const placed = (command: string) => ({
      event: "PostToolUse",
      scope: { matcher: "Edit|Write" },
      handler: { type: "command", command },
    });
    const plan = {
      kind: "sync-plan",
      resources: humanFixture("plan-after").plan,
      mounts: [],
      settingsEntries: [
        {
          ...record,
          actions: [
            {
              _tag: "entry-replace",
              record,
              entries: record.entries,
              replaces: [placed("lab-fmt --all")],
              ambiguous: [placed("lab-lint")],
              beside: [placed("user-own")],
            },
            {
              _tag: "entry-remove",
              record: { ...record, resource: { ...record.resource, name: "lint" } },
              left: [placed("lab-lint --all")],
            },
          ],
          conflicts: [],
          skipped: [],
        },
      ],
    };
    const rendered = (applied?: unknown) =>
      flat(
        renderDedicated(
          envelopeOf({ command: "sync", plan, ...(applied === undefined ? {} : { applied }) }),
          plainStyle,
        ) ?? "",
      );
    expect(rendered()).toContain(
      "rewrite fmt · replaces `lab-fmt --all` under PostToolUse `Edit|Write` · writes beside: cannot tell which handler was `lab-lint` under PostToolUse `Edit|Write` · writes beside `user-own` under PostToolUse `Edit|Write`, which does not run Tack's command",
    );
    expect(rendered()).toContain(
      "remove lint · leaves `lab-lint --all` under PostToolUse `Edit|Write`: changed outside Tack",
    );
    const applied = rendered({
      kind: "sync-application",
      resources: { kind: "skill-reconciliation-application", units: [], version: 1 },
      mounts: [],
      settingsEntries: [
        { _tag: "applied", settingsPath: record.settingsPath, target: record.target },
      ],
    });
    expect(applied).toContain(
      "rewrote fmt · replaced `lab-fmt --all` under PostToolUse `Edit|Write` · wrote beside: could not tell which handler was `lab-lint` under PostToolUse `Edit|Write` · wrote beside `user-own` under PostToolUse `Edit|Write`, which does not run Tack's command",
    );
    expect(applied).toContain(
      "removed lint · left `lab-lint --all` under PostToolUse `Edit|Write`: changed outside Tack",
    );
    // A drift warning's details are flat text: the view prints them as they are, not as JSON.
    const drift = renderDedicated(
      envelopeOf({
        command: "sync",
        classification: "partial",
        plan,
        diagnostics: [
          {
            code: "settings-entry-drift",
            severity: "warning",
            message: "The hook fmt was changed outside Tack.",
            details: {
              settingsPath: record.settingsPath,
              hook: "fmt",
              handlers: "`lab-fmt --changed` under PostToolUse `Edit|Write`",
            },
          },
        ],
      }),
      plainStyle,
    );
    expect(flat(drift)).toContain(
      "settingsPath /Users/ada/.claude/settings.json · hook fmt · handlers `lab-fmt --changed` under PostToolUse `Edit|Write`",
    );
    expect(drift).not.toContain("{");
  });

  it("says why the harness does not get a skipped hook, within the width", () => {
    const skip = (name: string, parts: Record<string, ReadonlyArray<string> | true>) => ({
      resource: {
        kind: "hook",
        name,
        sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
      },
      events: [],
      handlerTypes: [],
      handlerKeys: [],
      ...parts,
    });
    const plan = {
      kind: "sync-plan",
      resources: humanFixture("plan-after").plan,
      mounts: [],
      settingsEntries: [
        {
          settingsPath: "/Users/ada/.codex/hooks.json",
          adapter: "codex",
          target: { _tag: "user", canonicalPath: "/Users/ada" },
          actions: [],
          conflicts: [],
          skipped: [
            skip("notify", { events: ["Notification", "Elicitation"] }),
            skip("check", { handlerTypes: ["prompt"], handlerKeys: ["asyncRewake", "shell"] }),
            skip("guard", { hookFolder: true }),
          ],
        },
        // The user's own file, as a project rooted at the home folder sees it, is no file a team commits.
        {
          settingsPath: "/Users/ada/.codex/hooks.json",
          adapter: "codex",
          target: { _tag: "project-root", canonicalPath: "/Users/ada", projectName: "home" },
          actions: [],
          conflicts: [],
          skipped: [{ ...skip("audit", {}), sharedFile: "user-file" }],
        },
      ],
    };
    const envelope = envelopeOf({ command: "sync", plan });
    expect(flat(renderDedicated(envelope, plainStyle))).toContain(
      "skip notify · codex runs no Notification or Elicitation hook " +
        "skip check · codex runs no prompt handler; codex runs no handler with asyncRewake or shell " +
        "skip guard · codex reads this project's hooks from a file your team may commit, and",
    );
    expect(flat(renderDedicated(envelope, plainStyle))).toContain(
      "hooks.json · codex · project home skip audit · codex reads your own hooks from this project's root at your home folder",
    );
    expectViewContract(envelope);
  });

  it("tells the user's plan of a file from the plan of a project that only keeps hooks out of it", () => {
    const settingsPath = "/Users/ada/.codex/hooks.json";
    const user = { _tag: "user", canonicalPath: "/Users/ada" };
    const project = { _tag: "project-root", canonicalPath: "/Users/ada", projectName: "home" };
    const resource = {
      kind: "hook",
      name: "audit",
      sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
    };
    const entries = [
      { event: "Stop", group: { hooks: [{ type: "command", command: "lab-audit" }] } },
    ];
    const base = { settingsPath, adapter: "codex", conflicts: [] };
    const plan = {
      kind: "sync-plan",
      resources: humanFixture("plan-after").plan,
      mounts: [],
      settingsEntries: [
        {
          ...base,
          target: project,
          actions: [],
          skipped: [
            { resource, events: [], handlerTypes: [], handlerKeys: [], sharedFile: "user-file" },
          ],
          staying: { sharedFile: "user-file", resources: [{ ...resource, name: "lint" }] },
        },
        {
          ...base,
          target: user,
          actions: [{ _tag: "entry-add", resource: { ...resource, name: "guard" }, entries }],
          skipped: [],
        },
      ],
    };
    const applied = (file: Record<string, unknown>) =>
      envelopeOf({
        command: "sync",
        plan,
        applied: {
          kind: "sync-application",
          resources: { kind: "skill-reconciliation-application", units: [], version: 1 },
          mounts: [],
          settingsEntries: [{ settingsPath, ...file }],
        },
      });
    const written = applied({ _tag: "applied", target: user });
    const text = flat(renderDedicated(written, plainStyle));
    expect(text).toContain("hooks.json · codex · project home skip audit");
    expect(text).toContain(
      "stays lint · recorded for this project, and a sync of the user takes it out",
    );
    expect(text).toContain("hooks.json · codex wrote guard");
    expect(text).toContain("tack sync --user --apply");
    expect(text).not.toContain("not written");
    // An application of another target's plan for the file says nothing of this one.
    expect(
      flat(renderDedicated(applied({ _tag: "applied", target: project }), plainStyle)),
    ).toContain("hooks.json · codex · not written write guard");
    expectViewContract(written);
  });
});
