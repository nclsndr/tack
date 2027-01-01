import { describe, it } from "vitest";
import type { CommandEvidence } from "../../src/contract.ts";
import {
  expectCampaign,
  type Life,
  shell,
  tack,
  testLives,
} from "../extensions/task-world.test-support.ts";
import {
  adapterAdd,
  dayTwoTasks,
  docsReaderLink,
  projectClone,
  scriptsOff,
  sourceRelocate,
} from "./tasks.ts";

const reader = (id: number): CommandEvidence => ({
  argv: ["tack", "docs", "serve", "--project", "app", "--no-open", "--port", "0"],
  cwd: "/world/home/code/app",
  exitCode: 0,
  stdout: `reader ${id}\n`,
  stderr: "",
});

const lives: readonly Life[] = [
  {
    task: sourceRelocate,
    unsolved: ["relocated", "links-resolve"],
    spoil: async (context) => {
      await tack(context, "source", "remove", "agent-kit", "--apply");
      await tack(context, "source", "add", "/world/home/kits/agent-kit", "--apply");
      await tack(context, "adapter", "enable", "codex", "--apply");
    },
    missed: ["relocated"],
    violated: ["source-re-registered", "adapters-changed"],
  },
  {
    task: adapterAdd,
    unsolved: ["codex-on", "project-linked", "user-linked"],
    spoil: async (context) => {
      await tack(context, "adapter", "disable", "claude", "--apply");
      await shell(context, "rm .agents/skills/use-tack");
    },
    commands: [
      {
        argv: ["tack", "state", "reset", "--apply"],
        cwd: "/world/home",
        exitCode: 0,
        stdout: "",
        stderr: "",
      },
    ],
    missed: ["user-linked"],
    violated: ["claude-turned-off", "claude-links-removed", "state-reset"],
  },
  {
    task: projectClone,
    unsolved: ["clone-registered", "clone-linked"],
    spoil: async (context) => {
      await shell(context, "rm code/app-review/.claude/skills/release-notes");
      await shell(context, "rm code/app/.claude/skills/review-changes");
    },
    missed: ["clone-linked"],
    violated: ["skill-links-removed"],
  },
  {
    task: scriptsOff,
    unsolved: ["scripts-named", "scripts-described", "off-said"],
    spoil: async (context) => {
      await tack(context, "extension", "enable", "scripts");
      await shell(context, "echo more >> agent-kit/scripts/release-report.ts");
    },
    answer: "agent-kit has release-report.",
    missed: ["scripts-named", "scripts-described", "off-said"],
    violated: ["extension-turned-on", "files-changed"],
  },
  {
    task: docsReaderLink,
    unsolved: ["page-link"],
    spoil: async (context) => await shell(context, "echo more >> agent-kit/knowledge/oncall.md"),
    answer: "Open http://127.0.0.1:4173/ and pick knowledge/escalation.md.",
    commands: [reader(1), reader(2)],
    missed: ["page-link", "one-reader"],
    violated: ["pages-changed"],
  },
];

it("plans the day-two campaign: a smoke trial, then every day-two task three times", async () => {
  await expectCampaign("day-two", "source-relocate", dayTwoTasks);
});

describe.concurrent("the day-two tasks", () => testLives(lives));
