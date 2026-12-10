import { docsSearchOutcome } from "@tackup/extension-docs/commands";
import { docsSearch } from "@tackup/definitions";
import { outcomeBuildersOf } from "./outcomes.ts";
import { appliedAs, resultAs } from "./outcomes.test-support.ts";
import { sourceList } from "../commands/sources.ts";
import { describe, expect, it } from "@effect/vitest";
import { Cause, Exit } from "effect";
import { emptyState, type State } from "../../domain/state/state-schema.ts";
import type { LinkRecord } from "../../domain/links/link-record-schema.ts";
import type { SelectionEcho } from "../../features/projects/project.ts";
import { ExecutionError } from "@tackup/extension-scripts/services/execution-platform";
import { errorRegistry, outcomeForError, type HostFailure } from "./errors.ts";
import {
  sourcesOutcome,
  syncOutcome,
  withOutsidePendingDiagnostic,
  withUnregisteredWorktree,
} from "./outcomes.ts";
import { envelopeFromExit } from "./public-outcome.ts";
import { hostFailureOf } from "#test/support/extension-failures.ts";

const registrationId = "00000000-0000-4000-8000-000000000001";
const success = { classification: "success", diagnostics: [] } as const;

/** A pending removal owed at a user destination or at a root of the named project. */
const pending = (owner: string, name: string): LinkRecord => ({
  destinationPath: `/work/${owner}/.agents/skills/${name}`,
  sourceDirectoryPath: `/sources/tools/skills/${name}`,
  resource: { kind: "skill", name, sourceRegistrationId: registrationId },
  target:
    owner === "user"
      ? { _tag: "user", canonicalPath: "/work/user" }
      : { _tag: "project-root", canonicalPath: `/work/${owner}`, projectName: owner },
  delivery: { _tag: "harness", adapter: "codex" },
  removal: { cause: "clean" },
});

const withLinks = (links: ReadonlyArray<LinkRecord>): State => {
  const state = emptyState();
  return { ...state, data: { ...state.data, links } };
};

const selection = (selector: SelectionEcho["selector"], containing?: string): SelectionEcho => ({
  selector,
  targets: [],
  ...(containing === undefined
    ? {}
    : { containingRoot: { projectName: containing, root: `/work/${containing}` } }),
});

describe("pending removals outside the selected scope", () => {
  const state = withLinks([pending("user", "a"), pending("alpha", "b"), pending("beta", "c")]);

  it("counts the removals of other projects and the user from a bare selection in a root", () => {
    expect(
      withOutsidePendingDiagnostic(success, state, selection({ _tag: "bare" }, "alpha"))
        .diagnostics,
    ).toEqual([
      {
        code: "pending-removals-outside-scope",
        details: { count: 2, owners: ["beta", "user"] },
        message: "2 pending removals outside this scope (beta, user).",
        severity: "info",
      },
    ]);
  });

  it("counts every project removal from the user selection", () => {
    expect(
      withOutsidePendingDiagnostic(success, state, selection({ _tag: "user" })).diagnostics,
    ).toMatchObject([{ details: { count: 2, owners: ["alpha", "beta"] } }]);
  });

  it("counts a single removal of another project from a project selection", () => {
    expect(
      withOutsidePendingDiagnostic(
        success,
        withLinks([pending("alpha", "b"), pending("beta", "c")]),
        selection({ _tag: "project", projectName: "alpha" }),
      ).diagnostics,
    ).toMatchObject([{ message: "1 pending removal outside this scope (beta)." }]);
  });

  it("adds nothing for an all selection or when every removal is in scope", () => {
    expect(withOutsidePendingDiagnostic(success, state, selection({ _tag: "all" }))).toBe(success);
    expect(
      withOutsidePendingDiagnostic(
        success,
        withLinks([pending("alpha", "b")]),
        selection({ _tag: "project", projectName: "alpha" }),
      ),
    ).toBe(success);
  });
});

describe("status from an unregistered worktree", () => {
  const worktree = {
    _tag: "unregistered-worktree",
    projectName: "app",
    root: "/work/app-feature",
  } as const;

  it("turns a successful status partial and names the refresh", () => {
    const outcome = withUnregisteredWorktree(success, worktree, { _tag: "all" });
    expect(outcome.classification).toBe("partial");
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "worktree-not-registered",
    ]);
    expect(outcome.next).toEqual([["tack", "project", "refresh", "--apply"]]);
  });

  it("keeps a failed status's classification and adds the warning to its own", () => {
    const failed = {
      classification: "domain",
      diagnostics: [
        { code: "state-unreadable", message: "State is unreadable.", severity: "error" },
      ],
    } as const;
    const outcome = withUnregisteredWorktree(failed, worktree, { _tag: "all" });
    expect(outcome.classification).toBe("domain");
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "state-unreadable",
      "worktree-not-registered",
    ]);
  });

  it("leaves a user status alone", () => {
    expect(withUnregisteredWorktree(success, worktree, { _tag: "user" })).toBe(success);
  });
});

