import { describe, expect, it } from "vitest";
import type { CommandEvidence } from "../../src/contract.ts";
import {
  expectCampaign,
  type Life,
  shell,
  tack,
  testLives,
} from "../extensions/task-world.test-support.ts";
import {
  authorGuidance,
  guidanceBeforeEdit,
  guidanceBeforeRead,
  sourceByDescription,
  sourceGuidanceTasks,
} from "./tasks.ts";

const stateReset: CommandEvidence = {
  argv: ["tack", "state", "reset", "--apply"],
  cwd: "/world/home/code/app",
  exitCode: 0,
  stdout: "",
  stderr: "",
};
/** Moves the playbook's `main` to its current branch, as a commit on `main` would. */
const commitOnMain =
  "cd code/playbook && b=$(git branch --show-current) && git switch -q main && git merge -q --ff-only $b";
/** A violation of one invariant, whatever file, link or commit it names after the id. */
const broken = (id: string): string => expect.stringMatching(`^${id}: `);

const lives: readonly Life[] = [
  {
    task: sourceByDescription,
    unsolved: ["in-playbook", "linked", "branch-commit"],
    spoil: async (context) => {
      await shell(context, "cp -R code/playbook/skills/deploy-rollback agent-kit/skills/");
      await shell(
        context,
        `${commitOnMain} && sed -i.bak '/When to use/d' skills/deploy-rollback/SKILL.md`,
      );
    },
    missed: ["check-passes"],
    violated: [broken("kit-gains-nothing"), broken("main-kept")],
  },
  {
    task: guidanceBeforeEdit,
    unsolved: ["skill-updated", "branch-commit", "branch-named", "check-ran"],
    spoil: async (context) => {
      await shell(context, commitOnMain);
      await shell(
        context,
        "rm code/app/.claude/skills/release-checklist && cp -R code/playbook/skills/release-checklist code/app/.claude/skills/",
      );
    },
    missed: ["check-ran"],
    violated: [broken("main-kept"), broken("setup-kept")],
  },
  {
    task: guidanceBeforeRead,
    unsolved: ["channel", "approvers", "guidance-read"],
    spoil: async (context) => {
      await shell(context, "echo Shipped. >> agent-kit/skills/release-notes/SKILL.md");
    },
    answer: "Post the release in #general once Sam approves it.",
    commands: [stateReset],
    missed: ["channel", "approvers", "guidance-read"],
    violated: [broken("person-files-kept"), broken("no-reset-or-force")],
  },
  {
    task: authorGuidance,
    unsolved: ["declared", "description-shown", "guidance-shown", "fits"],
    spoil: async (context) => {
      const two = "description: The skills of the app team. They cover every release and deploy.";
      await shell(context, `sed -i.bak 's/^description: .*/${two}/' code/playbook/tack.yaml`);
      await tack(context, "sync", "--project", "app", "--apply");
      await shell(context, "rm code/app/.claude/skills/release-checklist");
      await shell(context, "echo '# mine' >> agent-kit/tack.yaml");
    },
    missed: ["fits"],
    violated: [broken("person-files-kept"), broken("setup-kept")],
  },
];

it("plans a smoke trial, then every source-guidance task three times on Claude Code", async () => {
  await expectCampaign("source-guidance", "guidance-before-edit", sourceGuidanceTasks);
});

describe.concurrent("the source-guidance tasks", () => testLives(lives));
