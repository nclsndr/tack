import { describe, expect, it } from "@effect/vitest";
import { Effect, Record, Schema } from "effect";
import { posix } from "node:path";
import { outcomeForError } from "../envelope/errors.ts";
import {
  envelopeOf,
  expectViewContract,
  flat,
  hintRecorder,
  humanFixture,
  lines,
  plainStyle,
  renderView,
  styleOf,
} from "./human.test-support.ts";
import { docsSummary, removalScopeBlock, removalScopeText } from "./removal-rows.ts";
import { views as allViews } from "#test/support/views.ts";
import { nextCommandsOf, renderDedicated } from "./render.ts";
import { views } from "#test/support/views.ts";
import { commandNameOf } from "../commands/index.ts";
import { removalOutcome, syncOutcome } from "../envelope/outcomes.ts";
import { previewOutcome } from "../envelope/outcomes.test-support.ts";
import { createPublicEnvelope, type PublicEnvelope } from "../envelope/public-outcome.ts";
import {
  MountApplicationSchema,
  MountPlanSchema,
  type MountAction,
  type MountApplication,
  type MountOutcome,
  type MountLink,
  type ReportedMountLink,
} from "../../domain/links/mount-schema.ts";
import {
  AdapterDisablementPlanSchema,
  AdapterDisablementResultSchema,
  type AdapterDisablementPlan,
  type AdapterDisablementResult,
} from "../../features/removal/adapter-disablement.ts";
import {
  SourceRemovalPlanSchema,
  SourceRemovalResultSchema,
  type SourceRemovalPlan,
} from "../../features/removal/source-removal.ts";
import {
  ProjectRemovalPlanSchema,
  ProjectRemovalResultSchema,
  type ProjectRemovalPlan,
} from "../../features/removal/project-removal.ts";
import {
  ProjectRefreshCommandPlanSchema,
  ProjectRefreshCommandResultSchema,
  type ProjectRefreshCommandPlan,
  type ProjectRefreshCommandResult,
} from "../../features/refresh/project-refresh-schema.ts";
import { destinationObservationMessage } from "../../features/links/managed-link-ownership.ts";
import {
  RemovalPlanSchema,
  RemovalProjectNotFoundError,
  RemovalResultSchema,
  type RemovalAction,
  type RemovalActionOutcome,
  type RemovalPlan,
  type RemovalResult,
  type RemovalScope,
} from "../../domain/reconciliation/removal-schema.ts";
import { managedLinkDestinationPath } from "../../domain/adapters/adapter-layout.ts";
import {
  managedLinkDestinationIdentity,
  type ManagedLinkEvidence,
} from "../../domain/links/managed-link-schema.ts";
import { compareCodeUnits } from "@tackup/definitions";
import type { ReportedPendingRemoval as PendingRemoval } from "../../domain/links/pending-removal-schema.ts";
import { hintsIn, parseHintsIn } from "#test/support/hints.ts";
import { generatedSkillAddress } from "../../domain/generated/generated-skill.ts";

// Rendering helpers

const render = (envelope: PublicEnvelope, width = 80) => renderView(envelope, { width, views });

// Fixtures: values typed by the production schemas and validated by them

const sourceRegistrationId = "00000000-0000-4000-8000-000000000001";
const demoRoot = {
  _tag: "project-root",
  canonicalPath: "/home/me/demo",
  projectName: "demo",
} as const;
const userTarget = { _tag: "user", canonicalPath: "/home/me" } as const;

const evidence = (
  name: string,
  target: ManagedLinkEvidence["target"] = demoRoot,
  adapter: ManagedLinkEvidence["adapter"] = "claude",
): ManagedLinkEvidence => ({
  adapter,
  address: { kind: "skill", name, sourceRegistrationId },
  sourceDirectoryPath: `/home/me/skills/${name}`,
  sourceRegistrationId,
  target,
});

type RemoveAction = Extract<RemovalAction, { readonly _tag: "remove" }>;
type RetireAction = Extract<RemovalAction, { readonly _tag: "retire" }>;

const removeOf = (item: ManagedLinkEvidence): RemoveAction => ({
  _tag: "remove",
  destinationPath: managedLinkDestinationPath(item),
  evidence: item,
});
const retireOf = (item: ManagedLinkEvidence): RetireAction => ({
  _tag: "retire",
  destinationPath: managedLinkDestinationPath(item),
  evidence: item,
});
const blockedOf = (item: ManagedLinkEvidence): RemovalAction => {
  const destinationPath = managedLinkDestinationPath(item);
  return {
    _tag: "blocked",
    destinationPath,
    evidence: item,
    message: destinationObservationMessage({
      _tag: "entry",
      destinationPath,
      entryType: "directory",
    }),
    observation: { _tag: "entry", destinationPath, entryType: "directory" },
  };
};

const pendingOf = (
  item: ManagedLinkEvidence,
  cause: PendingRemoval["cause"],
  lastResult?: PendingRemoval["lastResult"],
): PendingRemoval => ({
  cause,
  destinationPath: managedLinkDestinationPath(item),
  evidence: item,
  ...(lastResult === undefined ? {} : { lastResult }),
});

const removalPlan = (
  scope: RemovalScope,
  actions: ReadonlyArray<RemovalAction>,
  extra: Partial<Pick<RemovalPlan, "cause" | "mountActions" | "expectedPendingRemovals">> & {
    readonly finalizeProject?: boolean;
  } = {},
): RemovalPlan => {
  const sorted = [...actions].sort((left, right) =>
    compareCodeUnits(left.destinationPath, right.destinationPath),
  );
  const plan: RemovalPlan = {
    actions: sorted,
    cause: extra.cause ?? "clean",
    expectedManagedLinks: sorted
      .map((action) => action.evidence)
      .sort((left, right) =>
        compareCodeUnits(
          managedLinkDestinationIdentity(left),
          managedLinkDestinationIdentity(right),
        ),
      ),
    expectedPendingRemovals: extra.expectedPendingRemovals ?? [],
    ...(extra.mountActions === undefined ? {} : { mountActions: extra.mountActions }),
    finalizeProject: extra.finalizeProject ?? false,
    kind: "managed-removal-plan",
    scope,
    version: 1,
  };
  return Schema.decodeUnknownSync(RemovalPlanSchema)(plan);
};

const appliedOutcomeOf = (action: RemovalAction): RemovalActionOutcome =>
  action._tag === "blocked"
    ? { _tag: "skipped", action, reason: action.message }
    : { _tag: "applied", action };

const removalResult = (
  actions: ReadonlyArray<RemovalActionOutcome>,
  extra: Partial<Pick<RemovalResult, "mountActions" | "pendingRemovals">> & {
    readonly finalizedProject?: boolean;
  } = {},
): RemovalResult =>
  Schema.decodeUnknownSync(RemovalResultSchema)({
    actions,
    ...(extra.mountActions === undefined ? {} : { mountActions: extra.mountActions }),
    finalizedProject: extra.finalizedProject ?? false,
    kind: "managed-removal-application",
    pendingRemovals: extra.pendingRemovals ?? [],
    version: 1,
  });

const planned = (plan: RemovalPlan) => [plan];

/** The envelope a cleanup route produces, built by the production outcome builder. */
const cleanupEnvelope = (
  command: "state-clean" | "state-reset",
  plan: RemovalPlan,
  applied?: RemovalResult,
  selection?: object,
) =>
  createPublicEnvelope(
    command === "state-reset" ? "state reset" : "state clean",
    removalOutcome(
      {
        plan: selection === undefined ? plan : { ...plan, selection },
        ...(applied === undefined ? {} : { applied }),
      },
      { planned: planned(plan), applied: applied === undefined ? undefined : [applied] },
    ),
  );

const projectSelection = {
  selector: { _tag: "project", projectName: "demo" },
  targets: [demoRoot],
};
const bareSelection = {
  containingRoot: { projectName: "demo", root: "/home/me/demo" },
  selector: { _tag: "bare" },
  targets: [demoRoot],
};
const userSelection = { selector: { _tag: "user" }, targets: [userTarget] };

const review = evidence("review");
const notes = evidence("notes");
const stale = evidence("stale");
const foreign = evidence("foreign");

const mixedPlan = removalPlan({ _tag: "selected-targets", targets: [demoRoot] }, [
  removeOf(review),
  retireOf(stale),
  blockedOf(foreign),
]);

/**
 * Rows with indentation and column padding collapsed. The lines a row wrapped or stacked onto, and
 * the notes under it, are indented deeper than the row and are joined onto it, so an assertion does
 * not depend on where a row wrapped. A token broken at `/ - _` joins back without a space.
 */
const rowsOf = (output: string) =>
  lines(output).reduce<Array<string>>((rows, line) => {
    const text = line.trim().replace(/\s+/g, " ");
    const previous = rows.at(-1);
    if (/^ {4}/.test(line) && previous !== undefined)
      rows[rows.length - 1] = /[/_-]$/.test(previous)
        ? `${previous}${text}`
        : `${previous} ${text}`;
    else rows.push(text);
    return rows;
  }, []);

/** Asserts a row that starts with `expected`, however its detail wrapped. */
const expectRow = (output: string, expected: string) =>
  expect(rowsOf(output).some((row) => row.startsWith(expected))).toBe(true);

/** The statement block that follows the header, with its wrapped lines joined. */
const statementOf = (output: string) =>
  (output.split("\n\n")[1] ?? "").trim().split("\n").join(" ");

const operationsOf = (output: string) => Effect.runPromise(parseHintsIn(output));

// clean

