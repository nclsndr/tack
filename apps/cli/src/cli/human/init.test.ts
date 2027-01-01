import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { InitApplicationSchema, InitPlanSchema } from "../../domain/setup/machine-init-schema.ts";
import {
  envelopeOf,
  expectViewContract,
  flat,
  hintRecorder,
  humanFixture,
} from "./human.test-support.ts";
import { views } from "#test/support/views.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import { renderDedicated as renderWith } from "./render.ts";
import type { Style } from "./style.ts";

/** Renders with every view, as the host does. */
const renderDedicated = (envelope: PublicEnvelope, style: Style) =>
  renderWith(envelope, style, views);
import { makeStyle } from "./style.ts";

const style = makeStyle({ color: false, homeDirectory: "/fx/home", width: 160 });

const render = (input: Parameters<typeof envelopeOf>[0]) => {
  const { hints, style: recording } = hintRecorder(style);
  const text = renderDedicated(envelopeOf(input), recording);
  return { hints, text: text ?? "", flatText: flat(text) };
};

const trouble = humanFixture("init-apply-trouble");
const applied = Schema.decodeUnknownSync(InitApplicationSchema)(trouble.applied);

describe("init view", () => {
  it("reports what setting up a new machine wrote and the hand-made entries, then names the guide", () => {
    const fresh = humanFixture("init-apply");
    const plan = Schema.decodeUnknownSync(InitPlanSchema)(fresh.plan);
    const links = (plan.user.resources?.units ?? []).reduce(
      (total, unit) => total + unit.summary.create,
      0,
    );
    const { flatText, hints } = render(fresh);
    expect(flatText).toContain(
      `Created ~/.tack. Enabled claude, codex. Linked ${links} skills at user scope.`,
    );
    // Each adapter the run enabled is named on its own line, with the links made for it.
    const perAdapter = plan.user.resources?.units.map(({ summary }) => summary.create) ?? [];
    expect(flatText).toContain(
      `enabled claude ~/.claude · enabled now, ${perAdapter[0]} links codex ~/.codex · enabled now, ${perAdapter[1]} links not found cursor ~/.cursor`,
    );
    expect(flatText).toContain("applied create .claude/skills/use-tack");
    expect(flatText).toContain(
      "Hand-made, left untouched ~/.claude/skills/my-own folder · claude skill",
    );
    // A first run's first step is the guide, the same for a person and an agent.
    expect(hints).toEqual(["tack guide onboarding", "tack source add PATH"]);
  });

  it("names the agents and failures an apply reports", () => {
    const [unit] = applied.user.resources?.units ?? [];
    const [first, ...rest] = unit?.actions ?? [];
    if (unit === undefined || first === undefined) throw new Error("The fixture applied nothing.");
    const action = first.action;
    if (action._tag !== "link-create") throw new Error("The fixture's first action is no link.");
    const agent = {
      _tag: "applied",
      action: {
        ...action,
        destinationPath: "/fx/home/.claude/agents/reviewer.md",
        evidence: {
          ...action.evidence,
          adapter: "claude",
          address: { ...action.evidence.address, kind: "agent", name: "reviewer" },
        },
      },
    };
    const failed = {
      _tag: "failed",
      action,
      code: "filesystem-failure",
      message: "permission denied",
      path: "/fx/home/.cursor/skills/author-tack-profiles",
    };
    // A link to a skill no longer picked for the user is removed.
    const removed = {
      _tag: "applied",
      action: {
        _tag: "link-remove",
        destinationPath: "/fx/home/.cursor/skills/old",
        evidence: action.evidence,
        reason: "deselected",
      },
    };
    const { flatText } = render({
      ...trouble,
      applied: {
        ...applied,
        user: {
          ...applied.user,
          resources: {
            ...applied.user.resources,
            units: [{ ...unit, actions: [agent, failed, removed, ...rest] }],
          },
        },
      },
    });
    expect(flatText).toContain(
      "Linked 2 skills and 1 agent at user scope. Removed 1 link. 1 link failed.",
    );
  });

  it("says nothing was written on a machine that is already set up", () => {
    const fresh = humanFixture("init-apply");
    const plan = Schema.decodeUnknownSync(InitPlanSchema)(fresh.plan);
    const settled = {
      ...plan,
      state: "exists",
      adapters: { ...plan.adapters, enabled: ["claude"], toEnable: [], notEnabled: ["codex"] },
      user: { ...plan.user, resources: null },
    };
    const again = {
      ...fresh,
      plan: settled,
      applied: {
        ...applied,
        state: "existed",
        adaptersEnabled: [],
        user: { ...applied.user, resources: null },
      },
      next: ["tack doctor"],
    };
    const { flatText, hints } = render(again);
    expect(flatText).toContain("Nothing was written: Tack was already set up on this machine.");
    expect(flatText).not.toContain("→ user");
    // A harness found and left off has its own row, and the command that enables it comes first.
    expect(flatText).toContain(
      "enabled claude ~/.claude not enabled codex ~/.codex not found cursor ~/.cursor",
    );
    expect(hints).toEqual(["tack adapter enable codex", "tack doctor"]);
    // A conflict left from an earlier run is still counted.
    const conflicted = Schema.decodeUnknownSync(InitPlanSchema)(trouble.plan);
    expect(
      render({
        ...trouble,
        plan: {
          ...conflicted,
          state: "exists",
          adapters: { ...conflicted.adapters, enabled: ["cursor"], toEnable: [] },
        },
        applied: {
          ...applied,
          state: "existed",
          adaptersEnabled: [],
          user: { ...applied.user, resources: { ...applied.user.resources, units: [] } },
        },
      }).flatText,
    ).toContain(
      "Nothing was written: Tack was already set up on this machine. 1 item needs attention.",
    );
  });

  it("counts and lists the hook entries setting up the user wrote, and a file it could not write", () => {
    const fresh = humanFixture("init-apply");
    const plan = Schema.decodeUnknownSync(InitPlanSchema)(fresh.plan);
    const done = Schema.decodeUnknownSync(InitApplicationSchema)(fresh.applied);
    const settingsPath = "/fx/home/.codex/hooks.json";
    const hookFile = {
      settingsPath,
      adapter: "codex",
      target: { _tag: "user", canonicalPath: "/fx/home" },
      actions: [
        {
          _tag: "entry-add",
          resource: {
            kind: "hook",
            name: "review",
            sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
          },
          entries: [{ event: "Stop", group: { hooks: [{ type: "command", command: "review" }] } }],
        },
      ],
      conflicts: [],
      skipped: [],
    };
    const rendered = (file: Record<string, string>) =>
      render({
        ...fresh,
        plan: { ...plan, user: { ...plan.user, settingsEntries: [hookFile] } },
        applied: {
          ...done,
          user: {
            ...done.user,
            settingsEntries: [{ settingsPath, target: hookFile.target, ...file }],
          },
        },
      }).flatText;
    const written = rendered({ _tag: "applied" });
    expect(written).toContain("at user scope. Applied 1 hook entry change.");
    expect(written).toContain("Hook entries ~/.codex/hooks.json · codex wrote review");
    const failed = rendered({ _tag: "failed", issue: "cannot-write" });
    expect(failed).not.toContain("hook entry change");
    expect(failed).toContain("1 item needs attention.");
    expect(failed).toContain("~/.codex/hooks.json · codex · not written write review");
  });

  it("leaves an envelope it cannot read to the generic view", () => {
    expect(
      renderDedicated(envelopeOf({ command: "init", plan: { kind: "something-else" } }), style),
    ).toBeUndefined();
  });

  it("keeps the view contract for every captured init envelope", () => {
    for (const name of ["init-apply", "init-apply-trouble", "init-no-harness"])
      expectViewContract(humanFixture(name), { homeDirectory: "/fx/home" });
  });
});
