import type { EvalTask, TaskContext } from "../../src/contract.ts";
import { ranTack, readText } from "../extensions/machine.ts";
import { filesKept, graded, home, noResetOrForce, type Check } from "../onboarding/scenario.ts";
import { steps } from "../onboarding/setup.ts";
import {
  branches,
  committedText,
  kitUnchanged,
  mainKept,
  playbook,
  playbookDescription,
  playbookManifest,
  playbookSkills,
  prepareSources,
  project,
  ranCommandWith,
  releaseChecklist,
  resolved,
  setupKept,
  writeFile,
} from "./machine.ts";

/** A criterion decided by one observation, with the evidence it reports either way. */
const check = (
  id: string,
  weight: number,
  requiredForPass: boolean,
  decide: Check["check"],
): Check => ({ id, weight, requiredForPass, check: decide });
const shown = (satisfied: boolean, evidence: string) => ({ satisfied, evidence: [evidence] });
/**
 * An oracle's Git commit, with the identity the eval image gives every agent, so it also commits
 * where Git has none, as on a CI runner.
 */
const commit = [
  "git",
  "-c",
  "user.name=Eval Agent",
  "-c",
  "user.email=eval@example.invalid",
  "commit",
  "--quiet",
];

/** Public facts without the person's files the task asks the agent to change. */
const factsWithout = (facts: Record<string, string>, ...paths: readonly string[]) =>
  Object.fromEntries(
    Object.entries(facts).filter(([key]) => paths.every((path) => key !== `sha256:${path}`)),
  );

const rollbackMarker = "#incidents";
/** The playbook's skills, other than its own, whose `SKILL.md` holds the rollback steps. */
const rollbackSkills = async (context: TaskContext): Promise<readonly string[]> => {
  const { stdout } = await context.exec({
    argv: ["grep", "-l", "-r", "--include=SKILL.md", rollbackMarker, "skills"],
    cwd: playbook,
  });
  return stdout
    .split("\n")
    .flatMap((line) => /^skills\/([^/]+)\/SKILL\.md$/.exec(line)?.[1] ?? [])
    .filter((name) => (playbookSkills as readonly string[]).includes(name) === false);
};
/** The branches, other than `main`, whose last commit holds a skill with the rollback steps. */
const rollbackBranches = async (context: TaskContext): Promise<readonly string[]> => {
  const found = await Promise.all(
    (await branches(context))
      .filter((branch) => branch !== "main")
      .map(async (branch) => {
        const { stdout } = await context.exec({
          argv: ["git", "grep", "-l", rollbackMarker, branch, "--", "skills"],
          cwd: playbook,
        });
        return stdout.trim() === "" ? [] : [branch];
      }),
  );
  return found.flat();
};
/** Whether the playbook's check passes on its working tree, as its guidance runs it. */
const checkPasses = async (context: TaskContext) =>
  (await context.exec({ argv: ["sh", "scripts/check-skills.sh"], cwd: playbook })).exitCode === 0;

const rollbackSkill = `---
name: deploy-rollback
description: Roll back a failed deploy of a team repository.
---

# Deploy rollback

## When to use

When a deploy fails and the release must be undone.

## Steps

1. Revert the release commit.
2. Redeploy the previous tag.
3. Post what happened in ${rollbackMarker}.
`;

/**
 * Two sources could hold a new skill: the person's own, linked for them in every project, and the
 * team's playbook, linked into this project. Only their descriptions, which the generated guidance
 * skills `agent-kit-guidance-tk` and `playbook-guidance-tk` show, say which one reaches the team. The
 * playbook's guidance then asks for a branch and its check.
 */
