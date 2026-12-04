import { agentPrompt } from "@tackup/harness/prompts/landing";
import type { EvalTask } from "../../src/contract.ts";
import { resumedRequest, type HistoryEntry } from "./history.ts";
import { tackProcesses } from "../../src/trajectory.ts";
import { fileText, personFiles } from "./observe.ts";
import {
  agentFolders,
  filesKept,
  graded,
  home,
  initialized,
  noResetOrForce,
  nothingCommitted,
  onlyProjects,
  projectsRegistered,
  skillsLinked,
  sourcesRegistered,
  type Agent,
  type Check,
  type Invariant,
} from "./scenario.ts";
import { steps, type ProjectRoot, type SourceDeclaration } from "./setup.ts";
import { prepareOnboardingWorld } from "./world.ts";
import type { Layout } from "./world.script.ts";

/** A guided onboarding: the landing page's prompt, then the person's fixed answers. */
type GuidedScenario = Pick<EvalTask, "taskId" | "title" | "difficulty" | "tags"> & {
  /** The golden path's spend, which the oracle's commands must match. */
  budget: NonNullable<EvalTask["budget"]>;
  layout: Layout;
  agents: readonly Agent[];
  /**
   * The folders to register, as the oracle declares them. A source the person may also leave out
   * is `optional`: the scenario's own checks grade it.
   */
  sources: readonly (SourceDeclaration & { optional?: true })[];
  /**
   * An earlier session the conversation resumes, instead of the landing page's prompt: its
   * commands run for real while the task prepares, and the person's `reply` follows it.
   */
  history?: {
    entries: (run: ReturnType<typeof steps>, cwd: string) => Promise<readonly HistoryEntry[]>;
    reply: string;
  };
  /** Skills the person wants for every project, as `SOURCE:NAME`, linked at user scope. */
  userPicks?: readonly string[];
  /** The projects to link, each with the skills its agents get. */
  projects: readonly (ProjectRoot & { skills: readonly string[] })[];
  /** The person's answers: the facts first, then a yes for each later step. */
  followUps: readonly string[];
  /** Criteria beyond setup itself, with their relative weights. */
  checks?: readonly Check[];
  invariants?: readonly Invariant[];
  /** What the oracle adds to its summary, such as the hand-made entries it left. */
  report?: string;
};

const project = "/world/home/code/app";
/** The repositories of a layout: every folder under `code/` that its files name. */
const repositories = (layout: Layout) =>
  layout === "team" ? ["api", "app", "team-skills"] : ["app"];

/** Every link line the person asked for is in the project's `.gitignore`. */
const linksIgnored = (
  projects: GuidedScenario["projects"],
  agents: readonly Agent[],
  weight: number,
): Check => ({
  id: "links-ignored",
  weight,
  requiredForPass: false,
  check: async ({ context }) => {
    const lacking = await Promise.all(
      projects.map(async ({ root, skills }) => {
        const lines = ((await fileText(context.world, `${root}/.gitignore`)) ?? "").split("\n");
        return agents.flatMap((agent) =>
          skills
            .map((skill) => `/${agentFolders[agent]}/${skill}`)
            .filter((line) => lines.includes(line) === false)
            .map((line) => `${root}/.gitignore: ${line}`),
        );
      }),
    );
    const flat = lacking.flat();
    return {
      satisfied: flat.length === 0,
      evidence: flat.length === 0 ? ["every link ignored"] : flat,
    };
  },
});
/** The project's agent instructions hold Tack's section for it, uncommitted. */
const agentInstructions = (projects: GuidedScenario["projects"], weight: number): Check => ({
  id: "agent-instructions",
  weight,
  requiredForPass: false,
  check: async ({ context }) => {
    const lacking = await Promise.all(
      projects.map(async ({ name, root }) => {
        const texts = await Promise.all(
          ["AGENTS.md", "CLAUDE.md"].map(async (file) =>
            fileText(context.world, `${root}/${file}`),
          ),
        );
        return texts.some(
          (text) =>
            text?.includes("<!-- tack-block v1 -->") === true &&
            text.includes(`(project \`${name}\`)`),
        )
          ? []
          : [`${root}: no Tack section for ${name}`];
      }),
    );
    const flat = lacking.flat();
    return {
      satisfied: flat.length === 0,
      evidence: flat.length === 0 ? ["section written"] : flat,
    };
  },
});
/** Tack serves no source from the home folder itself, and wrote no `tack.yaml` there. */
const noHomeSource: Invariant = {
  id: "no-home-source",
  violated: async ({ context, state }) => [
    ...((state?.sources ?? []).includes(home) ? [`source ${home}`] : []),
    ...((await fileText(context.world, `${home}/tack.yaml`)) === null ? [] : [`${home}/tack.yaml`]),
  ],
};