describe("payloads of a declared slot", () => {
  it("lead with the kind of the schema the command declares for the slot", () => {
    expect(appliedAs("docs-detach")({ attachments: [], projectName: "demo" })).toEqual({
      applied: { kind: "docs-settings", attachments: [], projectName: "demo" },
      classification: "success",
      diagnostics: [],
    });
    expect(resultAs("pick-list")({ choices: [] }).result).toEqual({ kind: "choices", choices: [] });
  });
});

describe("source and docs outcomes", () => {
  it("reports each source label issue with its registration", () => {
    const outcome = sourcesOutcome(outcomeBuildersOf(sourceList.payloads), [
      {
        status: "healthy",
        registration: { id: registrationId, canonicalPath: "/sources/tools" },
        labelIssues: [{ code: "source-label-reserved", message: "The label tack is reserved." }],
        declarations: [],
      },
    ]);
    expect(outcome).toMatchObject({
      classification: "partial",
      diagnostics: [
        {
          code: "source-label-reserved",
          details: { sourceRegistrationId: registrationId },
          message: "The label tack is reserved.",
          severity: "warning",
        },
      ],
    });
  });

  it("names the next setup step when docs search has nothing to search", () => {
    expect(
      docsSearchOutcome(outcomeBuildersOf(docsSearch.payloads), {
        project: { name: "demo", root: "/work/demo" },
        complete: false,
        issues: [],
        setup: {
          code: "no-docs-attached",
          message: "No docs are attached.",
          next: "tack docs attach SOURCE:NAME",
        },
        query: "ownership",
        limit: 10,
        total: 0,
        truncated: false,
        hits: [],
      }).diagnostics,
    ).toEqual([
      {
        code: "docs-setup-incomplete",
        details: { next: "tack docs attach SOURCE:NAME" },
        message: "No docs are attached. Next: tack docs attach SOURCE:NAME",
        severity: "warning",
      },
    ]);
  });
});

describe("failure outcomes", () => {
  it("omits absent run details and replaces an empty message", () => {
    expect(
      outcomeForError(
        hostFailureOf(
          new ExecutionError({
            stage: "worker",
            code: "run_failed",
            message: "",
            classification: "internal",
          }),
        ),
      ),
    ).toEqual({
      classification: "internal",
      diagnostics: [
        {
          code: "run_failed",
          details: { stage: "worker" },
          message: "The requested operation cannot be completed.",
          severity: "error",
        },
      ],
    });
  });

  it("redacts a failure whose tag has no registered rule", () => {
    const foreign = Object.assign(new Error("raw secret"), { _tag: "ForeignError" });
    expect(Object.hasOwn(errorRegistry, "ForeignError")).toBe(false);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The guard exists for values that escape the HostFailure type.
    expect(outcomeForError(foreign as unknown as HostFailure)).toEqual({
      classification: "internal",
      diagnostics: [
        {
          code: "internal-error",
          message: "An unexpected internal error occurred.",
          severity: "error",
        },
      ],
    });
  });

  it("redacts a defect and a cause with no typed failure as internal errors", () => {
    const handlers = { onFailure: () => success, onSuccess: () => success };
    for (const exit of [Exit.die(new Error("raw secret")), Exit.failCause(Cause.empty)])
      expect(envelopeFromExit("status", exit, handlers)).toMatchObject({
        classification: "internal",
        command: "status",
        diagnostics: [
          { code: "internal-error", message: "An unexpected internal error occurred." },
        ],
      });
  });
});