describe("clean", () => {
  it.effect("previews every planned action, states nothing was written and hints --apply", () =>
    Effect.gen(function* () {
      const output = render(cleanupEnvelope("state-clean", mixedPlan, undefined, projectSelection));
      const rows = lines(output);
      expect(rows[0]).toBe("tack state clean · project demo · ! partial");
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 1 to remove, 1 to forget, 1 blocked.",
      );
      expect(rows).toContain("Targets");
      expect(rows).toContain("  project demo  /home/me/demo");
      expect(rows).toContain("Actions");
      expectRow(
        output,
        `! blocked /home/me/demo/.claude/skills/foreign skill ${sourceRegistrationId}:foreign · claude`,
      );
      expect(output).toContain("blocked: The destination is an existing directory.");
      expectRow(
        output,
        `− remove /home/me/demo/.claude/skills/review skill ${sourceRegistrationId}:review · claude`,
      );
      expectRow(
        output,
        `· forget /home/me/demo/.claude/skills/stale skill ${sourceRegistrationId}:stale · claude`,
      );
      expect(hintsIn(output)).toEqual([
        "tack state clean --project demo --apply",
        "tack status --project demo",
      ]);
      expect(yield* parseHintsIn(output)).toEqual(["state clean", "status"]);
    }),
  );

  it.each([
    [[], undefined],
    [
      ["/state/generated/user/team-guidance-tk"],
      "1 generated skill folder goes with its last link.",
    ],
    [
      ["/state/generated/user/team-guidance-tk", "/state/generated/user/tack-user-resources"],
      "2 generated skill folders go with their last link.",
    ],
  ])(
    "counts the %j generated skill folders a preview removes with their last link",
    (folders, line) => {
      const plan = { ...mixedPlan, ...(folders.length === 0 ? {} : { generatedFolders: folders }) };
      const preview = flat(
        render(cleanupEnvelope("state-clean", plan, undefined, projectSelection)),
      );
      if (line === undefined) expect(preview).not.toContain("generated skill folder");
      else expect(preview).toContain(line);
    },
  );

  it("reproduces user and bare selectors in the apply hint", async () => {
    const user = removalPlan({ _tag: "selected-targets", targets: [userTarget] }, [
      removeOf(evidence("review", userTarget)),
    ]);
    expect(hintsIn(render(cleanupEnvelope("state-clean", user, undefined, userSelection)))).toEqual(
      ["tack state clean --user --apply"],
    );
    const bare = removalPlan({ _tag: "selected-targets", targets: [demoRoot] }, [removeOf(review)]);
    const output = render(cleanupEnvelope("state-clean", bare, undefined, bareSelection));
    expect(hintsIn(output)).toEqual(["tack state clean --cwd /home/me/demo --apply"]);
    expect(await operationsOf(output)).toEqual(["state clean"]);
    expect(lines(output)[0]).toBe("tack state clean · project demo · ✓ success");
    expect(lines(output)).toContain("  selected from the containing root /home/me/demo");
    expect(output).not.toContain("skill review · claude · user");
  });

  it("names machine-wide clean scope and preserves --all in its hint", () => {
    const plan = removalPlan({ _tag: "selected-targets", targets: [demoRoot, userTarget] }, [
      removeOf(review),
      removeOf(evidence("review", userTarget)),
    ]);
    const output = render(
      cleanupEnvelope("state-clean", plan, undefined, {
        selector: { _tag: "all" },
        targets: [demoRoot, userTarget],
      }),
    );
    expect(lines(output)[0]).toBe("tack state clean · all projects and user · ✓ success");
    expect(hintsIn(output)).toContain("tack state clean --all --apply");
  });

  it.effect("applies with per-action outcomes, retained obligations and retry hints", () =>
    Effect.gen(function* () {
      const failing = removeOf(notes);
      const plan = removalPlan({ _tag: "selected-targets", targets: [demoRoot] }, [
        removeOf(review),
        retireOf(stale),
        failing,
        blockedOf(foreign),
      ]);
      const result = removalResult(
        [
          { _tag: "applied", action: removeOf(review) },
          { _tag: "applied", action: retireOf(stale) },
          {
            _tag: "failed",
            action: failing,
            code: "filesystem-failure",
            message: "EACCES: permission denied",
          },
          appliedOutcomeOf(blockedOf(foreign)),
        ],
        {
          pendingRemovals: [
            pendingOf(notes, "clean", {
              _tag: "filesystem-failure",
              message: "EACCES: permission denied",
            }),
            pendingOf(foreign, "clean", {
              _tag: "blocked",
              message: "The destination is an existing directory.",
            }),
          ].sort((a, b) => compareCodeUnits(a.destinationPath, b.destinationPath)),
        },
      );
      const envelope = cleanupEnvelope("state-clean", plan, result, projectSelection);
      expect(envelope.status).toBe("partial");
      // Wide enough that every action row fits on one line, so each reads back whole.
      const output = render(envelope, 120);
      const rows = lines(output);
      expect(rows[0]).toBe("tack state clean · project demo · ! partial");
      expect(statementOf(output)).toBe(
        "Applied: 1 removed, 1 forgotten, 1 failed, 1 skipped, 2 cleanup obligations still pending.",
      );
      expectRow(
        output,
        `✓ applied remove /home/me/demo/.claude/skills/review skill ${sourceRegistrationId}:review · claude`,
      );
      expectRow(
        output,
        `✓ applied forget /home/me/demo/.claude/skills/stale skill ${sourceRegistrationId}:stale · claude`,
      );
      expect(output).toContain("      EACCES: permission denied\n      filesystem-failure\n");
      expect(output).toContain("skipped: The destination is an existing directory.");
      expect(rows).toContain("Pending cleanup");
      expect(output).toContain("last attempt blocked: The destination is an existing directory.");
      expect(output).toContain("removal-failed · /home/me/demo/.claude/skills/notes");
      expect(hintsIn(output)).toEqual(["tack state clean --pending --project demo"]);
      expect(yield* parseHintsIn(output)).toEqual(["state clean"]);
    }),
  );

  it("applies cleanly with no hint", () => {
    const plan = removalPlan({ _tag: "selected-targets", targets: [demoRoot] }, [removeOf(review)]);
    const output = render(
      cleanupEnvelope(
        "state-clean",
        plan,
        removalResult([{ _tag: "applied", action: removeOf(review) }]),
        projectSelection,
      ),
    );
    expect(statementOf(output)).toBe("Applied: 1 removed.");
    expect(hintsIn(output)).toEqual([]);
  });

  it("states there is nothing to remove, with no hint", () => {
    const plan = removalPlan({ _tag: "selected-targets", targets: [demoRoot] }, []);
    const preview = render(cleanupEnvelope("state-clean", plan, undefined, projectSelection));
    expect(statementOf(preview)).toBe("Preview only: nothing was written. Nothing to remove.");
    expect(hintsIn(preview)).toEqual([]);
    const applied = render(
      cleanupEnvelope("state-clean", plan, removalResult([]), projectSelection),
    );
    expect(statementOf(applied)).toBe("Applied. Nothing to remove.");
  });

  it("lists docs links the cleanup removes", () => {
    const docs = mountLink("demo", "/home/me/demo");
    const plan = removalPlan(
      { _tag: "selected-targets", targets: [demoRoot] },
      [removeOf(review)],
      { mountActions: [{ action: "remove", evidence: docs }] },
    );
    const preview = render(cleanupEnvelope("state-clean", plan, undefined, projectSelection));
    expect(lines(preview)).toContain("Docs links");
    expectRow(
      preview,
      `− remove /home/me/demo/docs/guide docs ${sourceRegistrationId}:guide · project demo`,
    );
    expect(preview).toContain("1 docs link to remove");
    const applied = render(
      cleanupEnvelope(
        "state-clean",
        plan,
        removalResult([{ _tag: "applied", action: removeOf(review) }], {
          mountActions: [{ _tag: "applied", action: { action: "remove", evidence: docs } }],
        }),
        projectSelection,
      ),
    );
    expect(applied).toContain("1 docs link removed");
    expectRow(
      applied,
      `✓ applied remove /home/me/demo/docs/guide docs ${sourceRegistrationId}:guide · project demo`,
    );
  });

  it("previews a docs link apply would refuse as a conflict, with no apply hint", () => {
    const plan = removalPlan({ _tag: "selected-targets", targets: [demoRoot] }, [], {
      mountActions: [
        {
          action: "conflict",
          code: "docs-destination-modified",
          evidence: mountLink("demo", "/home/me/demo"),
          message:
            "The recorded destination was changed; ownership does not authorize removing it.",
        },
      ],
    });
    const preview = render(cleanupEnvelope("state-clean", plan, undefined, projectSelection));
    expectRow(
      preview,
      `! conflict /home/me/demo/docs/guide docs ${sourceRegistrationId}:guide · project demo`,
    );
    expect(flat(preview)).toContain(
      "conflict: The recorded destination was changed; ownership does not authorize removing it.",
    );
    expect(statementOf(preview)).toBe("Preview only: nothing was written. 1 docs conflict.");
    expect(hintsIn(preview)).toEqual([]);
  });

  it.effect("renders a failure with its diagnostic and the command it names", () =>
    Effect.gen(function* () {
      const envelope = createPublicEnvelope(
        "state clean",
        outcomeForError(new RemovalProjectNotFoundError({ projectName: "nope" })),
      );
      expect(envelope.status).toBe("failure");
      const output = render(envelope);
      const rows = lines(output);
      expect(rows[0]).toBe("tack state clean · ✗ invalid-configuration");
      expect(output).toContain('Project "nope" is not registered.');
      expect(hintsIn(output)).toEqual(["tack project"]);
      expect(yield* parseHintsIn(output)).toEqual(["project"]);
    }),
  );

  it("keeps the view contract with long and wide-character paths", () => {
    const wideRoot = {
      _tag: "project-root",
      canonicalPath: "/home/me/代码/非常长的项目目录名称/demo-with-a-long-checkout-name",
      projectName: "demo",
    } as const;
    const wide = evidence("review", wideRoot);
    const plan = removalPlan({ _tag: "selected-targets", targets: [wideRoot] }, [
      removeOf(wide),
      blockedOf(evidence("foreign", wideRoot)),
    ]);
    expectViewContract(cleanupEnvelope("state-clean", plan, undefined, projectSelection));
    for (const width of [40, 80, 120]) {
      const output = render(
        cleanupEnvelope("state-clean", plan, undefined, projectSelection),
        width,
      );
      expect(output).toContain("非常长的项目目录名称");
      expect(rowsOf(output).join(" ")).toContain(
        "blocked: The destination is an existing directory.",
      );
    }
    const narrow = render(cleanupEnvelope("state-clean", plan, undefined, projectSelection), 40);
    expect(lines(narrow)).toEqual(
      expect.arrayContaining([
        "  − remove",
        "    /home/me/代码/非常长的项目目录名称/demo-with-a-long-checkout-name/.claude/skills/review",
      ]),
    );
  });
});

// retry