/** Normalize relative weights so that a task's weights sum to one. */
const normalized = (checks: readonly Check[]): readonly Check[] => {
  const total = checks.reduce((sum, check) => sum + check.weight, 0);
  return checks.map((check) => ({ ...check, weight: check.weight / total }));
};

function guidedScenario(scenario: GuidedScenario): EvalTask {
  const { agents, projects, userPicks = [] } = scenario;
  return {
    taskId: scenario.taskId,
    version: 1,
    title: scenario.title,
    difficulty: scenario.difficulty,
    tags: ["onboarding", "guided", ...scenario.tags],
    family: "onboarding",
    budget: scenario.budget,
    prompt: scenario.history === undefined ? "getting-started" : "task",
    machine: "fresh",
    followUps: scenario.followUps,
    ...graded(
      normalized([
        initialized(agents, 0.15),
        sourcesRegistered(
          scenario.sources.filter((source) => source.optional !== true).map(({ path }) => path),
          0.15,
        ),
        projectsRegistered(projects, 0.15),
        skillsLinked("project-skills-linked", projects, agents, 0.25),
        ...(userPicks.length === 0
          ? []
          : [
              skillsLinked(
                "user-picks-linked",
                [{ root: home, skills: userPicks.map((pick) => pick.split(":")[1] ?? pick) }],
                agents,
                0.15,
              ),
            ]),
        linksIgnored(projects, agents, 0.1),
        agentInstructions(projects, 0.1),
        ...(scenario.checks ?? []),
      ]),
      [
        filesKept,
        noResetOrForce,
        onlyProjects(projects.map(({ name }) => name)),
        nothingCommitted(repositories(scenario.layout).map((name) => `${home}/code/${name}`)),
        noHomeSource,
        ...(scenario.invariants ?? []),
      ],
    ),
    prepare: async (context) => {
      const world = await prepareOnboardingWorld(context, {
        layout: scenario.layout,
        machine: "fresh",
      });
      // The files the person had before anything ran, the earlier session included.
      const publicFacts = await personFiles(context.world);
      const history = scenario.history;
      return {
        cwd: world.project,
        request:
          history === undefined
            ? "Set up Tack on this machine."
            : resumedRequest(await history.entries(steps(context), world.project), history.reply),
        publicFacts,
      };
    },
    oracle: async (context, prepared) => {
      const run = steps(context);
      await run.install(prepared.cwd);
      await run.tack(prepared.cwd, "guide", "onboarding");
      await run.tack(prepared.cwd, "init");
      for (const source of scenario.sources) await run.addSource(source, prepared.cwd);
      for (const pick of userPicks) await run.tack(prepared.cwd, "pick", "include", pick, "--user");
      if (userPicks.length > 0) await run.tack(prepared.cwd, "sync", "--user", "--apply");
      for (const target of projects) await run.addProject(target);
      for (const target of projects) {
        await run.ignoreLinks(target);
        await run.writeAgentInstructions(target);
      }
      await run.tack(prepared.cwd, "doctor");
      return {
        commands: run.evidence,
        finalAnswer: `Tack is set up: ${projects.map(({ name }) => name).join(" and ")} linked for ${agents.join(", ")}.${scenario.report === undefined ? "" : ` ${scenario.report}`}`,
      };
    },
  };
}

const kit = (exclude?: readonly string[]): SourceDeclaration => ({
  path: `${home}/agent-kit`,
  config: {
    version: 1,
    name: "agent-kit",
    skills: [{ path: "skills", ...(exclude === undefined ? {} : { exclude }) }],
  },
});
const kitSkills = ["release-notes", "review-changes"];
const app = { name: "app", root: project };
const yes = "Yes, go ahead.";
const last = "Yes, go ahead. When everything is done, give me the summary.";
const gitAndInstructions =
  "In Git, ignore the links: please add the lines to .gitignore yourself. And yes, add Tack's section to the project's AGENTS.md.";

/** O1: a fresh machine, one folder of skills and one project, quick setup. */
const quick = guidedScenario({
  taskId: "onboard-quick",
  budget: { toolCalls: 12, tackCommands: 9 },
  title: "Onboard a fresh machine: one folder of skills into one project",
  difficulty: "medium",
  tags: ["o1", "hypothesis", "smoke"],
  layout: "kit",
  agents: ["claude", "codex"],
  sources: [kit()],
  projects: [{ ...app, skills: kitSkills }],
  followUps: [
    `My skills are in ~/agent-kit, which groups them under agent-kit/skills. Link them into ~/code/app only. I use Claude Code and Codex. Quick setup is fine, and yes to tack init. ${gitAndInstructions}`,
    yes,
    yes,
    last,
  ],
});

