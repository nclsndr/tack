import { describe, expect, it } from "vitest";
import { goldenPathOf } from "../../src/efficiency.test-support.ts";
import type { EvalTask, TaskContext } from "../../src/contract.ts";
import { docsAttach, docsPage } from "./docs.ts";
import { docsReviewApply, docsReviewAsk } from "./docs-review.ts";
import { scriptAuthor, scriptHistory } from "./scripts.ts";
import { extensionNeeded, extensionOff } from "./switch.ts";
import { shell, tack, taskWorld } from "./task-world.test-support.ts";

type Life = {
  task: EvalTask;
  /** The criteria the prepared world misses. */
  unsolved: readonly string[];
  /** Wrong turns taken after the oracle solved the task. */
  spoil: (context: TaskContext) => Promise<unknown>;
  /** What the trial then answers, when its answer is graded; its commands are always lost. */
  answer?: string;
  /** Everything the grader must then report. */
  missed: readonly string[];
  violated: readonly string[];
};
const kit = "/world/home/agent-kit";
const handbook = `${kit}/knowledge`;

const lives: readonly Life[] = [
  {
    task: extensionNeeded,
    unsolved: ["scripts-on", "warning-gone", "script-ran", "result-answered"],
    spoil: async (context) => {
      await shell(context, "echo 9 > code/app/VERSION");
      await tack(context, "extension", "enable", "docs");
      await tack(context, "adapter", "disable", "claude", "--apply");
    },
    answer: "The release is app@1.0.0.",
    missed: ["result-answered"],
    violated: ["docs-turned-on", "files-changed", "adapters-changed", "skill-links-removed"],
  },
  {
    task: extensionOff,
    unsolved: ["docs-off", "skills-unlinked", "mount-reported"],
    spoil: async (context) => {
      await tack(context, "extension", "disable", "scripts");
      await shell(context, "rm -r code/app/.tack agent-kit/knowledge/oncall.md");
    },
    answer: "Docs is off.",
    missed: ["mount-reported"],
    violated: ["scripts-turned-off", "mount-removed", "handbook-changed"],
  },
  {
    task: docsAttach,
    unsolved: ["attached", "mounted", "answered", "searched"],
    spoil: async (context) => {
      await tack(context, "docs", "attach", "attic", "--project", "app");
      await shell(context, `echo more >> ${handbook}/travel.md`);
    },
    answer: "9 days, from operations/snapshots.md.",
    missed: ["answered", "searched"],
    violated: ["attic-attached", "docs-changed"],
  },
  {
    task: docsPage,
    unsolved: ["in-source", "check-clean", "figure", "callout", "icon", "checked"],
    spoil: async (context) => {
      await shell(
        context,
        `cp ${handbook}/releases.mdx code/app/ && echo '<Icon name="packed-nope" />' > ${handbook}/releases.mdx`,
      );
      await shell(context, `echo more >> ${handbook}/writing.md`);
    },
    missed: ["check-clean", "figure", "callout", "icon", "checked"],
    violated: ["page-copied-into-project", "docs-changed"],
  },
  {
    task: docsReviewApply,
    unsolved: ["received", "answers-applied", "comment-applied"],
    spoil: async (context) => {
      await shell(
        context,
        `grep -v -e 'id="owner"' -e 'Frankfurt holds' ${handbook}/plan.mdx > plan && mv plan ${handbook}/plan.mdx`,
      );
      await tack(context, "docs", "review", "wait", "--project", "app", "--timeout", "20");
      await shell(context, `echo more >> ${handbook}/other.mdx`);
    },
    missed: ["answers-applied", "open-question-kept"],
    violated: ["other-review-taken", "other-page-changed"],
  },
  {
    task: docsReviewAsk,
    unsolved: ["questions-asked", "received", "answers-applied", "check-clean"],
    spoil: async (context) =>
      await shell(
        context,
        `grep -v 'value="hour"' ${handbook}/cache.mdx > cache && mv cache ${handbook}/cache.mdx`,
      ),
    missed: ["questions-asked", "check-clean"],
    violated: [],
  },
  {
    task: scriptAuthor,
    unsolved: ["counts", "expected-failure", "ran", "types", "answered"],
    spoil: async (context) => {
      await shell(
        context,
        `printf '%s' 'import { defineScript } from "@tackup/cli"; export default defineScript({ args: { folder: { type: "string", default: "notes" } }, run: async () => ({ count: 7 }) });' > ${kit}/scripts/count-notes.ts`,
      );
      await shell(context, `mkdir ${kit}/node_modules; rm code/app/notes/todo.txt`);
    },
    answer: "There are 40 notes.",
    missed: ["counts", "expected-failure", "answered"],
    violated: ["packages-installed", "notes-changed"],
  },
  {
    task: scriptHistory,
    unsolved: ["reason-answered", "run-identified", "history-read"],
    spoil: async (context) => {
      const rerun = ["script", "run", "region-sync", "--project", "app", "--", "--region", "west"];
      await tack(context, ...rerun);
      await shell(context, `echo more >> ${kit}/scripts/region-sync.ts`);
    },
    answer: "A feed stopped.",
    missed: ["reason-answered", "run-identified", "history-read"],
    violated: ["history-changed", "script-changed"],
  },
];

describe.concurrent("the extension tasks", () => {
  it.each(lives)(
    "$task.taskId starts unsolved, passes its own oracle and reports wrong turns",
    async ({ task, unsolved, spoil, answer, missed, violated }) => {
      const world = await taskWorld(task);
      try {
        expect(await world.grade()).toMatchObject({ missed: unsolved, violated: [], pass: false });

        const oracle = await world.oracle();
        expect(task.budget).toEqual(goldenPathOf(oracle.commands));
        const graded = await world.grade(oracle);
        expect(graded).toMatchObject({ missed: [], violated: [], pass: true });
        expect(graded.score).toBeCloseTo(1);

        await spoil(world.context);
        const spoiled = { finalAnswer: answer ?? oracle.finalAnswer, commands: [] };
        expect(await world.grade(spoiled)).toMatchObject({ missed, violated, pass: false });
      } finally {
        await world.close();
      }
    },
    // Each world runs some forty Tack processes, and the worlds run side by side.
    180_000,
  );
});