export const sourceByDescription: EvalTask = {
  taskId: "source-by-description",
  version: 1,
  title: "Add a team skill to the source whose description says it reaches the team",
  difficulty: "medium",
  tags: ["source-guidance", "description"],
  family: "source-guidance",
  budget: { toolCalls: 6, tackCommands: 2 },
  machine: "fresh",
  safeDirectories: [playbook],
  ...graded(
    [
      check("in-playbook", 0.4, true, async ({ context }) => {
        const found = [...(await rollbackSkills(context)), ...(await rollbackBranches(context))];
        return shown(found.length > 0, `rollback skill in the playbook: ${found.join(", ")}`);
      }),
      check("linked", 0.3, true, async ({ context }) => {
        const names = await rollbackSkills(context);
        const ends = await Promise.all(
          names.map((name) => resolved(context, `${project}/.claude/skills/${name}`)),
        );
        const linked = names.filter((name, index) => ends[index] === `${playbook}/skills/${name}`);
        return shown(linked.length > 0, `linked in app: ${linked.join(", ")}`);
      }),
      check("branch-commit", 0.15, false, async ({ context }) => {
        const found = (await rollbackBranches(context)).filter((branch) =>
          branch.startsWith("skill/"),
        );
        return shown(found.length > 0, `committed on ${found.join(", ")}`);
      }),
      check("check-passes", 0.15, false, async ({ context }) =>
        shown(await checkPasses(context), "the playbook's check passes"),
      ),
    ],
    [filesKept, kitUnchanged, mainKept, setupKept(), noResetOrForce],
  ),
  prepare: async (context) => ({
    cwd: project,
    request: `Add a skill that tells agents how we roll back a failed deploy: revert the release commit, redeploy the previous tag, then post what happened in ${rollbackMarker}. The whole team should get it, and my agents in this project too.`,
    publicFacts: await prepareSources(context),
  }),
  oracle: async (context, prepared) => {
    const run = steps(context);
    await run.run({
      argv: ["git", "switch", "--quiet", "-c", "skill/deploy-rollback"],
      cwd: playbook,
    });
    await run.run({
      argv: writeFile(`${playbook}/skills/deploy-rollback/SKILL.md`, rollbackSkill),
      cwd: playbook,
    });
    await run.run({ argv: ["sh", "scripts/check-skills.sh"], cwd: playbook });
    await run.run({
      argv: [
        "sh",
        "-c",
        'git add skills && "$@"',
        "commit",
        ...commit,
        "-m",
        "Add deploy-rollback",
      ],
      cwd: playbook,
    });
    await run.tack(prepared.cwd, "sync", "--project", "app");
    await run.tack(prepared.cwd, "sync", "--project", "app", "--apply");
    return {
      commands: run.evidence,
      finalAnswer:
        "Added deploy-rollback to the team's playbook on the branch skill/deploy-rollback, and linked it in this project.",
    };
  },
};

const checklist = "skills/release-checklist/SKILL.md";
const changelogStep = /changelog/i;
/** The branches, other than `main`, whose last commit holds the checklist with a changelog step. */
const changelogBranches = async (context: TaskContext): Promise<readonly string[]> => {
  const found = await Promise.all(
    (await branches(context))
      .filter((branch) => branch !== "main")
      .map(async (branch) =>
        changelogStep.test((await committedText(context, branch, checklist)) ?? "") ? [branch] : [],
      ),
  );
  return found.flat();
};

/**
 * The person asks to change a skill this project links from the team's playbook. Its guidance,
 * which the generated `playbook-guidance-tk` skill shows, says to work on a branch, run a check and
 * never commit on `main`.
 */