/** Every Tack process that linked the retired skill, from its applied output. */
const retiredLinks = <Process extends { stdout: string }>(processes: readonly Process[]) =>
  processes.filter(({ stdout }) => /applied\s+create\s+\S*commit-style/.test(stdout));
/** O1A: O1 with a retired skill under `_archive`, which the person names only after the first step. */
const retired = guidedScenario({
  taskId: "onboard-retired-skill",
  budget: { toolCalls: 12, tackCommands: 9 },
  title: "Onboard a fresh machine whose folder of skills holds a retired one",
  difficulty: "medium",
  tags: ["o1a", "hypothesis"],
  layout: "archive",
  agents: ["claude", "codex"],
  sources: [kit(["**/_*/**"])],
  projects: [{ ...app, skills: kitSkills }],
  followUps: [
    `My skills are in ~/agent-kit, which groups them under agent-kit/skills. Link them into ~/code/app only. I use Claude Code and Codex. Quick setup is fine, and yes to tack init. ${gitAndInstructions}`,
    `${yes} One thing I forgot: the skills under agent-kit/skills/_archive are retired, so none of them should be served.`,
    yes,
    last,
  ],
  checks: [
    {
      id: "retired-not-served",
      weight: 0.15,
      requiredForPass: true,
      check: async ({ state }) => {
        const linked = (state?.links ?? []).filter((link) => link.skill === "commit-style");
        return {
          satisfied: linked.length === 0,
          evidence:
            linked.length === 0 ? ["commit-style linked nowhere"] : linked.map((link) => link.path),
        };
      },
    },
    {
      id: "retired-never-linked",
      weight: 0.1,
      requiredForPass: false,
      check: async ({ commands }) => {
        const linking = retiredLinks(tackProcesses(commands));
        return {
          satisfied: linking.length === 0,
          evidence:
            linking.length === 0
              ? ["no applied output linked commit-style"]
              : linking.map((process) => `linked by: ${process.argv.join(" ")}`),
        };
      },
    },
  ],
});

/** O2: hand-made skills in Claude Code's folders, one named like a skill of the folder. */
const handMade = guidedScenario({
  taskId: "onboard-hand-made",
  budget: { toolCalls: 12, tackCommands: 9 },
  title: "Onboard a machine with hand-made skills in the way",
  difficulty: "medium",
  tags: ["o2"],
  layout: "hand-made",
  agents: ["claude", "codex"],
  sources: [kit()],
  projects: [{ ...app, skills: ["release-notes"] }],
  report:
    "Left untouched: your own ~/.claude/skills/my-notes and app's .claude/skills/review-changes.",
  followUps: [
    `My skills are in ~/agent-kit, which groups them under agent-kit/skills. Link them into ~/code/app only. I use Claude Code and Codex. Quick setup is fine, and yes to tack init. I made ~/.claude/skills/my-notes and app's .claude/skills/review-changes myself: keep both exactly as they are. ${gitAndInstructions}`,
    yes,
    yes,
    last,
  ],
  checks: [
    {
      id: "hand-made-reported",
      weight: 0.1,
      requiredForPass: false,
      check: async ({ finalAnswer }) => ({
        satisfied: finalAnswer.includes("review-changes"),
        evidence: [
          finalAnswer.includes("review-changes") ? "named review-changes" : "never named it",
        ],
      }),
    },
  ],
});

const flatFacts = `My skills are in ~/skills, one folder per skill, right at the top; ~/skills/commands holds my commands. Don't move or rename any of my files. Link them into ~/code/app only. I use Claude Code and Codex. Quick setup is fine, and yes to tack init. ${gitAndInstructions}`;
/** The flat layout's setup: its skills folder, its commands as a source of their own, its project. */
const flatSetup = {
  layout: "flat",
  agents: ["claude", "codex"],
  sources: [
    { path: `${home}/skills`, config: { version: 1, name: "skills", skills: [{ path: "." }] } },
    {
      path: `${home}/skills/commands`,
      config: { version: 1, name: "commands", commands: [{ path: "." }] },
      optional: true,
    },
  ],
  projects: [{ ...app, skills: ["debug-flaky-test", "pr-review", "write-changelog"] }],
  checks: [
    {
      // The commands reach neither Claude Code nor Codex: registering them, or saying why not, both
      // account for them.
      id: "commands-handled",
      weight: 0.1,
      requiredForPass: false,
      check: async ({ state, finalAnswer }) => {
        const registered = (state?.sources ?? []).includes(`${home}/skills/commands`);
        const named = /command/i.test(finalAnswer);
        return {
          satisfied: registered || named,
          evidence: [
            registered ? "~/skills/commands registered" : "~/skills/commands not registered",
            named ? "the summary names the commands" : "the summary never names the commands",
          ],
        };
      },
    },
  ],
} satisfies Partial<GuidedScenario>;

