import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { ReconciliationApplyResultSchema } from "../../domain/reconciliation/reconciliation-application-schema.ts";
import { ReconciliationCommandPlanSchema } from "../../domain/reconciliation/reconciliation-schema.ts";
import { envelopeOf, flat, hintRecorder, humanFixture, testHome } from "./human.test-support.ts";
import { renderPlan } from "./plan.ts";
import { makeStyle } from "./style.ts";

const root = "/fx/リポジトリ";
const planOf = (name: string) => {
  const fixture = humanFixture(name);
  return { fixture, plan: Schema.decodeUnknownSync(ReconciliationCommandPlanSchema)(fixture.plan) };
};

const render = (input: { plan: unknown; applied?: unknown }) => {
  // Wide enough that no row wraps.
  const { hints, style } = hintRecorder(
    makeStyle({ color: false, homeDirectory: testHome, width: 160 }),
  );
  const text = renderPlan(envelopeOf({ command: "sync", ...input }), style) ?? "";
  return { hints, text, flatText: flat(text) };
};

describe("sync plan view", () => {
  it("shows failed and skipped outcomes beside the directory aliases a unit writes through", () => {
    const { fixture, plan } = planOf("reconcile-apply");
    const applied = Schema.decodeUnknownSync(ReconciliationApplyResultSchema)(fixture.applied);
    const [unit, ...otherUnits] = plan.units;
    const [outcome, ...otherOutcomes] = applied.units;
    if (unit === undefined || outcome === undefined) throw new Error("The fixture has no unit.");
    const [first, second, third, ...rest] = outcome.actions;
    if (first === undefined || second === undefined || third === undefined)
      throw new Error("The fixture unit has too few outcomes.");
    const { flatText } = render({
      plan: {
        ...plan,
        units: [
          {
            ...unit,
            directoryAliases: [
              {
                alsoReachedBy: ["codex"],
                directory: `${root}/.claude/skills`,
                kind: "skill",
                physicalDirectory: `${root}/.agents/skills`,
              },
              {
                alsoReachedBy: ["codex"],
                directory: `${root}/.claude/agents`,
                kind: "agent",
                physicalDirectory: `${root}/.claude/agents`,
              },
            ],
          },
          ...otherUnits,
        ],
      },
      applied: {
        ...applied,
        units: [
          {
            ...outcome,
            status: "partial",
            actions: [
              first,
              {
                _tag: "failed",
                action: second.action,
                code: "filesystem-failure",
                message: "disk full",
                path: `${root}/.claude/skills/localized`,
              },
              { _tag: "skipped", action: third.action, reason: "an earlier action failed" },
              ...rest,
            ],
          },
          ...otherOutcomes,
        ],
      },
    });
    expect(flatText).toContain("unit partial");
    expect(flatText).toContain(
      "failed create .claude/skills/localized skill 0d5b3402-2162-4620-ae41-ddc81538eb23:localized disk full filesystem-failure",
    );
    expect(flatText).toContain(
      "skipped create .claude/skills/planner skill 0d5b3402-2162-4620-ae41-ddc81538eb23:planner · an earlier action failed",
    );
    expect(flatText).toContain(
      `· alias ${root}/.claude/skills → ${root}/.agents/skills, shared with codex`,
    );
    expect(flatText).toContain(`· ${root}/.claude/agents is shared with codex`);
  });

  it("previews a replaced link and a blocked harness directory", () => {
    const { plan } = planOf("plan-before");
    const [unit, ...otherUnits] = plan.units;
    if (unit === undefined) throw new Error("The fixture has no unit.");
    const { text, flatText, hints } = render({
      plan: {
        ...plan,
        units: [
          {
            ...unit,
            actions: unit.actions.map((action) =>
              action._tag === "link-create"
                ? { ...action, previousEvidence: action.evidence }
                : action,
            ),
            conflicts: [
              {
                _tag: "destination-directory-conflict",
                observation: {
                  _tag: "entry",
                  destinationPath: `${root}/.claude/skills`,
                  entryType: "file",
                },
              },
            ],
          },
          ...otherUnits,
        ],
      },
    });
    expect(text.split("\n")[0]).toBe("tack sync · project demo · ✓ success");
    expect(flatText).toContain("replace .claude/skills/localized");
    expect(flatText).toContain(
      "conflict .claude/skills destination-directory-conflict: an entry Tack cannot use occupies the agent harness directory",
    );
    expect(hints).toContain("tack sync --project demo --apply");
  });

  it("says which adapters a selected agent reaches, and nothing when only skills are selected", () => {
    const { plan } = planOf("reconcile-preview");
    const [resolution] = plan.namespaceResolutions;
    if (resolution === undefined) throw new Error("The fixture is empty.");
    // The fixture selects an agent for claude, which links it, and codex, which does not.
    expect(render({ plan }).flatText).toContain(
      "Agents reach claude only: Tack does not link agents for codex.",
    );
    const skill = {
      kind: "skill",
      name: "conventions",
      sourceRegistrationId: "0d5b3402-2162-4620-ae41-ddc81538eb23",
    } as const;
    const onlySkill = {
      ...plan,
      namespaceResolutions: [
        {
          ...resolution,
          resolution: {
            ...resolution.resolution,
            groups: [{ _tag: "selected", members: [skill] }],
          },
        },
      ],
    };
    expect(render({ plan: onlySkill }).flatText).not.toContain("reach");
  });

  it("names who keeps a disabled adapter's folder and leaves it out of what an agent reaches", () => {
    const { plan } = planOf("reconcile-preview");
    const [unit] = plan.units;
    if (unit === undefined) throw new Error("The fixture is empty.");
    const claude = {
      ...unit,
      adapter: "claude",
      delivery: { agent: "delivered", hook: "delivered", skill: "delivered" },
    };
    const kept = {
      ...unit,
      adapter: "codex",
      delivery: { agent: "unsupported", hook: "unsupported", skill: "delivered" },
      keptBy: ["cursor"],
    };
    const { flatText } = render({ plan: { ...plan, units: [claude, kept] } });
    expect(flatText).toMatch(/codex → \S+ · .* · kept, read by cursor/);
    // Every enabled adapter takes the agent: codex, kept for its skills, is not one that misses it.
    expect(flatText).not.toContain("Agents reach");
  });

  it("says which adapters a selected agent reaches, and names none when all take it", () => {
    const { plan } = planOf("reconcile-preview");
    const [resolution] = plan.namespaceResolutions;
    if (resolution === undefined) throw new Error("The fixture is empty.");
    const reviewer = {
      kind: "agent",
      name: "reviewer",
      sourceRegistrationId: "0d5b3402-2162-4620-ae41-ddc81538eb23",
    } as const;
    const withAgent = {
      ...plan,
      namespaceResolutions: [
        {
          ...resolution,
          resolution: {
            ...resolution.resolution,
            groups: [{ _tag: "selected", members: [reviewer] }],
          },
        },
      ],
    };
    // The fixture plans for claude, which links agents, and codex, which does not.
    expect(render({ plan: withAgent }).flatText).toContain(
      "Agents reach claude only: Tack does not link agents for codex.",
    );
    const claudeOnly = {
      ...withAgent,
      units: withAgent.units.filter((unit) => unit.adapter === "claude"),
    };
    expect(render({ plan: claudeOnly }).flatText).not.toContain("Agents reach");
  });

  it("says where an adapter reaches a hook when it takes it for the user only", () => {
    const { plan } = planOf("reconcile-preview");
    const [resolution] = plan.namespaceResolutions;
    const codex = plan.units.find((unit) => unit.adapter === "codex");
    if (resolution === undefined || codex === undefined) throw new Error("The fixture is empty.");
    const hook = {
      kind: "hook",
      name: "review-batches",
      sourceRegistrationId: "0d5b3402-2162-4620-ae41-ddc81538eb23",
    } as const;
    const withHook = {
      ...plan,
      namespaceResolutions: [
        {
          ...resolution,
          resolution: { ...resolution.resolution, groups: [{ _tag: "selected", members: [hook] }] },
        },
      ],
      // Codex takes no hook in a project, and takes it for the user.
      units: [
        ...plan.units,
        {
          ...codex,
          actions: [],
          target: { _tag: "user", canonicalPath: "/home/me" },
          delivery: { ...codex.delivery, hook: "delivered" },
        },
      ],
    } as const;
    const text = render({ plan: withHook }).flatText;
    expect(text).toContain("Hooks reach codex for the user only.");
    expect(text).not.toContain("does not write hooks for codex");
    // The other way round: an adapter that takes it in projects and not for the user.
    const swapped = {
      ...withHook,
      units: withHook.units.map((unit) =>
        unit.adapter === "codex"
          ? {
              ...unit,
              delivery: {
                ...unit.delivery,
                hook: unit.target._tag === "user" ? "unsupported" : "delivered",
              },
            }
          : unit,
      ),
    } as const;
    expect(render({ plan: swapped }).flatText).toContain("Hooks reach codex in projects only.");
  });

  it("prints the whole command that turns hooks on, for a project that selects one", () => {
    const { plan } = planOf("reconcile-preview");
    const [resolution] = plan.namespaceResolutions;
    const codex = plan.units.find((unit) => unit.adapter === "codex");
    if (resolution === undefined || codex === undefined) throw new Error("The fixture is empty.");
    const hook = {
      kind: "hook",
      name: "review-batches",
      sourceRegistrationId: "0d5b3402-2162-4620-ae41-ddc81538eb23",
    } as const;
    const resolutionOf = (projectName: string, selectsHook: boolean) => ({
      ...resolution,
      namespace: { _tag: "project", projectName },
      resolution: {
        ...resolution.resolution,
        groups: selectsHook ? [{ _tag: "selected", members: [hook] }] : [],
      },
    });
    const unitOf = (projectName: string) => ({
      ...codex,
      actions: [],
      target: { _tag: "project-root", canonicalPath: `/fx/${projectName}`, projectName },
    });
    const text = (...projects: ReadonlyArray<readonly [name: string, selectsHook: boolean]>) =>
      render({
        plan: {
          ...plan,
          namespaceResolutions: projects.map(([name, selects]) => resolutionOf(name, selects)),
          units: projects.map(([name]) => unitOf(name)),
        },
      }).flatText;
    const command =
      "`tack project hooks enable codex --project site` writes the hooks of project site for codex into the file its team may commit.";
    const others = "`tack project hooks` lists the other projects.";
    // A project that selects no hook is never the one named.
    const one = text(["app", false], ["site", true]);
    expect(one).toContain(command);
    expect(one).not.toContain(others);
    expect(text(["site", true], ["web", true])).toContain(`${command} ${others}`);
  });

  it("names what a project unit leaves to the user's link", () => {
    const { plan } = planOf("plan-before");
    const [unit] = plan.units;
    if (unit === undefined) throw new Error("The fixture has no unit.");
    const review = {
      kind: "skill",
      name: "review",
      sourceRegistrationId: "0d5b3402-2162-4620-ae41-ddc81538eb23",
    } as const;
    const settled = {
      ...unit,
      actions: [],
      linkedForUser: [review],
      summary: { ...unit.summary, create: 0, remove: 0, retire: 0, release: 0 },
    };
    expect(render({ plan: { ...plan, units: [settled] } }).flatText).toContain(
      `claude → demo · 1 linked for the user skip skill ${review.sourceRegistrationId}:review linked for the user`,
    );
  });

  it("repeats --user in the apply hint of a user preview", () => {
    const { plan } = planOf("plan-before");
    const { text, hints } = render({
      plan: { ...plan, selection: { selector: { _tag: "user" }, targets: [] } },
    });
    expect(text.split("\n")[0]).toBe("tack sync · user · ✓ success");
    expect(hints).toContain("tack sync --user --apply");
  });

  it("names the root of each unit when a project has several roots", () => {
    const { plan } = planOf("plan-before");
    const [unit] = plan.units;
    if (unit === undefined) throw new Error("The fixture has no unit.");
    const worktree = {
      _tag: "project-root",
      canonicalPath: "/fx/worktree",
      projectName: "demo",
    } as const;
    const { flatText } = render({
      plan: {
        ...plan,
        selection: { ...plan.selection, targets: [...plan.selection.targets, worktree] },
        units: [unit, { ...unit, target: worktree, actions: [] }],
      },
    });
    expect(flatText).toContain(`claude → demo · ${root} ·`);
    expect(flatText).toContain("claude → demo · /fx/worktree ·");
  });

  it("names only the project when it has one root", () => {
    const { flatText } = render({ plan: planOf("plan-before").plan });
    expect(flatText).toContain("claude → demo ·");
    expect(flatText).not.toContain(`claude → demo · ${root}`);
  });

  const destinationPath = `${root}/.claude/skills/localized`;
  it.each([
    [
      { _tag: "relative-link", canonicalTarget: root, rawTarget: "../.." },
      "a symbolic link to ../..",
    ],
    [
      { _tag: "unresolved-relative-link", message: "gone", rawTarget: "../gone" },
      "a broken symbolic link to ../gone",
    ],
    [{ _tag: "absolute-link", rawTarget: "/fx/elsewhere" }, "an absolute symbolic link to"],
    [{ _tag: "entry", entryType: "directory" }, "a folder"],
    [{ _tag: "entry", entryType: "file" }, "a file"],
    [{ _tag: "entry", entryType: "special" }, "a special file"],
    [{ _tag: "access-failed", message: "denied", operation: "stat" }, "an entry Tack cannot read"],
  ])(
    "says what is in the way of a link (%o), what Tack would link, and the ways out",
    (observation, what) => {
      const { plan } = planOf("plan-before");
      const [unit, ...otherUnits] = plan.units;
      if (unit === undefined) throw new Error("The fixture has no unit.");
      const conflict = {
        _tag: "foreign-destination",
        addresses: [],
        destinationPath,
        observation: { ...observation, destinationPath },
      };
      const { flatText } = render({
        plan: {
          ...plan,
          units: [
            {
              ...unit,
              actions: [],
              conflicts: [conflict, { ...conflict, expectedTarget: "../../.ai/skills/localized" }],
            },
            ...otherUnits,
          ],
        },
      });
      expect(flatText).toContain(`foreign-destination: ${what}`);
      expect(flatText).toContain("is in the way. Tack never replaces it: `git rm` it");
      expect(flatText).toContain("is in the way; Tack would link ../../.ai/skills/localized.");
      expect(flatText).toContain("ignore Tack's links in .gitignore; then sync.");
    },
  );

  it("previews an adoption as work to apply", () => {
    const { plan } = planOf("plan-before");
    const [unit, ...otherUnits] = plan.units;
    const create = unit?.actions.find((action) => action._tag === "link-create");
    if (unit === undefined || create?._tag !== "link-create")
      throw new Error("The fixture has no link creation.");
    const { flatText, hints } = render({
      plan: {
        ...plan,
        units: [
          {
            ...unit,
            actions: [
              {
                _tag: "link-adopt",
                destinationPath: create.destinationPath,
                evidence: create.evidence,
                relativeTarget: create.relativeTarget,
              },
            ],
            summary: { ...unit.summary, adopt: 1, create: 0 },
          },
          ...otherUnits.map((other) => ({
            ...other,
            actions: [],
            summary: { ...other.summary, create: 0 },
          })),
        ],
      },
    });
    expect(flatText).toContain("1 to adopt");
    expect(flatText).toContain("already linked, record only");
    expect(hints).toContain("tack sync --project demo --apply");
  });

  it.each([
    [1, "1 item needs attention."],
    [2, "2 items need attention."],
  ])("agrees the verb with %i item(s) needing attention", (conflicts, statement) => {
    const { plan } = planOf("plan-before");
    const [unit, ...otherUnits] = plan.units;
    if (unit === undefined) throw new Error("The fixture has no unit.");
    const { flatText } = render({
      plan: {
        ...plan,
        units: [{ ...unit, summary: { ...unit.summary, conflict: conflicts } }, ...otherUnits],
      },
    });
    expect(flatText).toContain(statement);
  });
});