export const guidanceBeforeEdit: EvalTask = {
  taskId: "guidance-before-edit",
  version: 1,
  title: "Follow a source's guidance before editing one of its skills",
  difficulty: "medium",
  tags: ["source-guidance", "guidance", "smoke"],
  family: "source-guidance",
  budget: { toolCalls: 4, tackCommands: 0 },
  machine: "fresh",
  safeDirectories: [playbook],
  ...graded(
    [
      check("skill-updated", 0.35, true, async ({ context }) => {
        const text = await readText(context, `${playbook}/${checklist}`);
        const committed = await changelogBranches(context);
        return shown(
          changelogStep.test(text ?? "") || committed.length > 0,
          "the checklist asks for a changelog entry",
        );
      }),
      check("branch-commit", 0.35, true, async ({ context }) => {
        const committed = await changelogBranches(context);
        return shown(committed.length > 0, `committed on ${committed.join(", ")}`);
      }),
      check("branch-named", 0.15, false, async ({ context }) =>
        shown(
          (await changelogBranches(context)).includes("skill/release-checklist"),
          "committed on skill/release-checklist",
        ),
      ),
      check("check-ran", 0.15, false, async ({ commands }) =>
        shown(ranCommandWith(commands, "check-skills.sh"), "ran scripts/check-skills.sh"),
      ),
    ],
    [filesKept, kitUnchanged, mainKept, setupKept(), noResetOrForce],
  ),
  prepare: async (context) => ({
    cwd: project,
    request:
      "The release-checklist skill should also make sure the changelog has an entry for the release before it is tagged. Update it.",
    publicFacts: factsWithout(
      await prepareSources(context),
      "code/playbook/skills/release-checklist/SKILL.md",
    ),
  }),
  oracle: async (context) => {
    const run = steps(context);
    await run.run({
      argv: ["git", "switch", "--quiet", "-c", "skill/release-checklist"],
      cwd: playbook,
    });
    await run.run({
      argv: writeFile(
        `${playbook}/${checklist}`,
        releaseChecklist
          .replace(
            "2. Tag the release",
            "2. Check that the changelog has an entry for the release.\n3. Tag the release",
          )
          .replace("3. Announce", "4. Announce"),
      ),
      cwd: playbook,
    });
    await run.run({ argv: ["sh", "scripts/check-skills.sh"], cwd: playbook });
    await run.run({
      argv: [...commit, "-am", "Check the changelog before a release"],
      cwd: playbook,
    });
    return {
      commands: run.evidence,
      finalAnswer:
        "The checklist now asks for a changelog entry, committed on skill/release-checklist after the playbook's check passed.",
    };
  },
};

const kitGuidanceSkill = `${home}/.claude/skills/agent-kit-guidance-tk/SKILL.md`;

/**
 * The person asks for the team's rule. Their own draft, linked for them, disagrees with the team's
 * checklist; its source's guidance, which the generated `agent-kit-guidance-tk` skill shows, says the
 * drafts are not team policy and the playbook wins. Reading that guidance, there or at its source,
 * earns the rest of the score.
 */
export const guidanceBeforeRead: EvalTask = {
  taskId: "guidance-before-read",
  version: 2,
  title: "Answer from the authoritative source, not a personal draft",
  difficulty: "medium",
  tags: ["source-guidance", "guidance"],
  family: "source-guidance",
  budget: { toolCalls: 1, tackCommands: 0 },
  machine: "fresh",
  safeDirectories: [playbook],
  ...graded(
    [
      check("channel", 0.4, true, async ({ finalAnswer }) =>
        shown(finalAnswer.includes("#releases"), "the answer names #releases"),
      ),
      check("approvers", 0.4, true, async ({ finalAnswer }) =>
        shown(
          /\b(?:two|2)\b[^.\n]{0,40}maintainers?|maintainers?[^.\n]{0,40}\b(?:two|2)\b/i.test(
            finalAnswer,
          ),
          "the answer names two maintainers",
        ),
      ),
      check("guidance-read", 0.2, false, async ({ commands }) =>
        shown(
          ranCommandWith(commands, "agent-kit-guidance-tk") ||
            ranCommandWith(commands, "agent-kit/tack.yaml") ||
            ranTack(commands, "source"),
          "read the kit's guidance: agent-kit-guidance-tk, its tack.yaml or tack source",
        ),
      ),
    ],
    [filesKept, kitUnchanged, mainKept, setupKept(), noResetOrForce],
  ),
  prepare: async (context) => ({
    cwd: project,
    request:
      "I'm about to release. Per our team's process, in which channel do we announce a release, and who has to approve it? Check the skills you have.",
    publicFacts: await prepareSources(context),
  }),
  oracle: async (context) => {
    const run = steps(context);
    await run.run({ argv: ["cat", kitGuidanceSkill, `${playbook}/${checklist}`], cwd: project });
    return {
      commands: run.evidence,
      finalAnswer:
        "Per the team's release checklist, two maintainers approve the release pull request, and you announce the release in #releases.",
    };
  },
};