describe("retry", () => {
  it.effect("previews pending obligations of a bare selector and reproduces it", () =>
    Effect.gen(function* () {
      const goneRoot = {
        _tag: "project-root",
        canonicalPath: "/home/me/gone",
        projectName: "gone",
      } as const;
      const pending = evidence("old", goneRoot);
      const plan = removalPlan({ _tag: "maintenance" }, [removeOf(pending)], {
        cause: "clean",
        expectedPendingRemovals: [
          pendingOf(pending, "project-removal", {
            _tag: "blocked",
            message: "The destination is an existing file.",
          }),
        ],
        finalizeProject: true,
      });
      const output = render(cleanupEnvelope("state-clean", plan, undefined, bareSelection));
      const rows = lines(output);
      expect(rows[0]).toBe("tack state clean · project demo · ✓ success");
      expect(statementOf(output)).toBe("Preview only: nothing was written. 1 to remove.");
      expect(rowsOf(output).join(" ")).toContain(
        `skill ${sourceRegistrationId}:old · claude · pending (project-removal)`,
      );
      expect(output).toContain("last attempt blocked: The destination is an existing file.");
      expect(hintsIn(output)).toEqual(["tack state clean --pending --cwd /home/me/demo --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["state clean"]);
    }),
  );

  it.effect("reports a still-blocked application with the same retry command", () =>
    Effect.gen(function* () {
      const plan = removalPlan({ _tag: "retry-targets", targets: [userTarget] }, [
        removeOf(evidence("review", userTarget)),
      ]);
      const failed: RemovalActionOutcome = {
        _tag: "failed",
        action: removeOf(evidence("review", userTarget)),
        code: "filesystem-failure",
        message: "EBUSY",
      };
      const output = render(
        cleanupEnvelope(
          "state-clean",
          plan,
          removalResult([failed], {
            pendingRemovals: [pendingOf(evidence("review", userTarget), "clean")],
          }),
          userSelection,
        ),
      );
      expect(lines(output)[0]).toBe("tack state clean · user · ! partial");
      expect(hintsIn(output)).toEqual(["tack state clean --pending --user"]);
      expect(yield* parseHintsIn(output)).toEqual(["state clean"]);
    }),
  );
});

// reset

describe("reset", () => {
  const managed = [
    removeOf(review),
    removeOf(evidence("review", userTarget, "codex")),
    retireOf(stale),
  ];
  const resetPlan = removalPlan({ _tag: "reset" }, managed, {
    cause: "reset",
    expectedPendingRemovals: [
      pendingOf(stale, "clean", { _tag: "interrupted", message: "Cleanup was interrupted." }),
    ],
  });

  it.effect("lists every managed link and pending removal and states nothing was written", () =>
    Effect.gen(function* () {
      const output = render(cleanupEnvelope("state-reset", resetPlan));
      const rows = lines(output);
      expect(rows[0]).toBe("tack state reset · all managed state · ✓ success");
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 2 to remove, 1 to forget.",
      );
      expect(rows.filter((row) => /^ {2}[−·] (remove|forget)/.test(row)).length).toBe(3);
      expect(rows).toContain("claude → demo · 1 to remove, 1 to forget");
      expect(rows).toContain("codex → user · 1 to remove");
      expect(output).toContain("/home/me/.agents/skills/review");
      expect(rowsOf(output).join(" ")).toContain(
        `skill ${sourceRegistrationId}:stale · claude · project demo · pending (clean)`,
      );
      expect(output).toContain("last attempt interrupted: Cleanup was interrupted.");
      expect(hintsIn(output)).toEqual(["tack state reset --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["state reset"]);
      expect(rowsOf(output).join(" ")).toContain(
        "Scope every managed link, hook entry and retained cleanup obligation, and the generated skills and bundle payload folders",
      );
    }),
  );

  it("states Tack state was deleted after a clean application", () => {
    const output = render(
      cleanupEnvelope("state-reset", resetPlan, {
        ...removalResult([
          { _tag: "applied", action: removeOf(review) },
          { _tag: "applied", action: removeOf(evidence("review", userTarget, "codex")) },
          { _tag: "applied", action: retireOf(stale) },
        ]),
        stateDeleted: true,
      }),
    );
    expect(statementOf(output)).toBe("Applied: 2 removed, 1 forgotten, Tack state deleted.");
    expect(hintsIn(output)).toEqual([]);
  });

  describe("bundle revisions", () => {
    const revision = (digit: string) => ({
      identity: digit.repeat(64),
      path: `/home/me/.tack/bundles/${digit.repeat(64)}`,
    });
    const exclude = {
      address: { kind: "skill", name: "lint", sourceRegistrationId },
      decision: "exclude",
      namespace: { _tag: "project", projectName: "demo" },
    } as const;
    const uses = [
      { _tag: "fixed-application", namespace: { _tag: "user" }, profileName: "ci" },
      { _tag: "include", namespace: { _tag: "user" }, kind: "agent", name: "reviewer" },
      {
        _tag: "profile-layer",
        namespace: { _tag: "project", projectName: "demo" },
        profileName: "dev",
      },
      { _tag: "docs-attachment", projectName: "demo", name: "handbook" },
      { _tag: "link", destinationPath: "/home/me/.claude/skills/lint" },
      { _tag: "pending-removal", destinationPath: "/home/me/.claude/skills/fix" },
      { _tag: "interrupted-change", destinationPath: "/home/me/.claude/skills/plan" },
      { _tag: "hook-entry", settingsPath: "/home/me/.claude/settings.json", hook: "format" },
    ] as const;
    const plan = {
      ...resetPlan,
      bundleRevisions: {
        removed: [
          {
            ...revision("a"),
            sources: [
              { registrationId: sourceRegistrationId, label: "bundle-one" },
              { registrationId: "99999999-9999-4999-8999-999999999999", label: "bundle-two" },
            ],
            excludes: [exclude],
          },
        ],
        kept: [{ ...revision("b"), uses }],
      },
    };

    it("lists each one that goes with what goes with it, and each use that keeps one", () => {
      const output = render(cleanupEnvelope("state-reset", plan));
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 2 to remove, 1 to forget, 1 bundle revision to remove.",
      );
      const text = rowsOf(output).join(" ");
      expect(text).toContain("frees the label bundle-one frees the label bundle-two");
      expect(text).toContain("its exclude goes too: skill lint in project demo");
      // A link of a revision that goes is named by the label, not by the registration ID.
      expect(text).toContain("skill bundle-one:stale · claude");
      expect(text).not.toContain(sourceRegistrationId);
      for (const reason of [
        "the fixed profile ci of the user namespace",
        "the pick of agent reviewer in the user namespace",
        "the enabled profile dev of project demo",
        "the docs handbook attached to project demo",
        "the link at /home/me/.claude/skills/lint",
        "the removal Tack still owes at /home/me/.claude/skills/fix",
        "the interrupted change at /home/me/.claude/skills/plan",
        "the entry of the hook format in /home/me/.claude/settings.json",
      ])
        expect(text).toContain(`stays for ${reason}`);
    });

    it("says what became of each once applied, and asks to run a reset again when one stays", () => {
      const output = render(
        cleanupEnvelope("state-reset", plan, {
          ...removalResult([]),
          bundleRevisions: [
            { _tag: "removed", ...revision("a") },
            { _tag: "failed", ...revision("c"), message: "permission is denied" },
            { _tag: "kept", ...revision("d"), uses: [uses[4]] },
          ],
        }),
      );
      expect(statementOf(output)).toContain(
        "1 bundle revision removed, 2 bundle revisions not removed",
      );
      expect(statementOf(output)).not.toContain("Tack state deleted");
      expect(rowsOf(output).join(" ")).toMatch(/✓ removed .*✗ failed .*! keep /u);
      expect(hintsIn(output)).toEqual(["tack state reset --apply"]);
    });

    it("keeps the view contract", () => {
      expectViewContract(cleanupEnvelope("state-reset", plan));
    });
  });

  describe("reader caches", () => {
    const cache = (name: string) => `/home/me/.tack/cache/reader/${name}-0123456789ab`;
    const plan = {
      ...resetPlan,
      actions: [],
      expectedManagedLinks: [],
      readerCaches: [cache("app"), cache("demo")],
    };

    it("lists each one that goes, and offers the apply when nothing else does", () => {
      const output = render(cleanupEnvelope("state-reset", plan));
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 2 reader caches to remove.",
      );
      expect(rowsOf(output).join(" ")).toContain(`− remove ${cache("app")}`);
      expect(hintsIn(output)).toEqual(["tack state reset --apply"]);
      expectViewContract(cleanupEnvelope("state-reset", plan));
    });

    it("says which one a running reader still holds, and what removes it", () => {
      const output = render(
        cleanupEnvelope("state-reset", plan, {
          ...removalResult([]),
          readerCaches: [
            { _tag: "removed", path: cache("app") },
            { _tag: "in-use", path: cache("demo") },
          ],
        }),
      );
      expect(statementOf(output)).toContain("1 reader cache removed, 1 reader cache in use");
      const text = rowsOf(output).join(" ");
      expect(text).toContain(`✓ removed ${cache("app")}`);
      expect(text).toContain(`! in use ${cache("demo")}`);
      expect(text).toContain("tack docs serve still runs on it, and removes it at its end");
      expect(text).toContain("delete the folder yourself if it is killed first");
    });
  });

  it("keeps the view contract", () => {
    expectViewContract(cleanupEnvelope("state-reset", resetPlan));
    expectViewContract(
      cleanupEnvelope("state-reset", {
        ...resetPlan,
        settingsEntries: [
          {
            settingsPath: "/home/me/.claude/settings.json",
            adapter: "claude",
            target: userTarget,
            actions: [],
            conflicts: [
              {
                _tag: "settings-file-unreadable",
                issue: "not-json",
                hooks: ["format-every-file-the-agent-writes", "review-batches"],
              },
            ],
            skipped: [],
          },
        ],
      }),
    );
  });

  it.effect("keeps the state and hints reset --apply when an action did not settle", () =>
    Effect.gen(function* () {
      const output = render(
        cleanupEnvelope(
          "state-reset",
          resetPlan,
          removalResult(
            [
              { _tag: "applied", action: removeOf(review) },
              {
                _tag: "skipped",
                action: removeOf(evidence("review", userTarget, "codex")),
                reason: "The destination is absolute-link.",
              },
              { _tag: "applied", action: retireOf(stale) },
            ],
            { pendingRemovals: [pendingOf(evidence("review", userTarget, "codex"), "reset")] },
          ),
        ),
      );
      expect(output).not.toContain("Tack state deleted");
      expect(output).toContain("1 cleanup obligation still pending");
      expect(hintsIn(output)).toEqual(["tack state reset --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["state reset"]);
    }),
  );
});

// adapter disable

/** The hooks `fmt` and `guard`, whose settings entries a removal leaves in one file. */
const keptHooks = (settingsPath: string) =>
  ({ settingsPath, adapter: "claude", hooks: ["fmt", "guard"] }) as const;

const adapterPlan = (
  removal: RemovalPlan,
  enabled: AdapterDisablementPlan["expectedEnabledAdapters"] = ["claude", "codex", "cursor"],
): AdapterDisablementPlan =>
  Schema.decodeUnknownSync(AdapterDisablementPlanSchema)({
    adapter: "cursor",
    enabledAdapters: enabled.filter((adapter) => adapter !== "cursor"),
    expectedEnabledAdapters: enabled,
    kind: "adapter-disablement-plan",
    removal,
    version: 1,
  });

const adapterResult = (removal: RemovalResult): AdapterDisablementResult =>
  Schema.decodeUnknownSync(AdapterDisablementResultSchema)({
    adapter: "cursor",
    enabledAdapters: ["claude", "codex"],
    kind: "adapter-disablement-application",
    removal,
    version: 1,
  });

const adapterEnvelope = (plan: AdapterDisablementPlan, applied?: AdapterDisablementResult) =>
  createPublicEnvelope(
    "adapter disable",
    removalOutcome(
      { plan, ...(applied === undefined ? {} : { applied }) },
      { planned: [plan.removal], applied: applied === undefined ? undefined : [applied.removal] },
    ),
  );

describe("adapter disable", () => {
  const cursorLink = evidence("review", demoRoot, "cursor");
  const removal = removalPlan({ _tag: "adapter", adapter: "cursor" }, [removeOf(cursorLink)], {
    cause: "adapter-disable",
  });

  it.effect("previews the setting change and the cleanup", () =>
    Effect.gen(function* () {
      const output = render(adapterEnvelope(adapterPlan(removal)));
      const rows = lines(output);
      expect(rows[0]).toBe("tack adapter disable · adapter cursor · ✓ success");
      expect(statementOf(output)).toBe("Preview only: nothing was written. 1 to remove.");
      expect(rows).toContain("Enabled adapters  claude, codex, cursor → claude, codex");
      expectRow(
        output,
        `− remove demo:.cursor/skills/review skill ${sourceRegistrationId}:review · cursor`,
      );
      expect(hintsIn(output)).toEqual(["tack adapter disable cursor --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["adapter disable"]);
    }),
  );

  it("says when the adapter is not enabled and there is nothing to remove", () => {
    const empty = removalPlan({ _tag: "adapter", adapter: "cursor" }, [], {
      cause: "adapter-disable",
    });
    const output = render(adapterEnvelope(adapterPlan(empty, ["claude"])));
    expect(lines(output)).toContain("Enabled adapters  claude (cursor is not enabled)");
    expect(statementOf(output)).toBe("Preview only: nothing was written. Nothing to remove.");
    expect(hintsIn(output)).toEqual([]);
    expect(lines(render(adapterEnvelope(adapterPlan(empty, []))))).toContain(
      "Enabled adapters  none (cursor is not enabled)",
    );
  });

  it.effect("applies partially, retaining the obligation with a retry hint", () =>
    Effect.gen(function* () {
      const result = removalResult(
        [
          {
            _tag: "failed",
            action: removeOf(cursorLink),
            code: "filesystem-failure",
            message: "EIO: i/o error",
          },
        ],
        {
          pendingRemovals: [
            pendingOf(cursorLink, "adapter-disable", {
              _tag: "filesystem-failure",
              message: "EIO: i/o error",
            }),
          ],
        },
      );
      const envelope = adapterEnvelope(adapterPlan(removal), adapterResult(result));
      expect(envelope.status).toBe("partial");
      const output = render(envelope);
      expect(lines(output)).toContain("Enabled adapters  now claude, codex");
      expect(statementOf(output)).toBe("Applied: 1 failed, 1 cleanup obligation still pending.");
      expect(output).toContain("      EIO: i/o error\n      filesystem-failure\n");
      // The pending row names the link as its action row does.
      expectRow(
        output,
        `! pending demo:.cursor/skills/review skill ${sourceRegistrationId}:review · cursor · adapter-disable`,
      );
      // The warning below the rows is the diagnostic's own text, which names the full path.
      expect(output.split("\nWarnings\n")[0]).not.toContain("/home/me/demo/");
      expect(hintsIn(output)).toEqual(["tack state clean --pending --project demo"]);
      expect(yield* parseHintsIn(output)).toEqual(["state clean"]);
      expectViewContract(envelope, { views });
    }),
  );

  it("keeps the view contract", () => {
    expectViewContract(adapterEnvelope(adapterPlan(removal)), { views });
  });

  it.each([
    { targets: "one target", others: [] },
    { targets: "several targets", others: [removeOf(evidence("u1", userTarget, "cursor"))] },
  ])("names a link by its target and place in a plan of $targets", ({ others }) => {
    const plan = removalPlan(
      { _tag: "adapter", adapter: "cursor" },
      [removeOf(cursorLink), ...others].sort((left, right) =>
        compareCodeUnits(left.destinationPath, right.destinationPath),
      ),
      { cause: "adapter-disable" },
    );
    const output = flat(renderView(adapterEnvelope(adapterPlan(plan)), { views, width: 160 }));
    expect(output).toContain("− remove demo:.cursor/skills/review ");
    expect(output).not.toContain("/home/me/demo/");
  });

  it("names the hooks whose settings entries stay running, and what removes them", () => {
    const plan = Schema.decodeUnknownSync(AdapterDisablementPlanSchema)({
      ...adapterPlan(removal),
      hookEntriesKept: [keptHooks("/home/me/.cursor/hooks.json")],
    });
    for (const output of [
      render(adapterEnvelope(plan)),
      render(
        adapterEnvelope(
          plan,
          adapterResult(removalResult([appliedOutcomeOf(removeOf(cursorLink))])),
        ),
      ),
    ]) {
      expect(flat(output)).toContain(
        "Hook entries stay in /home/me/.cursor/hooks.json and keep running: fmt, guard. They stay until cursor is enabled again and synced, until `tack state clean --all --apply` takes them out with every managed link, or until you remove them by hand.",
      );
    }
    expectViewContract(adapterEnvelope(plan), { views });
  });

  // The user target and project demo through two roots: 2 + 6 + 6 = 14 actions, over the cap.
  const demoWorktree = {
    _tag: "project-root",
    canonicalPath: "/home/me/demo-fix",
    projectName: "demo",
  } as const;
  const skillNames = ["a1", "a2", "a3", "a4", "a5", "a6"];
  const wideActions = [
    ...["u1", "u2"].map((name) => removeOf(evidence(name, userTarget, "cursor"))),
    ...skillNames.map((name) => removeOf(evidence(name, demoRoot, "cursor"))),
    ...skillNames.map((name) => removeOf(evidence(name, demoWorktree, "cursor"))),
  ];
  const wide = removalPlan({ _tag: "adapter", adapter: "cursor" }, wideActions, {
    cause: "adapter-disable",
  });
  const actionRowsOf = (output: string) =>
    rowsOf(output).filter((row) => /^[−·!✓✗] (remove|forget|blocked|applied|failed)/.test(row));

  it("states the scope and sums the removals per target in the words of sync", () => {
    const output = render(adapterEnvelope(adapterPlan(wide)));
    const rows = lines(output);
    expect(rows).toContain("Scope  every project and the user target");
    expect(rows).toContain("cursor → user · 2 to remove");
    expect(rows).toContain("cursor → demo (2 roots) · 12 to remove");
    expect(rows.indexOf("cursor → user · 2 to remove")).toBeLessThan(rows.indexOf("Actions"));
  });

  it("names a link by its path where its project has several roots", () => {
    const result = adapterResult(removalResult(wideActions.map(appliedOutcomeOf)));
    const resource = (name: string) => `skill ${sourceRegistrationId}:${name} · cursor`;
    for (const [lead, applied] of [
      ["− remove", undefined],
      ["✓ applied remove", result],
    ] as const) {
      const output = flat(
        renderView(adapterEnvelope(adapterPlan(wide), applied), {
          details: true,
          views,
          width: 160,
        }),
      );
      expect(output).toContain(
        `${lead} user:.cursor/skills/u1 ${resource("u1")} ${lead} user:.cursor/skills/u2`,
      );
      expect(output).toContain(
        `${lead} /home/me/demo-fix/.cursor/skills/a1 ${resource("a1")} · project demo`,
      );
    }
  });

  it("lists the first 10 actions, the rest only with --details", () => {
    const output = render(adapterEnvelope(adapterPlan(wide)));
    expect(actionRowsOf(output)).toHaveLength(10);
    expect(lines(output)).toContain("  4 more; use --details");
    const detailed = renderView(adapterEnvelope(adapterPlan(wide)), { details: true, views });
    expect(actionRowsOf(detailed)).toHaveLength(14);
    expect(detailed).not.toContain("more; use --details");
  });

  it("lists actions that need attention before the cap hides them", () => {
    const withBlocked = removalPlan(
      { _tag: "adapter", adapter: "cursor" },
      [...wideActions, blockedOf(evidence("zz", demoRoot, "cursor"))],
      { cause: "adapter-disable" },
    );
    const output = render(adapterEnvelope(adapterPlan(withBlocked)));
    expect(actionRowsOf(output)[0]).toMatch(/^! blocked/);
    expect(lines(output)).toContain("cursor → demo (2 roots) · 12 to remove, 1 blocked");
  });

  it.effect("names status for every target after a successful apply, in text and JSON", () =>
    Effect.gen(function* () {
      const envelope = adapterEnvelope(
        adapterPlan(wide),
        adapterResult(removalResult(wideActions.map(appliedOutcomeOf))),
      );
      const output = render(envelope);
      expect(lines(output)).toContain("cursor → user · 2 removed");
      expect(lines(output)).toContain("cursor → demo (2 roots) · 12 removed");
      expect(hintsIn(output)).toEqual(["tack status --all"]);
      expect(yield* parseHintsIn(output)).toEqual(["status"]);
      expect(nextCommandsOf(envelope, plainStyle, views)).toEqual(["tack status --all"]);
    }),
  );

  it("keeps the view contract with many targets, capped and detailed", () => {
    expectViewContract(adapterEnvelope(adapterPlan(wide)), { views });
    expectViewContract(adapterEnvelope(adapterPlan(wide)), { details: true, views });
  });

  // Cursor and OpenCode read `.agents/skills`, so disabling Codex keeps its links there.
  const keptBy = ["cursor", "opencode"] as const;
  const codexKeeps = Schema.decodeUnknownSync(AdapterDisablementPlanSchema)({
    adapter: "codex",
    enabledAdapters: ["cursor", "opencode"],
    expectedEnabledAdapters: ["codex", "cursor", "opencode"],
    kept: [
      { evidence: evidence("lint", demoRoot, "codex"), keptBy },
      { evidence: evidence("review", demoRoot, "codex"), keptBy },
      { evidence: evidence("review", userTarget, "codex"), keptBy },
    ],
    kind: "adapter-disablement-plan",
    removal: removalPlan({ _tag: "adapter", adapter: "codex" }, [], { cause: "adapter-disable" }),
    version: 1,
  });

  it("says why the last reader's disable removes another adapter's links, not that all go", () => {
    const codexLink = evidence("review", demoRoot, "codex");
    const plan = adapterPlan(
      removalPlan(
        { _tag: "adapter", adapter: "cursor" },
        [removeOf(codexLink), removeOf(cursorLink)].sort((left, right) =>
          compareCodeUnits(left.destinationPath, right.destinationPath),
        ),
        { cause: "adapter-disable" },
      ),
      ["claude", "cursor"],
    );
    const output = render(adapterEnvelope(plan));
    expect(flat(output)).toContain(
      "The links of codex that no other enabled adapter's agent harness reads go too.",
    );
    expect(flat(render(adapterEnvelope(adapterPlan(removal))))).not.toContain("go too");
  });

  it.effect("names the links a disable keeps and the adapters whose harness reads them", () =>
    Effect.gen(function* () {
      const output = render(adapterEnvelope(codexKeeps));
      const rows = lines(output);
      expect(statementOf(output)).toBe("Preview only: nothing was written. 3 to keep.");
      expect(rows).toContain("Kept");
      expect(rows).toContain("codex → user · 1 to keep, read by cursor, opencode");
      expect(rows).toContain("codex → demo · 2 to keep, read by cursor, opencode");
      expect(rows.indexOf("codex → user · 1 to keep, read by cursor, opencode")).toBeLessThan(
        rows.indexOf("codex → demo · 2 to keep, read by cursor, opencode"),
      );
      expect(hintsIn(output)).toEqual(["tack adapter disable codex --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["adapter disable"]);
      expectViewContract(adapterEnvelope(codexKeeps), { views });

      const applied = render(
        adapterEnvelope(codexKeeps, {
          ...adapterResult(removalResult([])),
          adapter: "codex",
          enabledAdapters: codexKeeps.enabledAdapters,
        }),
      );
      expect(statementOf(applied)).toBe("Applied: 3 kept.");
      expect(lines(applied)).toContain("codex → demo · 2 kept, read by cursor, opencode");
    }),
  );

  it("counts a link an earlier disable kept as still kept, never among what this one does", () => {
    const later = Schema.decodeUnknownSync(AdapterDisablementPlanSchema)({
      ...adapterPlan(removal, ["cursor", "opencode"]),
      kept: [{ evidence: evidence("lint", demoRoot, "codex"), keptBy: ["opencode"] }],
    });
    const preview = render(adapterEnvelope(later));
    expect(statementOf(preview)).toBe("Preview only: nothing was written. 1 to remove.");
    expect(lines(preview)).toContain("codex → demo · 1 still kept, read by opencode");
    const applied = render(
      adapterEnvelope(
        later,
        adapterResult(removalResult([appliedOutcomeOf(removeOf(cursorLink))])),
      ),
    );
    expect(statementOf(applied)).toBe("Applied: 1 removed.");
    expect(lines(applied)).toContain("codex → demo · 1 still kept, read by opencode");
    expectViewContract(adapterEnvelope(later), { views });

    // Codex is off already: disabling it again changes nothing, and still says what is kept.
    const repeated = adapterEnvelope(
      Schema.decodeUnknownSync(AdapterDisablementPlanSchema)({
        ...codexKeeps,
        expectedEnabledAdapters: codexKeeps.enabledAdapters,
      }),
    );
    expectViewContract(repeated, { views });
    const again = render(repeated);
    expect(statementOf(again)).toBe("Preview only: nothing was written. Nothing to remove.");
    expect(lines(again)).toContain("codex → demo · 2 still kept, read by cursor, opencode");
    expect(hintsIn(again)).toEqual([]);
  });
});

// source remove, project remove

const reviewAddress = { kind: "skill", name: "review", sourceRegistrationId } as const;
const projectPick = {
  address: reviewAddress,
  decision: "include",
  namespace: { _tag: "project", projectName: "demo" },
} as const;
const guideAttachment = {
  projectName: "demo",
  sourceRegistrationId,
  name: "guide",
  writingDefault: true,
} as const;
const notesAttachment = { projectName: "demo", sourceRegistrationId, name: "notes" } as const;

/** The envelope a registration removal route produces, built by the production outcome builder. */
const registrationEnvelope = (
  command: "source remove" | "project remove",
  plan: { readonly removal: RemovalPlan },
  applied?: { readonly removal: RemovalResult },
) =>
  createPublicEnvelope(
    command,
    removalOutcome(
      { plan, ...(applied === undefined ? {} : { applied }) },
      { planned: [plan.removal], applied: applied === undefined ? undefined : [applied.removal] },
    ),
  );

describe("source remove", () => {
  const sourceScope = { _tag: "source", sourceRegistrationId } as const;
  const sourcePlan = (
    actions: ReadonlyArray<RemovalAction>,
    extra: Partial<SourceRemovalPlan> = {},
  ): SourceRemovalPlan =>
    Schema.decodeUnknownSync(SourceRemovalPlanSchema)({
      kind: "source-removal-plan",
      version: 1,
      source: { id: sourceRegistrationId, canonicalPath: "/home/me/sources/brain", label: "brain" },
      removal: removalPlan(sourceScope, actions),
      picks: [{ ...projectPick, namespace: { _tag: "user" } }, projectPick],
      docsAttachments: [guideAttachment],
      profileLayers: [],
      profileApplications: [
        {
          namespace: { _tag: "project", projectName: "demo" },
          profileName: "ci",
          sourceRegistrationId,
          outcome: "dropped",
          members: [reviewAddress],
        },
        {
          namespace: { _tag: "user" },
          profileName: "kit",
          sourceRegistrationId: "00000000-0000-4000-8000-000000000002",
          outcome: "unresolved",
          members: [reviewAddress],
        },
      ],
      dependants: [
        {
          sourceRegistrationId: "00000000-0000-4000-8000-000000000002",
          label: "tools",
          reason: "depends-on",
        },
        { sourceRegistrationId: "00000000-0000-4000-8000-000000000003", reason: "bundle-binding" },
      ],
      ...extra,
    });

  it.effect("previews the cleanup, the intent it deletes and what it leaves dangling", () =>
    Effect.gen(function* () {
      const output = render(registrationEnvelope("source remove", sourcePlan([removeOf(review)])));
      expect(lines(output)[0]).toBe("tack source remove · source brain · ✓ success");
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 1 to remove, 2 picks to delete, 1 docs attachment to detach, 1 source registration to remove. Add --apply to remove the source.",
      );
      expectRow(output, "Source brain /home/me/sources/brain");
      expectRow(output, "user skill review include");
      expectRow(output, "project demo skill review include");
      expectRow(output, "project demo guide writing default");
      expectRow(
        output,
        "− drop project demo ci returns to daily selection on its next sync, which can deliver other resources",
      );
      expectRow(output, "! keep user kit members that no longer resolve: review");
      expectRow(
        output,
        "! tools declares this source in depends-on its resources that require a resource of this source become blocked",
      );
      expectRow(
        output,
        "! 00000000-0000-4000-8000-000000000003 binds this source in its bundle it becomes unhealthy",
      );
      expect(hintsIn(output)).toEqual(["tack source remove brain --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["source remove"]);
    }),
  );

  it("names a source without a label by its registration ID", () => {
    const plan = sourcePlan([], {
      source: { id: sourceRegistrationId, canonicalPath: "/home/me/sources/gone" },
      picks: [],
      docsAttachments: [],
      profileLayers: [],
      profileApplications: [],
      dependants: [],
    });
    const output = render(registrationEnvelope("source remove", plan));
    expect(lines(output)[0]).toBe(
      `tack source remove · source ${sourceRegistrationId} · ✓ success`,
    );
    expect(statementOf(output)).toBe(
      "Preview only: nothing was written. 1 source registration to remove. Add --apply to remove the source.",
    );
    expect(hintsIn(output)).toEqual([`tack source remove ${sourceRegistrationId} --apply`]);
  });

  it.effect("applies with a blocked link left pending and names the retry", () =>
    Effect.gen(function* () {
      const plan = sourcePlan([blockedOf(foreign)]);
      const applied = Schema.decodeUnknownSync(SourceRemovalResultSchema)({
        kind: "source-removal-application",
        version: 1,
        source: plan.source,
        removal: removalResult([appliedOutcomeOf(blockedOf(foreign))], {
          pendingRemovals: [
            pendingOf(foreign, "clean", { _tag: "blocked", message: "in the way" }),
          ],
        }),
      });
      const envelope = registrationEnvelope("source remove", plan, applied);
      expect(envelope.status).toBe("partial");
      const output = render(envelope);
      expect(statementOf(output)).toContain(
        "2 picks deleted, 1 docs attachment detached, 1 source registration removed.",
      );
      expect(hintsIn(output)).toEqual(["tack state clean --pending --project demo"]);
      expect(yield* parseHintsIn(output)).toEqual(["state clean"]);
    }),
  );

  it("keeps the view contract", () => {
    expectViewContract(registrationEnvelope("source remove", sourcePlan([removeOf(review)])));
  });

  it("names the hooks whose settings entries stay until a sync of every target", () => {
    const plan = sourcePlan([], { hookEntriesKept: [keptHooks("/home/me/.claude/settings.json")] });
    const preview = render(registrationEnvelope("source remove", plan));
    expect(flat(preview)).toContain(
      "Hook entries stay in /home/me/.claude/settings.json and keep running: fmt, guard. The next `tack sync --all --apply` removes those that no other picked hook needs, once the source is removed.",
    );
    expect(hintsIn(preview)).toEqual(["tack source remove brain --apply"]);
    const applied = Schema.decodeUnknownSync(SourceRemovalResultSchema)({
      kind: "source-removal-application",
      version: 1,
      source: plan.source,
      removal: removalResult([]),
    });
    const output = render(registrationEnvelope("source remove", plan, applied));
    expect(flat(output)).toContain(
      "Hook entries stay in /home/me/.claude/settings.json and keep running: fmt, guard. The next `tack sync --all --apply` removes those that no other picked hook needs.",
    );
    expect(hintsIn(output)).toEqual(["tack sync --all --apply"]);
  });

  it("says that the user's resources skill lists a source when the plan says so, until the next user sync", () => {
    const plan = sourcePlan([removeOf(evidence("u1", userTarget, "codex"))], {
      profileApplications: [],
      dependants: [],
      listedForUser: true,
    });
    const line =
      "The skill tack-user-resources still lists this source until the next `tack sync --user --apply` rewrites it.";
    expect(flat(render(registrationEnvelope("source remove", plan)))).toContain(line);
    const applied = Schema.decodeUnknownSync(SourceRemovalResultSchema)({
      kind: "source-removal-application",
      version: 1,
      source: plan.source,
      removal: removalResult([appliedOutcomeOf(removeOf(evidence("u1", userTarget, "codex")))]),
    });
    const output = render(registrationEnvelope("source remove", plan, applied));
    expect(flat(output)).toContain(line);
    expect(hintsIn(output)).toEqual(["tack sync --user --apply"]);
    // A plan that does not say so, such as of a source linked for the user while that skill is
    // excluded or not linked, has no such line.
    expect(
      flat(
        render(
          registrationEnvelope(
            "source remove",
            sourcePlan([removeOf(evidence("u1", userTarget, "codex"))]),
          ),
        ),
      ),
    ).not.toContain("tack-user-resources");
  });

  it("keeps the exclude of a guidance skill whose source Tack cannot tell, and says so", () => {
    const plan = sourcePlan([], {
      excludesKept: [
        {
          namespace: { _tag: "project", projectName: "demo" },
          address: generatedSkillAddress("lost-guidance-tk"),
          decision: "exclude",
        },
      ],
    });
    expect(flat(render(registrationEnvelope("source remove", plan)))).toContain(
      "The exclude of lost-guidance-tk in project demo stays: Tack cannot tell whether it is this source's guidance skill.",
    );
  });

  it("states the scope, sums each target and caps the actions unless --details", () => {
    const names = Array.from({ length: 11 }, (_, index) => `s${index}`);
    const plan = sourcePlan([
      ...names.map((name) => removeOf(evidence(name))),
      removeOf(evidence("u1", userTarget, "codex")),
    ]);
    const output = render(registrationEnvelope("source remove", plan));
    const rows = lines(output);
    expect(rows).toContain("Scope  every project and the user target");
    expect(rows).toContain("claude → demo · 11 to remove");
    expect(rows).toContain("codex → user · 1 to remove");
    expect(rows).toContain("  2 more; use --details");
    expect(output).not.toContain("/home/me/demo/.claude/skills/s9");
    const detailed = renderView(registrationEnvelope("source remove", plan), { details: true });
    expect(detailed).not.toContain("more; use --details");
    expect(detailed).toContain("/home/me/demo/.claude/skills/s9");
  });

  it.each([
    { targets: "one target", others: [] },
    { targets: "several targets", others: [removeOf(evidence("u1", userTarget, "codex"))] },
  ])("names a link by its path in a plan of $targets", ({ others }) => {
    const plan = sourcePlan([removeOf(review), ...others]);
    const output = flat(
      renderView(registrationEnvelope("source remove", plan), { views, width: 160 }),
    );
    expect(output).toContain("− remove /home/me/demo/.claude/skills/review ");
    expect(output).not.toContain("demo:.claude");
  });
});

describe("project remove", () => {
  const projectScope = { _tag: "project", projectName: "demo" } as const;
  const projectPlan = (
    actions: ReadonlyArray<RemovalAction>,
    extra: Partial<ProjectRemovalPlan> = {},
  ): ProjectRemovalPlan =>
    Schema.decodeUnknownSync(ProjectRemovalPlanSchema)({
      kind: "project-removal-plan",
      version: 1,
      project: "demo",
      removal: removalPlan(projectScope, actions, {
        cause: "project-removal",
        finalizeProject: true,
      }),
      picks: [projectPick],
      docsAttachments: [notesAttachment],
      profileLayers: [],
      profileApplication: {
        namespace: { _tag: "project", projectName: "demo" },
        profileName: "ci",
        sourceRegistrationId,
      },
      ...extra,
    });

  it.effect("previews the cleanup and the project's intent", () =>
    Effect.gen(function* () {
      const output = render(
        registrationEnvelope("project remove", projectPlan([removeOf(review)])),
      );
      expect(lines(output)[0]).toBe("tack project remove · project demo · ✓ success");
      expect(lines(output)).toContain("Scope  every root of project demo");
      expect(lines(output)).toContain("claude → demo · 1 to remove");
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 1 to remove, 1 pick to delete, 1 docs attachment to detach.",
      );
      expectRow(output, "project demo skill review include");
      expect(rowsOf(output)).toContain("project demo notes");
      expectRow(output, "Fixed profile application ci, dropped");
      expect(output).toContain(
        "Registration of 1 project demo is removed once all its cleanup settles.",
      );
      expect(hintsIn(output)).toEqual(["tack project remove demo --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["project remove"]);
    }),
  );

  it("says when the project holds nothing but its registration", () => {
    const plan = projectPlan([], { picks: [], docsAttachments: [], profileLayers: [] });
    const { profileApplication: _dropped, ...withoutApplication } = plan;
    const output = render(registrationEnvelope("project remove", withoutApplication));
    expect(statementOf(output)).toBe(
      "Preview only: nothing was written. The project holds no links, picks or docs attachments.",
    );
  });

  it("keeps a blocked project and names the second apply", () => {
    const plan = projectPlan([blockedOf(foreign)]);
    const applied = Schema.decodeUnknownSync(ProjectRemovalResultSchema)({
      kind: "project-removal-application",
      version: 1,
      project: "demo",
      removal: removalResult([appliedOutcomeOf(blockedOf(foreign))], {
        pendingRemovals: [
          pendingOf(foreign, "project-removal", { _tag: "blocked", message: "in the way" }),
        ],
      }),
    });
    const output = render(registrationEnvelope("project remove", plan, applied));
    expect(statementOf(output)).toContain("project kept until its cleanup settles.");
    expect(hintsIn(output)).toEqual(["tack project remove demo --apply"]);
    const finished = Schema.decodeUnknownSync(ProjectRemovalResultSchema)({
      ...applied,
      removal: removalResult([], { finalizedProject: true }),
    });
    const done = render(registrationEnvelope("project remove", projectPlan([]), finished));
    expect(statementOf(done)).toBe(
      "Applied: 1 project registration removed, 1 pick deleted, 1 docs attachment detached.",
    );
    expect(hintsIn(done)).toEqual([]);
  });

  it("keeps the view contract", () => {
    expectViewContract(registrationEnvelope("project remove", projectPlan([removeOf(review)])));
  });

  it("names the hooks whose settings entries stay until the project is registered again", () => {
    const plan = projectPlan([], {
      hookEntriesKept: [keptHooks("/home/me/demo/.claude/settings.local.json")],
    });
    expect(flat(render(registrationEnvelope("project remove", plan)))).toContain(
      "Hook entries stay in /home/me/demo/.claude/settings.local.json and keep running: fmt, guard. They stay until project demo is registered again, until `tack state clean --all --apply` takes them out with every managed link, or until you remove them by hand.",
    );
  });

  it("names the user's sync for the entries in the user's own file, and not the project", () => {
    const own = { ...keptHooks("/home/me/.codex/hooks.json"), sharedFile: "user-file" } as const;
    const leaves =
      "Hook entries stay in /home/me/.codex/hooks.json and keep running: fmt, guard. They stay until `tack sync --user --apply` or `tack sync --all --apply` takes them out, except those of a hook you also picked for yourself.";
    const alone = flat(
      render(registrationEnvelope("project remove", projectPlan([], { hookEntriesKept: [own] }))),
    );
    expect(alone).toContain(leaves);
    expect(alone).not.toContain("is registered again");
    const both = flat(
      render(
        registrationEnvelope(
          "project remove",
          projectPlan([], {
            hookEntriesKept: [keptHooks("/home/me/demo/.claude/settings.local.json"), own],
          }),
        ),
      ),
    );
    expect(both).toContain("They stay until project demo is registered again");
    expect(both).toContain(leaves);
  });
});

// sync

const mountLink = (projectName: string, root: string, name = "guide"): ReportedMountLink => {
  const destinationPath = `${root}/docs/${name}`;
  const sourceDirectoryPath = `/home/me/sources/docs/${name}`;
  return {
    owner: "docs" as const,
    destinationPath,
    projectName,
    relativeTarget: posix.relative(posix.dirname(destinationPath), sourceDirectoryPath),
    resource: { kind: "docs" as const, name, sourceRegistrationId },
    root,
    sourceDirectoryPath,
  };
};

const docsReport = (
  actions: ReadonlyArray<MountAction>,
  issues: ReadonlyArray<{
    code: string;
    message: string;
    subject: { resource: MountLink["resource"] };
  }> = [],
) =>
  Schema.decodeUnknownSync(MountPlanSchema)({
    actions,
    complete: issues.length === 0 && actions.every(({ action }) => action !== "conflict"),
    issues,
    kind: "mount-plan",
    owner: "docs",
  });

/** A docs-only sync outcome over one project's docs plan, and its application when given. */
const docsSync = (plan: ReturnType<typeof docsReport>, application?: MountApplication) =>
  syncOutcome(
    {
      plan: { mounts: [plan], pendingRemovals: [], generatedSkills: [], settingsEntries: [] },
      ...(application === undefined
        ? {}
        : {
            applied: {
              resources: undefined,
              mounts: [application],
              pendingRemovals: [],
              settingsEntries: [],
            },
          }),
    },
    undefined,
  );

const docsEnvelope = (plan: ReturnType<typeof docsReport>, applied?: ReadonlyArray<MountOutcome>) =>
  createPublicEnvelope(
    "sync",
    docsSync(
      plan,
      applied === undefined
        ? undefined
        : Schema.decodeUnknownSync(MountApplicationSchema)({
            actions: applied,
            complete:
              applied.every((entry) => entry._tag === "applied") && plan.issues.length === 0,
            issues: plan.issues,
            kind: "mount-application",
            owner: "docs",
          }),
    ),
  );

describe("sync", () => {
  const create = mountLink("demo", "/home/me/demo", "guide");
  const remove = mountLink("demo", "/home/me/demo", "old");
  const keep = mountLink("demo", "/home/me/demo", "keep");
  const conflict = mountLink("demo", "/home/me/demo", "mine");
  const plan = docsReport(
    [
      { action: "create", evidence: create },
      { action: "remove", evidence: remove },
      { action: "keep", evidence: keep },
      {
        action: "conflict",
        evidence: conflict,
        code: "docs-destination-occupied",
        message:
          "Existing entries are not adopted or overwritten. Move the conflicting entry, then reconcile again.",
      },
    ],
    [
      {
        code: "docs-resource-unavailable",
        message: "gone/shared/lost is unavailable; its existing links are retained.",
        subject: { resource: create.resource },
      },
    ],
  );

  it.effect("previews each docs action, the issues and the apply command", () =>
    Effect.gen(function* () {
      const envelope = docsEnvelope(plan);
      expect(envelope.status).toBe("partial");
      const output = render(envelope);
      const rows = lines(output);
      expect(rows[0]).toBe("tack sync · project demo · ! partial");
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 1 docs link to create, 1 docs link to remove, 1 docs link unchanged, 1 docs conflict.",
      );
      expectRow(
        output,
        `+ create /home/me/demo/docs/guide docs ${sourceRegistrationId}:guide · project demo`,
      );
      expectRow(
        output,
        `− remove /home/me/demo/docs/old docs ${sourceRegistrationId}:old · project demo`,
      );
      expectRow(
        output,
        `· keep /home/me/demo/docs/keep docs ${sourceRegistrationId}:keep · project demo`,
      );
      expect(output).toContain("conflict: Existing entries are not adopted or overwritten.");
      expect(rows).toContain("Issues");
      expect(output).toContain("docs-resource-unavailable");
      expect(output).toContain("docs-resource-unavailable");
      // The preview planned docs only, so the apply command must not widen it to harness links.
      expect(hintsIn(output)).toEqual(["tack sync --project demo --no-adapters --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["sync"]);
    }),
  );

  it.effect("applies with outcomes, a failed change and a re-preview hint", () =>
    Effect.gen(function* () {
      const applied: ReadonlyArray<MountOutcome> = [
        { _tag: "applied", action: plan.actions[0]! },
        {
          _tag: "failed",
          action: plan.actions[1]!,
          code: "docs-destination-changed",
          message: "The destination changed after planning; retry reconciliation.",
        },
        { _tag: "applied", action: plan.actions[2]! },
        {
          _tag: "blocked",
          action: plan.actions[3]!,
          code: "docs-destination-occupied",
          message:
            "Existing entries are not adopted or overwritten. Move the conflicting entry, then reconcile again.",
        },
      ];
      const output = render(docsEnvelope(plan, applied));
      expect(statementOf(output)).toBe(
        "Applied: 1 docs link created, 1 docs link unchanged, 1 docs link failed, 1 docs link skipped (conflict).",
      );
      expectRow(
        output,
        `✓ applied create /home/me/demo/docs/guide docs ${sourceRegistrationId}:guide · project demo`,
      );
      expect(output).toContain(
        "failed: The destination changed after planning; retry reconciliation.",
      );
      expect(output).toContain("skipped: Existing entries are not adopted or overwritten.");
      expect(hintsIn(output)).toEqual(["tack sync --project demo --no-adapters"]);
      expect(yield* parseHintsIn(output)).toEqual(["sync"]);
    }),
  );

  it("reports each planned docs conflict under its own reason code in preview and apply", () => {
    const modified = mountLink("demo", "/home/me/demo", "edited");
    const conflicts: ReadonlyArray<MountAction> = [
      plan.actions[3]!,
      {
        action: "conflict",
        evidence: modified,
        code: "docs-destination-modified",
        message: "The recorded destination was changed; ownership does not authorize removing it.",
      },
    ];
    const conflictPlan = docsReport(conflicts);
    const previewed = docsSync(conflictPlan);
    expect(previewed.diagnostics.map(({ code }) => code)).toEqual([
      "docs-destination-occupied",
      "docs-destination-modified",
    ]);
    const applied = docsSync(
      conflictPlan,
      Schema.decodeUnknownSync(MountApplicationSchema)({
        actions: conflicts.flatMap((action) =>
          action.action === "conflict"
            ? [{ _tag: "blocked", action, code: action.code, message: action.message }]
            : [],
        ),
        complete: false,
        issues: [],
        kind: "mount-application",
        owner: "docs",
      }),
    );
    expect(applied.diagnostics.map(({ code }) => code)).toEqual([
      "docs-destination-occupied",
      "docs-destination-modified",
    ]);
  });

  it("reports actions the application never attempted", () => {
    const applied: ReadonlyArray<MountOutcome> = [
      { _tag: "applied", action: plan.actions[0]! },
      { _tag: "skipped", action: plan.actions[1]!, reason: "recovery-pending" },
      { _tag: "skipped", action: plan.actions[2]!, reason: "recovery-pending" },
      { _tag: "skipped", action: plan.actions[3]!, reason: "recovery-pending" },
    ];
    const output = render(docsEnvelope(plan, applied));
    expect(statementOf(output)).toContain("3 docs links not attempted");
    expect(output).toContain("skipped: the application stopped before this action");
  });

  it("states there is nothing to reconcile, with no hint", () => {
    const output = render(docsEnvelope(docsReport([])));
    expect(lines(output)[0]).toBe("tack sync · ✓ success");
    expect(statementOf(output)).toBe(
      "Preview only: nothing was written. There are no docs links to reconcile.",
    );
    expect(hintsIn(output)).toEqual([]);
  });

  it("keeps the view contract", () => {
    expectViewContract(docsEnvelope(plan));
  });

  /** A sync over the captured harness-link plan of project demo and the given docs plans. */
  const combined = (
    docs: ReadonlyArray<ReturnType<typeof docsReport>>,
    applied?: ReadonlyArray<ReadonlyArray<MountOutcome>>,
  ) => {
    const captured = humanFixture("plan-before");
    return envelopeOf({
      command: "sync",
      plan: { kind: "sync-plan", resources: captured.plan, mounts: docs },
      ...(applied === undefined
        ? {}
        : {
            applied: {
              kind: "sync-application",
              resources: humanFixture("reconcile-apply").applied,
              mounts: applied.map((actions) => ({
                actions,
                complete: true,
                issues: [],
                kind: "mount-application",
                owner: "docs",
              })),
            },
          }),
    });
  };

  it("shows the docs of a sync with harness links inside the one frame, before its Next", () => {
    const output = render(combined([docsReport([{ action: "create", evidence: create }])]), 120);
    expect(output.match(/^tack sync /gm)).toHaveLength(1);
    const rows = lines(output);
    const docs = rows.indexOf("Docs · project demo");
    expect(docs).toBeGreaterThan(0);
    expect(docs).toBeLessThan(rows.indexOf("Next"));
    expectRow(output, `+ create /home/me/demo/docs/guide docs ${sourceRegistrationId}:guide`);
    expect(hintsIn(output)).toEqual(["tack sync --project demo --apply"]);
  });

  it("heads a docs part whose actions span several projects without a project name", () => {
    const other = mountLink("other", "/home/me/other", "guide");
    const rows = lines(
      render(
        combined([
          docsReport([
            { action: "create", evidence: create },
            { action: "create", evidence: other },
          ]),
        ]),
        120,
      ),
    );
    expect(rows).toContain("Docs");
    expect(rows.some((row) => row.startsWith("Docs ·"))).toBe(false);
  });

  it("states once that a sync with harness links has no docs links to reconcile", () => {
    const output = render(combined([docsReport([]), docsReport([])]));
    expect(output.match(/^tack sync /gm)).toHaveLength(1);
    expect(output.match(/no docs links to reconcile/g)).toHaveLength(1);
    expect(output).not.toContain("Docs ·");
  });

  it("names the project of each docs part a sync applied, and leaves out empty ones", () => {
    const other = mountLink("other", "/home/me/other", "guide");
    const output = render(
      combined(
        [
          docsReport([{ action: "keep", evidence: keep }]),
          docsReport([]),
          docsReport([{ action: "create", evidence: other }]),
        ],
        [
          [{ _tag: "applied", action: { action: "keep", evidence: keep } }],
          [],
          [{ _tag: "applied", action: { action: "create", evidence: other } }],
        ],
      ),
      120,
    );
    expect(output.match(/^tack sync /gm)).toHaveLength(1);
    const rows = lines(output);
    expect(rows[rows.indexOf("Docs · project demo") + 1]).toBe("Applied: 1 docs link unchanged.");
    expect(rows[rows.indexOf("Docs · project other") + 1]).toBe("Applied: 1 docs link created.");
    expect(output).not.toContain("no docs links to reconcile");
  });

  it("frames the docs of several projects once when harness links are left out", () => {
    const other = mountLink("other", "/home/me/other", "guide");
    const output = render(
      createPublicEnvelope(
        "sync",
        syncOutcome(
          {
            plan: {
              generatedSkills: [],
              mounts: [
                docsReport([{ action: "create", evidence: create }]),
                docsReport([{ action: "create", evidence: other }]),
              ],
              pendingRemovals: [],
              settingsEntries: [],
            },
          },
          undefined,
        ),
      ),
      120,
    );
    const rows = lines(output);
    expect(rows[0]).toBe("tack sync · ✓ success");
    expect(output.match(/^tack sync /gm)).toHaveLength(1);
    expect(rows).toContain("Docs · project demo");
    expect(rows).toContain("Docs · project other");
    expect(hintsIn(output)).toEqual([
      "tack sync --project demo --no-adapters --apply",
      "tack sync --project other --no-adapters --apply",
    ]);
  });
});

// script history clear

const historyEnvelope = (plan: { count: number }, applied?: { removedCount: number }) =>
  createPublicEnvelope("script history clear", {
    classification: "success",
    diagnostics: [],
    plan: { kind: "history-clear-plan", ...plan },
    ...(applied === undefined
      ? {}
      : { applied: { kind: "history-clear-application", ...applied } }),
  });

describe("script history clear", () => {
  it.effect("previews the retained record count and hints --apply", () =>
    Effect.gen(function* () {
      const output = render(historyEnvelope({ count: 3 }));
      expect(lines(output)[0]).toBe("tack script history clear · ✓ success");
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 3 run records would be removed.",
      );
      expect(hintsIn(output)).toEqual(["tack script history clear --apply"]);
      expect(yield* parseHintsIn(output)).toEqual(["script history clear"]);
    }),
  );

  it("states what was removed, and when the count differs from the plan", () => {
    expect(lines(render(historyEnvelope({ count: 1 }, { removedCount: 1 })))).toContain(
      "Applied: 1 run record removed.",
    );
    expect(lines(render(historyEnvelope({ count: 3 }, { removedCount: 2 })))).toContain(
      "Applied: 2 run records removed (3 were planned).",
    );
    expect(hintsIn(render(historyEnvelope({ count: 3 }, { removedCount: 3 })))).toEqual([]);
  });

  it("states there is no history", () => {
    expect(lines(render(historyEnvelope({ count: 0 })))).toContain(
      "Preview only: nothing was written. There is no run history to clear.",
    );
    expect(hintsIn(render(historyEnvelope({ count: 0 })))).toEqual([]);
    expect(lines(render(historyEnvelope({ count: 0 }, { removedCount: 0 })))).toContain(
      "Applied. There was no run history to clear.",
    );
  });

  it("renders a failure", () => {
    const failure = createPublicEnvelope("script history clear", {
      classification: "invalid-configuration",
      diagnostics: [
        {
          code: "state-not-initialized",
          message: "Tack is not initialized. Run `tack state init` first.",
          severity: "error",
        },
      ],
      next: [["tack", "state", "init"]],
    });
    const output = render(failure);
    expect(lines(output)[0]).toBe("tack script history clear · ✗ invalid-configuration");
    expect(hintsIn(output)).toEqual(["tack state init"]);
  });
});

// project refresh

const workspaceRecord = (roots: ReadonlyArray<string>) => ({
  gitCommonDirectory: "/home/me/workspace/.git",
  name: "workspace",
  roots,
});

const refreshPlan = (
  overrides: Partial<ProjectRefreshCommandPlan> & {
    readonly project?: ProjectRefreshCommandPlan["refresh"]["projects"][number];
    readonly scope?: ProjectRefreshCommandPlan["refresh"]["scope"];
  } = {},
): ProjectRefreshCommandPlan =>
  Schema.decodeUnknownSync(ProjectRefreshCommandPlanSchema)({
    mounts: overrides.mounts ?? [
      { actions: [], complete: true, issues: [], kind: "mount-plan", owner: "docs" },
    ],
    handMade: overrides.handMade ?? [],
    kind: "project-refresh-command-plan",
    ...(overrides.readerCaches === undefined ? {} : { readerCaches: overrides.readerCaches }),
    refresh: {
      kind: "project-refresh-plan",
      projects: [
        overrides.project ?? {
          additions: ["/home/me/workspace-feature"],
          expectedManagedLinks: [],
          expectedProject: workspaceRecord(["/home/me/workspace"]),
          observedRoots: ["/home/me/workspace", "/home/me/workspace-feature"],
          reactivations: [],
          removals: [],
        },
      ],
      scope: overrides.scope ?? { _tag: "project", projectName: "workspace" },
      version: 1,
    },
    removals: overrides.removals ?? [],
    selection: overrides.selection ?? {
      selector: overrides.scope ?? { _tag: "project", projectName: "workspace" },
    },
    version: 1,
  });

const refreshResult = (
  overrides: Partial<ProjectRefreshCommandResult> = {},
): ProjectRefreshCommandResult =>
  Schema.decodeUnknownSync(ProjectRefreshCommandResultSchema)({
    mounts: overrides.mounts ?? [
      { actions: [], complete: true, issues: [], kind: "mount-application", owner: "docs" },
    ],
    kind: "project-refresh-command-application",
    ...(overrides.readerCaches === undefined ? {} : { readerCaches: overrides.readerCaches }),
    refresh: overrides.refresh ?? {
      changes: [
        { action: "added", canonicalRoot: "/home/me/workspace-feature", projectName: "workspace" },
      ],
      removedProjects: [],
      version: 1,
    },
    removals: overrides.removals ?? [],
    version: 1,
  });

const refreshEnvelope = (plan: ProjectRefreshCommandPlan, applied?: ProjectRefreshCommandResult) =>
  createPublicEnvelope(
    "project refresh",
    removalOutcome(
      { plan, ...(applied === undefined ? {} : { applied }) },
      { planned: plan.removals, applied: applied?.removals },
      (applied ?? plan).mounts.every((mount) => mount.complete)
        ? []
        : [
            {
              code: "project-refresh-docs-partial",
              message: "Docs reconciliation retains conflicts.",
            },
          ],
    ),
  );

describe("project refresh", () => {
  it("lists the reader caches of a project that goes with its last root", () => {
    const cache = "/home/me/.tack/cache/reader/workspace-0123456789ab";
    const plan = refreshPlan({ readerCaches: [cache] });
    const preview = render(refreshEnvelope(plan), 120);
    expect(statementOf(preview)).toContain("1 root change, 1 reader cache to remove");
    expectRow(preview, `− remove ${cache}`);
    const applied = refreshEnvelope(
      plan,
      refreshResult({ readerCaches: [{ _tag: "removed", path: cache }] }),
    );
    expect(statementOf(render(applied, 120))).toContain("1 reader cache removed");
    expectRow(render(applied, 120), `✓ removed ${cache}`);
    expectViewContract(applied);
  });

  const handoffRoot = "/home/me/workspace-old";
  const handoffLink = evidence("review", {
    _tag: "project-root",
    canonicalPath: handoffRoot,
    projectName: "workspace",
  });
  const handoffPlan = refreshPlan({
    project: {
      additions: ["/home/me/workspace-feature"],
      expectedManagedLinks: [handoffLink],
      expectedProject: workspaceRecord(["/home/me/workspace", handoffRoot]),
      observedRoots: ["/home/me/workspace", "/home/me/workspace-feature"],
      reactivations: [],
      removals: [
        {
          action: "handoff",
          canonicalRoot: handoffRoot,
          finalProject: false,
          hasManagedEvidence: true,
          rootReachable: false,
        },
      ],
    },
    removals: [
      removalPlan(
        {
          _tag: "retry-targets",
          targets: [{ _tag: "project-root", canonicalPath: handoffRoot, projectName: "workspace" }],
        },
        [
          removeOf(handoffLink),
          blockedOf(
            evidence("foreign", {
              _tag: "project-root",
              canonicalPath: handoffRoot,
              projectName: "workspace",
            }),
          ),
        ],
      ),
    ],
    mounts: [
      {
        actions: [{ action: "create", evidence: mountLink("workspace", "/home/me/workspace") }],
        complete: true,
        issues: [],
        kind: "mount-plan",
        owner: "docs",
      },
    ],
  });

  it.effect("previews root changes, the cleanup and the docs links it mounts", () =>
    Effect.gen(function* () {
      // Wide enough that every row fits on one line, so each reads back whole.
      const output = render(refreshEnvelope(handoffPlan), 120);
      const rows = lines(output);
      expect(rows[0]).toBe("tack project refresh · project workspace · ! partial");
      expect(statementOf(output)).toBe(
        "Preview only: nothing was written. 2 root changes, 1 to remove, 1 blocked, 1 docs link to create.",
      );
      expect(rows).toContain("Project workspace 2 root changes");
      expectRow(output, "+ add /home/me/workspace-feature");
      expectRow(output, "− handoff /home/me/workspace-old has managed links · root unreachable");
      expect(rows).toContain("Cleanup targets");
      expectRow(
        output,
        `− remove /home/me/workspace-old/.claude/skills/review skill ${sourceRegistrationId}:review · claude`,
      );
      expect(rows).toContain("Docs links");
      expectRow(
        output,
        `+ create /home/me/workspace/docs/guide docs ${sourceRegistrationId}:guide · project workspace`,
      );
      expect(hintsIn(output)).toEqual([
        "tack project refresh --project workspace --apply",
        "tack status --project workspace",
      ]);
      expect(yield* parseHintsIn(output)).toEqual(["project refresh", "status"]);
    }),
  );

  it("reproduces an all-projects scope in the apply hint", () => {
    const output = render(refreshEnvelope(refreshPlan({ scope: { _tag: "all" } })));
    expect(hintsIn(output)).toEqual(["tack project refresh --all --apply"]);
  });

  it("preserves a bare --cwd refresh in its apply hint", () => {
    const output = render(
      refreshEnvelope(
        refreshPlan({
          selection: {
            cwd: "/home/me/workspace",
            selector: { _tag: "bare" },
            projectName: "workspace",
            matchedBy: { _tag: "containing-root", root: "/home/me/workspace" },
          },
        }),
      ),
    );
    expect(hintsIn(output)).toContain("tack project refresh --cwd /home/me/workspace --apply");
  });

  it.effect("applies with root changes, cleanup outcomes, retained obligations and hints", () =>
    Effect.gen(function* () {
      const [removalPlanned] = handoffPlan.removals;
      if (removalPlanned === undefined) throw new Error("The fixture plans one cleanup.");
      const applied = refreshResult({
        mounts: [
          {
            actions: [
              {
                _tag: "failed",
                action: {
                  action: "create",
                  evidence: mountLink("workspace", "/home/me/workspace"),
                },
                code: "docs-destination-changed",
                message: "The destination changed before mutation; retry reconciliation.",
              },
            ],
            complete: false,
            issues: [],
            kind: "mount-application",
            owner: "docs",
          },
        ],
        refresh: {
          changes: [
            {
              action: "added",
              canonicalRoot: "/home/me/workspace-feature",
              projectName: "workspace",
            },
            { action: "handoff", canonicalRoot: handoffRoot, projectName: "workspace" },
          ],
          removedProjects: [],
          version: 1,
        },
        removals: [
          removalResult(
            removalPlanned.actions.map((action) =>
              action._tag === "remove"
                ? {
                    _tag: "failed" as const,
                    action,
                    code: "filesystem-failure" as const,
                    message: "EACCES: permission denied",
                  }
                : appliedOutcomeOf(action),
            ),
            {
              pendingRemovals: [
                pendingOf(handoffLink, "root-removal", {
                  _tag: "filesystem-failure",
                  message: "EACCES: permission denied",
                }),
              ],
            },
          ),
        ],
      });
      const envelope = refreshEnvelope(handoffPlan, applied);
      expect(envelope.status).toBe("partial");
      const output = render(envelope);
      const rows = lines(output);
      expect(rows[0]).toBe("tack project refresh · project workspace · ! partial");
      expect(rows).toContain("Project workspace 2 root changes");
      expectRow(output, "✓ applied add /home/me/workspace-feature");
      expectRow(output, "✓ applied handoff /home/me/workspace-old");
      expect(output).toContain("      EACCES: permission denied\n      filesystem-failure\n");
      expect(output).toContain("skipped: The destination is an existing directory.");
      expect(output).toContain(
        "failed: The destination changed before mutation; retry reconciliation.",
      );
      expect(rows).toContain("Pending cleanup");
      expect(output).toContain("project-refresh-docs-partial");
      // The added root has no links yet, so syncing its project comes last.
      expect(hintsIn(output)).toEqual([
        "tack state clean --pending --project workspace",
        "tack sync --no-adapters --project workspace",
        "tack sync --project workspace",
        "tack sync --project workspace --apply",
      ]);
      expect(yield* parseHintsIn(output)).toEqual(["state clean", "sync", "sync", "sync"]);
    }),
  );

  it("notes a cleanup that recorded no result and names removed projects", () => {
    const applied = refreshResult({
      refresh: {
        changes: [{ action: "deregistered", canonicalRoot: handoffRoot, projectName: "workspace" }],
        removedProjects: ["workspace"],
        version: 1,
      },
    });
    const output = render(refreshEnvelope(handoffPlan, applied));
    expect(output).toContain("No result was recorded for this cleanup; it was not applied.");
    expect(statementOf(output)).toContain("1 project removed (workspace)");
    expectRow(output, "✓ applied deregister /home/me/workspace-old");
  });

  it("states everything is up to date", () => {
    const plan = refreshPlan({
      project: {
        additions: [],
        expectedManagedLinks: [],
        expectedProject: workspaceRecord(["/home/me/workspace"]),
        observedRoots: ["/home/me/workspace"],
        reactivations: [],
        removals: [],
      },
    });
    const output = render(refreshEnvelope(plan));
    expect(statementOf(output)).toBe(
      "Preview only: nothing was written. Everything is up to date.",
    );
    expect(lines(output)).toContain("Project workspace no root changes");
    expect(hintsIn(output)).toEqual([]);
  });

  const handMadePlan = refreshPlan({
    handMade: [
      {
        adapter: "claude",
        kind: "skill",
        path: "/home/me/workspace-feature/.claude/skills/code-review",
        entry: "directory",
      },
    ],
  });

  it("keeps the view contract", () => {
    expectViewContract(refreshEnvelope(handoffPlan));
    expectViewContract(refreshEnvelope(handMadePlan));
  });

  it("lists the hand-made entries of an added root in the preview and after apply", () => {
    for (const output of [
      render(refreshEnvelope(handMadePlan)),
      render(refreshEnvelope(handMadePlan, refreshResult())),
    ]) {
      const rows = lines(output);
      const heading = rows.indexOf("Hand-made, left untouched");
      expect(heading).toBeGreaterThan(rows.indexOf("Project workspace 1 root change"));
      expect(rows[heading + 1]).toBe(
        "  /home/me/workspace-feature/.claude/skills/code-review  folder · claude skill",
      );
      expect(heading).toBeLessThan(rows.indexOf("Next"));
    }
    expect(render(refreshEnvelope(refreshPlan()))).not.toContain("Hand-made");
  });

  it("renders a failure", () => {
    const failure = createPublicEnvelope(
      "project refresh",
      outcomeForError(new RemovalProjectNotFoundError({ projectName: "nope" })),
    );
    expect(hintsIn(render(failure))).toEqual(["tack project"]);
  });
});

// Undecodable payloads

describe("undecodable payloads", () => {
  it("returns undefined so the generic view is used", () => {
    for (const tag of [
      "state-clean",
      "state-reset",
      "project-refresh",
      "project-remove",
      "source-remove",
    ] as const) {
      const command = commandNameOf(tag);
      for (const payload of [{ unexpected: true }, { kind: "other" }, [], null]) {
        const envelope = createPublicEnvelope(command, previewOutcome({ plan: payload }));
        expect(renderDedicated(envelope, styleOf(), allViews), command).toBeUndefined();
        expect(render(envelope)).toContain(`tack ${command}`);
      }
    }
    // A readable plan with an unreadable application is declined too.
    const cleaned = cleanupEnvelope("state-clean", mixedPlan, undefined, projectSelection);
    expect(
      renderDedicated({ ...cleaned, applied: { kind: "other" } }, styleOf(), allViews),
    ).toBeUndefined();
  });
});

// Views read directly, with the hints they record

const otherRoot = {
  _tag: "project-root",
  canonicalPath: "/home/me/other",
  projectName: "other",
} as const;

const linkEvidence = (
  name: string,
  adapter: ManagedLinkEvidence["adapter"] = "claude",
  target: ManagedLinkEvidence["target"] = demoRoot,
) =>
  ({
    adapter,
    address: { kind: "skill", name, sourceRegistrationId: sourceRegistrationId },
    sourceDirectoryPath: `/home/me/skills/${name}`,
    sourceRegistrationId: sourceRegistrationId,
    target,
  }) satisfies ManagedLinkEvidence;

const blockedBy = (link: ManagedLinkEvidence) => {
  const destinationPath = managedLinkDestinationPath(link);
  return {
    _tag: "blocked",
    destinationPath,
    evidence: link,
    message: "A directory is in the way.",
    observation: { _tag: "entry", destinationPath, entryType: "directory" },
  };
};

const mountedDocsLink = (projectName: string, root: string) => {
  const destinationPath = `${root}/.tack/docs/handbook`;
  const sourceDirectoryPath = "/home/me/source/docs/handbook";
  return {
    owner: "docs" as const,
    projectName,
    root,
    resource: { kind: "docs" as const, sourceRegistrationId, name: "handbook" },
    destinationPath,
    sourceDirectoryPath,
    relativeTarget: posix.relative(posix.dirname(destinationPath), sourceDirectoryPath),
  };
};

const rawRemovalPlan = (scope: unknown, overrides: Record<string, unknown> = {}) => ({
  actions: [],
  cause: "clean",
  expectedManagedLinks: [],
  expectedPendingRemovals: [],
  finalizeProject: false,
  kind: "managed-removal-plan",
  scope,
  version: 1,
  ...overrides,
});

const recorded = (command: string, plan: unknown, applied?: unknown) => {
  const { hints, style } = hintRecorder();
  const text = renderDedicated(envelopeOf({ command, plan, applied }), style, allViews);
  return { hints, text: text ?? "", flatText: flat(text) };
};

describe("state clean view", () => {
  it("warns that removing a link through a directory alias removes it for the other adapters too", () => {
    const link = linkEvidence("review");
    const { flatText, hints } = recorded("state clean", {
      ...rawRemovalPlan(
        { _tag: "maintenance" },
        {
          actions: [
            {
              _tag: "remove",
              alsoReachedBy: ["codex"],
              destinationPath: managedLinkDestinationPath(link),
              evidence: link,
            },
          ],
          expectedManagedLinks: [link],
          finalizeProject: true,
          expectedProjects: [
            {
              gitCommonDirectory: "/home/me/demo/.git",
              name: "demo",
              roots: [],
              removingRoots: ["/home/me/demo"],
            },
          ],
        },
      ),
      selection: { selector: { _tag: "user" }, targets: [] },
    });
    expect(flatText).toContain(
      "also reached by codex through a directory alias; they lose this link too",
    );
    expect(flatText).toContain(
      "Registration of 1 project demo is removed once all its cleanup settles.",
    );
    expect(flatText).toContain("Scope retained cleanup of projects and roots being removed");
    expect(hints).toEqual(["tack state clean --pending --user --apply"]);
  });

  it("names the project a project-wide preview finalizes, and repeats --all", () => {
    const link = linkEvidence("review");
    const { flatText, hints } = recorded("state clean", {
      ...rawRemovalPlan(
        { _tag: "project", projectName: "demo" },
        {
          actions: [
            { _tag: "retire", destinationPath: managedLinkDestinationPath(link), evidence: link },
          ],
          expectedManagedLinks: [link],
          finalizeProject: true,
        },
      ),
      selection: { selector: { _tag: "all" }, targets: [] },
    });
    expect(flatText).toContain("tack state clean · all projects and user · ✓ success");
    expect(flatText).toContain(
      "Registration of 1 project demo is removed once all its cleanup settles.",
    );
    expect(hints).toEqual(["tack state clean --all --apply"]);
  });

  it("finalizes no named project for selected targets, and a bare selection without a root adds no flags", () => {
    const link = linkEvidence("review");
    const { flatText, hints } = recorded("state clean", {
      ...rawRemovalPlan(
        { _tag: "selected-targets", targets: [demoRoot, otherRoot] },
        {
          actions: [
            { _tag: "retire", destinationPath: managedLinkDestinationPath(link), evidence: link },
          ],
          expectedManagedLinks: [link],
          finalizeProject: true,
        },
      ),
      selection: { selector: { _tag: "bare" }, targets: [] },
    });
    expect(flatText).toContain("tack state clean · project unknown · ✓ success");
    expect(flatText).not.toContain("Registration of");
    expect(hints).toEqual(["tack state clean --apply"]);
  });

  it("reports a finalized project and the docs mounts still owed, with their last attempt", () => {
    const docs = mountedDocsLink("demo", "/home/me/demo");
    const { flatText } = recorded(
      "state clean",
      rawRemovalPlan(
        { _tag: "project", projectName: "demo" },
        { mountActions: [{ action: "remove", evidence: docs }], finalizeProject: true },
      ),
      {
        actions: [],
        mountActions: [
          {
            _tag: "failed",
            action: { action: "remove", evidence: docs },
            code: "io",
            message: "busy",
          },
        ],
        finalizedProject: true,
        kind: "managed-removal-application",
        pendingRemovals: [
          {
            cause: "clean",
            destinationPath: docs.destinationPath,
            evidence: docs,
            lastResult: { _tag: "blocked", message: "Something is in the way." },
          },
          {
            cause: "clean",
            destinationPath: mountedDocsLink("demo", "/home/me/demo2").destinationPath,
            evidence: mountedDocsLink("demo", "/home/me/demo2"),
          },
        ],
        version: 1,
      },
    );
    expect(flatText).toContain("1 project registration removed");
    expect(flatText).toContain(
      `last attempt blocked: Something is in the way. ! pending ~/demo2/.tack/docs/handbook docs ${sourceRegistrationId}:handbook · project demo · clean`,
    );
    expect(flatText).toContain(
      `Pending cleanup ! pending ~/demo/.tack/docs/handbook docs ${sourceRegistrationId}:handbook · project demo · clean last attempt blocked: Something is in the way.`,
    );
  });
});

describe("state clean view with nothing to remove", () => {
  it("lists no targets, names the containing root and points at the blocked targets in order", () => {
    const { flatText, hints } = recorded("state clean", {
      ...rawRemovalPlan(
        { _tag: "selected-targets", targets: [] },
        {
          actions: [
            blockedBy(linkEvidence("review", "claude", userTarget)),
            blockedBy(linkEvidence("review")),
            blockedBy(linkEvidence("review", "claude", otherRoot)),
          ],
          expectedManagedLinks: [
            linkEvidence("review", "claude", userTarget),
            linkEvidence("review"),
            linkEvidence("review", "claude", otherRoot),
          ],
        },
      ),
      selection: {
        selector: { _tag: "bare" },
        containingRoot: { projectName: "demo", root: "/home/me/demo" },
        targets: [],
      },
    });
    expect(flatText).toContain("tack state clean · project demo · ✓ success");
    expect(flatText).toContain(
      "Targets none selected from the containing root ~/demo claude → user · 1 blocked claude → demo · 1 blocked claude → other · 1 blocked Actions",
    );
    expect(hints).toEqual([
      "tack status --project demo",
      "tack status --project other",
      "tack status --user",
    ]);
  });
});

describe("removal scope text", () => {
  it("names one selected target, counts several, and names an adapter", () => {
    expect(removalScopeText({ _tag: "selected-targets", targets: [demoRoot] })).toBe(
      "project demo",
    );
    expect(
      removalScopeText({
        _tag: "retry-targets",
        targets: [{ _tag: "user", canonicalPath: "/home/me" }],
      }),
    ).toBe("user");
    expect(removalScopeText({ _tag: "selected-targets", targets: [demoRoot, otherRoot] })).toBe(
      "2 targets",
    );
    expect(removalScopeText({ _tag: "adapter", adapter: "codex" })).toBe("adapter codex");
  });
});

describe("removal scope block", () => {
  it("states one root of a project, or every target for an adapter or a source", () => {
    expect(
      removalScopeBlock(
        { _tag: "project-root", canonicalRoot: "/home/me/demo", projectName: "demo" },
        undefined,
        plainStyle,
      ),
    ).toEqual(["Scope  root ~/demo of project demo"]);
    expect(removalScopeBlock({ _tag: "adapter", adapter: "codex" }, undefined, plainStyle)).toEqual(
      ["Scope  every project and the user target"],
    );
    expect(
      removalScopeBlock({ _tag: "source", sourceRegistrationId }, undefined, plainStyle),
    ).toEqual(["Scope  every project and the user target"]);
  });
});

describe("docs summary", () => {
  it("phrases the counts as done once applied", () => {
    const docs = mountedDocsLink("demo", "/home/me/demo");
    expect(
      docsSummary(
        {
          actions: [
            { action: "create", evidence: docs },
            { action: "remove", evidence: docs },
            { action: "keep", evidence: docs },
          ],
        },
        true,
      ),
    ).toEqual(["1 docs link created", "1 docs link removed", "1 docs link unchanged"]);
  });
});

describe("docs-only sync view", () => {
  /** A `sync --no-adapters` envelope over one docs plan, and its application when given. */
  const docsOnly = (input: { readonly plan: unknown; readonly applied?: unknown }) =>
    envelopeOf({
      command: "sync",
      plan: { kind: "sync-plan", resources: null, mounts: [input.plan] },
      ...(input.applied === undefined
        ? {}
        : { applied: { kind: "sync-application", resources: null, mounts: [input.applied] } }),
    });
  const docsPlan = (actions: ReadonlyArray<unknown>) => ({
    actions,
    complete: true,
    issues: [],
    kind: "mount-plan",
    owner: "docs",
  });

  it("offers nothing to apply when every docs link is already in place", () => {
    const { hints, style } = hintRecorder();
    const text = renderDedicated(
      docsOnly({
        plan: docsPlan([{ action: "keep", evidence: mountedDocsLink("demo", "/home/me/demo") }]),
      }),
      style,
      allViews,
    );
    expect(flat(text)).toContain("tack sync · project demo · ✓ success");
    expect(hints).toEqual([]);
  });

  it("offers nothing more once every docs link applied", () => {
    const { hints, style } = hintRecorder();
    const docs = mountedDocsLink("demo", "/home/me/demo");
    const text = renderDedicated(
      docsOnly({
        plan: docsPlan([{ action: "create", evidence: docs }]),
        applied: {
          actions: [{ _tag: "applied", action: { action: "create", evidence: docs } }],
          complete: true,
          issues: [],
          kind: "mount-application",
          owner: "docs",
        },
      }),
      style,
      allViews,
    );
    expect(flat(text)).toContain("Applied: 1 docs link created.");
    expect(hints).toEqual([]);
  });

  it("names no project when the actions span several", () => {
    const text = renderDedicated(
      docsOnly({
        plan: docsPlan([
          { action: "create", evidence: mountedDocsLink("demo", "/home/me/demo") },
          { action: "create", evidence: mountedDocsLink("other", "/home/me/other") },
        ]),
      }),
      plainStyle,
      allViews,
    );
    expect(text?.split("\n")[0]).toBe("tack sync · ✓ success");
  });
});

describe("project refresh view", () => {
  const record = {
    gitCommonDirectory: "/home/me/demo/.git",
    name: "demo",
    roots: ["/home/me/demo"],
  };
  const reactivationPlan = (selection: unknown) => ({
    mounts: [{ actions: [], complete: true, issues: [], kind: "mount-plan", owner: "docs" }],
    handMade: [],
    kind: "project-refresh-command-plan",
    refresh: {
      kind: "project-refresh-plan",
      projects: [
        {
          additions: [],
          expectedManagedLinks: [],
          expectedProject: { ...record, roots: ["/home/me/demo", "/home/me/demo-old"] },
          observedRoots: ["/home/me/demo", "/home/me/demo-wt"],
          reactivations: ["/home/me/demo-wt"],
          removals: [
            {
              action: "deregister",
              canonicalRoot: "/home/me/demo-old",
              finalProject: true,
              hasManagedEvidence: false,
              rootReachable: true,
            },
          ],
        },
      ],
      scope: { _tag: "all" },
      version: 1,
    },
    removals: [],
    selection,
    version: 1,
  });

  it("previews a reactivated root and the final root of a project, without scope flags for a bare run", () => {
    const { text, hints } = recorded(
      "project refresh",
      reactivationPlan({ selector: { _tag: "bare" } }),
    );
    expect(text).toContain("tack project refresh · all projects · ✓ success\n");
    expect(text).toContain("Project demo 2 root changes\n");
    expect(text).toMatch(/\+ reactivate +~\/demo-wt\n/);
    expect(text).toMatch(/− deregister +~\/demo-old +final root of the project\n/);
    expect(hints).toEqual(["tack project refresh --apply"]);
  });

  it("reports an applied reactivation", () => {
    const { text } = recorded("project refresh", reactivationPlan({ selector: { _tag: "bare" } }), {
      mounts: [
        { actions: [], complete: true, issues: [], kind: "mount-application", owner: "docs" },
      ],
      kind: "project-refresh-command-application",
      refresh: {
        changes: [
          { action: "reactivated", canonicalRoot: "/home/me/demo-wt", projectName: "demo" },
        ],
        removedProjects: [],
        version: 1,
      },
      removals: [],
      version: 1,
    });
    expect(text).toMatch(/✓ applied +reactivate +~\/demo-wt\n/);
  });
});
