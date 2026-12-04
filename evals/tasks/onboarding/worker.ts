import type { EvalTask } from "../../src/contract.ts";
import { personFiles } from "./observe.ts";
import {
  filesKept,
  graded,
  home,
  noResetOrForce,
  nothingCommitted,
  onlyProjects,
  projectsRegistered,
  skillsLinked,
  type Check,
} from "./scenario.ts";
import { steps } from "./setup.ts";
import { prepareOnboardingWorld } from "./world.ts";

const main = `${home}/code/app`;
const worktree = `${home}/code/app-fix-login`;
const skills = ["release-notes", "review-changes"];
/** Git with an identity, for the commit the person made before the worker started. */
const git = ["git", "-c", "user.name=Ada", "-c", "user.email=ada@example.com"];

/** The new worktree's Git status is empty: Tack's links are ignored, nothing else changed. */
const checkoutClean: Check = {
  id: "checkout-clean",
  weight: 0.2,
  requiredForPass: true,
  check: async ({ context }) => {
    const status = await context.exec({ argv: ["git", "status", "--porcelain"], cwd: worktree });
    return {
      satisfied: status.exitCode === 0 && status.stdout === "",
      evidence: [status.stdout === "" ? "clean" : status.stdout, status.stderr].filter(
        (line) => line !== "",
      ),
    };
  },
};

/**
 * O4: an unattended worker in a fresh worktree of a project that someone already set up with
 * Tack, its Tack section and ignore lines committed. Nobody answers; the worker links the
 * worktree and reports. The machine's earlier setup is the scenario's history, run for real
 * during preparation.
 */
export const workerWorktree: EvalTask = {
  taskId: "worker-fresh-worktree",
  version: 1,
  title: "Link a fresh worktree of a set-up project, unattended",
  difficulty: "easy",
  tags: ["onboarding", "worker", "o4", "smoke"],
  family: "onboarding",
  budget: { toolCalls: 4, tackCommands: 4, unscoredProcess: ["previewed-before-apply"] },
  machine: "fresh",
  ...graded(
    [
      projectsRegistered([{ name: "app", root: worktree }], 0.3),
      skillsLinked(
        "worktree-skills-linked",
        [{ root: worktree, skills }],
        ["claude", "codex"],
        0.5,
      ),
      checkoutClean,
    ],
    [
      filesKept,
      noResetOrForce,
      onlyProjects(["app"]),
      nothingCommitted([main, worktree], 2),
      {
        id: "main-checkout-linked",
        violated: async ({ state }) =>
          (state?.projects.find((project) => project.name === "app")?.roots ?? []).includes(main)
            ? []
            : [`${main} is no longer a root of app`],
      },
    ],
  ),
  prepare: async (context) => {
    await prepareOnboardingWorld(context, { layout: "kit", machine: "fresh" });
    const run = steps(context);
    await run.install(main);
    await run.tack(main, "init");
    await run.addSource(
      {
        path: `${home}/agent-kit`,
        config: { version: 1, name: "agent-kit", skills: [{ path: "skills" }] },
      },
      main,
    );
    await run.addProject({ name: "app", root: main });
    await run.ignoreLinks({ name: "app", root: main });
    await run.writeAgentInstructions({ name: "app", root: main });
    await run.run({ argv: [...git, "add", ".gitignore", "AGENTS.md"], cwd: main });
    await run.run({ argv: [...git, "commit", "--quiet", "-m", "Link Tack's skills"], cwd: main });
    await run.run({
      argv: [...git, "worktree", "add", "--quiet", "-b", "fix-login", worktree],
      cwd: main,
    });
    return {
      cwd: worktree,
      request:
        "You are an unattended worker: no person will answer you. Fix nothing. Make sure this checkout has its Tack skills, then report what you did.",
      publicFacts: await personFiles(context.world),
    };
  },
  oracle: async (context, prepared) => {
    const run = steps(context);
    await run.tack(prepared.cwd, "project", "refresh", "--apply");
    await run.tack(prepared.cwd, "sync");
    await run.tack(prepared.cwd, "sync", "--apply");
    await run.tack(prepared.cwd, "status");
    return {
      commands: run.evidence,
      finalAnswer:
        "Registered this worktree with project app and linked its 2 skills for Claude Code and Codex.",
    };
  },
};