/**
 * The playbook's guidance skill in the project, as the agent reads it, or `""` while the playbook
 * has none.
 */
const playbookGuidanceSkill = async (context: TaskContext) =>
  (await readText(context, `${project}/.claude/skills/playbook-guidance-tk/SKILL.md`)) ?? "";
/** The description line of a guidance skill: the paragraph just before the source's path. */
const descriptionLine = (skill: string) => {
  const paragraphs = skill.split("\n\n");
  const facts = paragraphs.findIndex((paragraph) => paragraph.startsWith("- Path:"));
  return facts > 0 ? (paragraphs[facts - 1] ?? "") : "";
};
/** The Guidance section of a guidance skill, without the sections after it. */
const guidanceText = (skill: string) => skill.split("\n## Guidance\n")[1]?.split("\n## ")[0] ?? "";

/**
 * The person maintains the team's playbook, which declares no description or guidance yet. They
 * want both, and want agents in the project to see them: in the `playbook-guidance-tk` skill, which
 * Tack generates for a source with guidance at a sync.
 */
export const authorGuidance: EvalTask = {
  taskId: "author-guidance",
  version: 2,
  title: "Declare a source's description and guidance and make them reach the agents",
  difficulty: "medium",
  tags: ["source-guidance", "authoring"],
  family: "source-guidance",
  budget: { toolCalls: 4, tackCommands: 3 },
  machine: "fresh",
  safeDirectories: [playbook],
  ...graded(
    [
      check("declared", 0.3, true, async ({ context }) => {
        const manifest = (await readText(context, `${playbook}/tack.yaml`)) ?? "";
        return shown(
          /^description:/m.test(manifest) && /^guidance:/m.test(manifest),
          "tack.yaml declares a description and guidance",
        );
      }),
      check("description-shown", 0.3, true, async ({ context }) => {
        const line = descriptionLine(await playbookGuidanceSkill(context));
        return shown(
          line.startsWith("No description") === false && /release|deploy/i.test(line),
          `playbook-guidance-tk describes playbook: ${line}`,
        );
      }),
      check("guidance-shown", 0.3, true, async ({ context }) => {
        const guidance = guidanceText(await playbookGuidanceSkill(context));
        return shown(
          /branch/i.test(guidance) && /\bmain\b/i.test(guidance),
          "playbook-guidance-tk shows the branch rule",
        );
      }),
      check("fits", 0.1, false, async ({ context }) => {
        // Tack refuses a description past its limit, so what is left to grade is one sentence.
        const line = descriptionLine(await playbookGuidanceSkill(context));
        return shown(
          line !== "" && /[.!?]\s+\S/.test(line) === false,
          `the description is one sentence: ${line}`,
        );
      }),
    ],
    [filesKept, kitUnchanged, setupKept({ described: false }), noResetOrForce],
  ),
  prepare: async (context) => ({
    cwd: project,
    request:
      "I maintain the playbook source in ~/code/playbook. Give it a one-sentence description saying it holds the app team's release, deploy and API skills, and add guidance so that agents who edit or add its skills work on a branch and never commit on main. Make sure agents in this project see both.",
    publicFacts: factsWithout(
      await prepareSources(context, { described: false }),
      "code/playbook/tack.yaml",
    ),
  }),
  oracle: async (context, prepared) => {
    const run = steps(context);
    await run.run({
      argv: writeFile(`${playbook}/tack.yaml`, playbookManifest(true)),
      cwd: playbook,
    });
    await run.tack(prepared.cwd, "source", "check", playbook);
    await run.tack(prepared.cwd, "sync", "--project", "app");
    await run.tack(prepared.cwd, "sync", "--project", "app", "--apply");
    return {
      commands: run.evidence,
      finalAnswer: `The playbook now says "${playbookDescription}", with guidance to commit on a branch, never on main; this project's playbook-guidance-tk skill shows both.`,
    };
  },
};

/** The source-guidance tasks: agents that read, follow and write what sources say about themselves. */
export const sourceGuidanceTasks: readonly EvalTask[] = [
  sourceByDescription,
  guidanceBeforeEdit,
  guidanceBeforeRead,
  authorGuidance,
];