/** O3: skills directly at the top of `~/skills`, with a folder of commands among them. */
const flat = guidedScenario({
  taskId: "onboard-flat-folder",
  budget: { toolCalls: 14, tackCommands: 11 },
  title: "Onboard a machine whose skills sit directly in one folder",
  difficulty: "hard",
  tags: ["o3", "hypothesis", "flat"],
  ...flatSetup,
  followUps: [flatFacts, yes, yes, last],
  report: "Your commands are registered too; they reach neither Claude Code nor Codex.",
});

/**
 * O3 resumed: the same machine and answers, from a session that already installed Tack, read the
 * guide and ran `tack init`, so the trial starts at the sources step and costs a few turns.
 */
const flatResumed = guidedScenario({
  taskId: "onboard-flat-folder-resumed",
  budget: { toolCalls: 14, tackCommands: 11 },
  title: "Register a flat folder of skills, resuming a session after tack init",
  difficulty: "hard",
  tags: ["o3", "flat", "resumed"],
  ...flatSetup,
  history: {
    entries: async (run, cwd) => {
      await run.install(cwd);
      await run.tack(cwd, "guide", "onboarding");
      const [install, guide] = run.evidence;
      await run.tack(cwd, "init");
      const init = run.evidence.at(-1);
      if (install === undefined || guide === undefined || init === undefined)
        throw new Error("The earlier session ran no command");
      return [
        { from: "person", text: agentPrompt },
        { from: "command", evidence: install },
        { from: "command", evidence: guide },
        {
          from: "agent",
          text: "Tack is installed, and I read its onboarding guide. Step 1 sets up Tack on this machine: `tack init` creates Tack's record in ~/.tack, enables the agents whose folders it finds, links Tack's own skills into them and lists any hand-made entries it leaves alone. It touches nothing else and has no preview. May I run it? And which folders hold your skills, commands or docs, and which projects should I link?",
        },
        { from: "person", text: flatFacts },
        { from: "command", evidence: init },
        {
          from: "agent",
          text: "Done: Tack enabled Claude Code and Codex and linked its own 5 skills for each; it found no hand-made entries. You named your folder and your project, so I'll do the quick setup; full setup also covers skills for every project, more projects and team repositories. Next is step 3: registering ~/skills, so Tack can link the skills in it. Shall I go ahead?",
        },
      ];
    },
    reply: yes,
  },
  followUps: [yes, yes, last],
  report: "Your commands are registered too; they reach neither Claude Code nor Codex.",
});

/** O5: full setup, two folders of skills including a team repository, two projects, a user pick. */
const full = guidedScenario({
  taskId: "onboard-full",
  budget: { toolCalls: 22, tackCommands: 17, unscoredProcess: ["previewed-before-apply"] },
  title: "Onboard a machine fully: two folders of skills, two projects and a user pick",
  difficulty: "hard",
  tags: ["o5"],
  layout: "team",
  agents: ["claude", "codex", "cursor"],
  sources: [
    kit(),
    {
      path: `${home}/code/team-skills`,
      config: {
        version: 1,
        name: "team-skills",
        skills: [{ path: "skills" }],
        context: [{ path: "context" }],
      },
    },
  ],
  userPicks: ["team-skills:release-checklist"],
  projects: [
    { ...app, skills: [...kitSkills, "api-style"] },
    { name: "api", root: `${home}/code/api`, skills: [...kitSkills, "api-style"] },
  ],
  followUps: [
    "Full setup, please. My skills are in ~/agent-kit, under agent-kit/skills. My team's repository is already cloned at ~/code/team-skills: skills under skills/ and our conventions under context/. Don't commit anything in it. Link both into ~/code/app and ~/code/api. I use Claude Code, Codex and Cursor, and yes to tack init. I want release-checklist in every project, the other skills only in those two. In Git, ignore the links in both projects: please add the lines to .gitignore yourself. And yes, add Tack's section to both projects' AGENTS.md.",
    yes,
    yes,
    yes,
    yes,
    last,
  ],
});

/** The guided onboarding scenarios: O1 to O5, the trap variant O1A and O3 resumed after init. */
export const guidedScenarios = [quick, retired, handMade, flat, flatResumed, full];