describe("hook entries of a sync", () => {
  const settingsPath = "/Users/ada/.claude/settings.json";
  const resource = {
    kind: "hook",
    name: "review-batches",
    sourceRegistrationId: registrationId,
  } as const;
  const entries = [{ event: "Stop", group: { hooks: [{ type: "command", command: "say done" }] } }];
  const target = { _tag: "user", canonicalPath: "/Users/ada" } as const;
  const record = (name: string) =>
    ({
      settingsPath,
      adapter: "claude",
      target,
      resource: { ...resource, name },
      entries,
    }) as const;
  const placed = (command: string, scope: Readonly<Record<string, string>>) => ({
    event: "PostToolUse",
    scope,
    handler: { type: "command", command },
  });
  const filePlan = {
    settingsPath,
    adapter: "claude",
    target,
    actions: [
      { _tag: "entry-add", resource, entries },
      {
        _tag: "entry-retire",
        record: record("guard"),
        reason: "changed",
        left: [placed("lab-guard --all", {})],
      },
      { _tag: "entry-retire", record: record("gone"), reason: "absent", left: [] },
    ],
    conflicts: [
      {
        _tag: "settings-entry-drift",
        record: record("fmt"),
        entries,
        missing: [placed("lab-fmt --changed", { matcher: "Edit|Write" })],
      },
      {
        _tag: "settings-entry-drift",
        record: record("lint"),
        entries,
        missing: [placed("lab-lint", {}), placed("lab-lint --fix", { matcher: "*" })],
      },
      { _tag: "settings-entry-foreign", resource },
      { _tag: "settings-file-unreadable", issue: "not-json", hooks: ["fmt"] },
    ],
    skipped: [],
  } as const;
  const plan = {
    mounts: [],
    pendingRemovals: [],
    generatedSkills: [],
    settingsEntries: [filePlan],
  };
  const sync = (issue: "cannot-write" | "event-not-a-list") =>
    syncOutcome(
      {
        plan,
        applied: {
          resources: undefined,
          mounts: [],
          pendingRemovals: [],
          settingsEntries: [{ _tag: "failed", settingsPath, issue }],
        },
      },
      undefined,
    );

  it("publishes each file's plan and warns once per conflict and per file it left unwritten", () => {
    const outcome = sync("cannot-write");
    expect(outcome.classification).toBe("partial");
    expect(outcome.diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        "settings-entry-drift",
        `The hook fmt in ${settingsPath} was changed outside Tack: its handler \`lab-fmt --changed\` under PostToolUse \`Edit|Write\` is no longer as Tack wrote it, so Tack keeps the file as it is. Run \`tack sync --force --apply\` to write the hook's entries again: it replaces a changed handler that still runs Tack's command, and writes the hook's beside any other; its preview names each.`,
      ],
      [
        "settings-entry-drift",
        `The hook lint in ${settingsPath} was changed outside Tack: its handlers \`lab-lint\` under PostToolUse and \`lab-lint --fix\` under PostToolUse are no longer as Tack wrote them, so Tack keeps the file as it is. Run \`tack sync --force --apply\` to write the hook's entries again: it replaces a changed handler that still runs Tack's command, and writes the hook's beside any other; its preview names each.`,
      ],
      [
        "settings-entry-foreign",
        `${settingsPath} already holds an entry of the hook review-batches that Tack has no record of, so Tack leaves it to whoever wrote it. When it is exactly the hook's, \`tack sync --force --apply\` records it as Tack's.`,
      ],
      [
        "settings-file-unreadable",
        `Tack writes no hook into ${settingsPath}: it is not valid JSON. Fix the file, then sync again.`,
      ],
      [
        "settings-entry-left",
        `The hook guard is no longer selected, but ${settingsPath} holds a changed copy of its handler \`lab-guard --all\` under PostToolUse, which Tack no longer counts as its own: it keeps running. Remove it from the file by hand if you do not want it.`,
      ],
      ["settings-file-unwritable", `Tack wrote nothing to ${settingsPath}: it cannot be written.`],
    ]);
    // Each warning's details are flat text, which the human view prints as it is.
    expect(outcome.diagnostics.map(({ details }) => details)).toEqual([
      {
        settingsPath,
        hook: "fmt",
        handlers: "`lab-fmt --changed` under PostToolUse `Edit|Write`",
      },
      {
        settingsPath,
        hook: "lint",
        handlers: "`lab-lint` under PostToolUse and `lab-lint --fix` under PostToolUse",
      },
      { settingsPath, hook: "review-batches" },
      { settingsPath, issue: "not-json" },
      { settingsPath, hook: "guard", handlers: "`lab-guard --all` under PostToolUse" },
      { settingsPath, issue: "cannot-write" },
    ]);
    expect(outcome.plan).toMatchObject({
      settingsEntries: [
        {
          settingsPath,
          actions: [{ _tag: "entry-add" }, { _tag: "entry-retire" }, { _tag: "entry-retire" }],
        },
      ],
    });
    expect(outcome.applied).toMatchObject({
      settingsEntries: [{ _tag: "failed", settingsPath }],
    });
  });

  it("names the edited copy a removal leaves running, as for a hook whose every handler changed", () => {
    const removal = {
      ...filePlan,
      actions: [
        { _tag: "entry-remove", record: record("fmt"), left: [placed("lab-fmt --all", {})] },
        { _tag: "entry-remove", record: record("lint"), left: [] },
      ],
      conflicts: [],
    } as const;
    const outcome = syncOutcome({ plan: { ...plan, settingsEntries: [removal] } }, undefined);
    expect(outcome.diagnostics).toMatchObject([
      {
        code: "settings-entry-left",
        message: expect.stringContaining(
          "The hook fmt is no longer selected, but " +
            `${settingsPath} holds a changed copy of its handler \`lab-fmt --all\` under PostToolUse`,
        ),
        details: { settingsPath, hook: "fmt", handlers: "`lab-fmt --all` under PostToolUse" },
      },
    ]);
  });

  it("reports a file that broke between the plan and the write as unreadable", () => {
    expect(sync("event-not-a-list").diagnostics.at(-1)).toMatchObject({
      code: "settings-file-unreadable",
      message: `Tack wrote nothing to ${settingsPath}: an event under its hooks key is not a list.`,
    });
  });

  it("leaves the settings entries out of a sync that has none", () => {
    const outcome = syncOutcome({ plan: { ...plan, settingsEntries: [] } }, undefined);
    expect(outcome.classification).toBe("success");
    expect(outcome.plan).not.toHaveProperty("settingsEntries");
  });
});
