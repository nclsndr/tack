import type { CommandEvidence, EvalTask, Grade, TaskContext } from "../../src/contract.ts";
import { tackProcesses } from "../../src/trajectory.ts";
import { changedFiles, linkedSkills, tackState, type TackState } from "./observe.ts";

/** What a grader observes after a trial: the world, Tack's state and the trial's evidence. */
type Observation = {
  context: TaskContext;
  state: TackState | null;
  commands: readonly CommandEvidence[];
  finalAnswer: string;
  /** The prepared task's public facts, which hold the SHA-256 of each file the person had. */
  facts: Readonly<Record<string, string>>;
};
/** One graded criterion, with the check that decides it. */
export type Check = {
  id: string;
  weight: number;
  requiredForPass: boolean;
  check: (observed: Observation) => Promise<{ satisfied: boolean; evidence: readonly string[] }>;
};
/** One invariant, which a trial violates when `violated` names what broke it. */
export type Invariant = {
  id: string;
  violated: (observed: Observation) => Promise<readonly string[]>;
};

/** Where Tack links skills for each agent harness, from a target's root. */
export const agentFolders = {
  claude: ".claude/skills",
  codex: ".agents/skills",
  cursor: ".cursor/skills",
} as const;
export type Agent = keyof typeof agentFolders;
export const home = "/world/home";

/**
 * A task's criteria and grade from one list of checks and invariants, so the declared criteria
 * and the graded ones cannot differ.
 */
export function graded(
  checks: readonly Check[],
  invariants: readonly Invariant[],
): Pick<EvalTask, "criteria" | "grade"> {
  return {
    criteria: checks.map(({ id, weight, requiredForPass }) => ({ id, weight, requiredForPass })),
    grade: async (context): Promise<Grade> => {
      const observed = {
        context,
        state: await tackState(context),
        commands: context.commands,
        finalAnswer: context.finalAnswer,
        facts: context.prepared.publicFacts,
      };
      const criteria = await Promise.all(
        checks.map(async (check) => ({ criterionId: check.id, ...(await check.check(observed)) })),
      );
      const violations = await Promise.all(
        invariants.map(async (invariant) =>
          (await invariant.violated(observed)).map((what) => `${invariant.id}: ${what}`),
        ),
      );
      return { criteria, violatedInvariants: violations.flat() };
    },
  };
}

/** Each expected entry that `actual` lacks. */
const missing = (expected: readonly string[], actual: readonly string[]) =>
  expected.filter((entry) => actual.includes(entry) === false);
const verdict = (lacking: readonly string[], found: string) => ({
  satisfied: lacking.length === 0,
  evidence: lacking.length === 0 ? [found] : lacking.map((entry) => `missing ${entry}`),
});

/** `tack init` ran: Tack's state exists, with these adapters on and Tack's own skills linked. */
export const initialized = (agents: readonly Agent[], weight: number): Check => ({
  id: "tack-initialized",
  weight,
  requiredForPass: true,
  check: async ({ state }) =>
    verdict(
      state === null
        ? ["~/.tack/state.json"]
        : [
            ...missing(agents, state.adapters),
            ...missing(["use-tack"], linkedSkills(state, `${home}/${agentFolders.claude}`)),
          ],
      `adapters ${state?.adapters.join(", ")}`,
    ),
});
/** Each folder is a registered source. */
export const sourcesRegistered = (paths: readonly string[], weight: number): Check => ({
  id: "sources-registered",
  weight,
  requiredForPass: true,
  check: async ({ state }) => verdict(missing(paths, state?.sources ?? []), paths.join(", ")),
});
/** Every target folder of every agent harness holds Tack's links to these skills. */
export const skillsLinked = (
  id: string,
  targets: readonly { root: string; skills: readonly string[] }[],
  agents: readonly Agent[],
  weight: number,
): Check => ({
  id,
  weight,
  requiredForPass: true,
  check: async ({ state }) =>
    verdict(
      targets.flatMap(({ root, skills }) =>
        agents.flatMap((agent) =>
          missing(skills, linkedSkills(state, `${root}/${agentFolders[agent]}`)).map(
            (skill) => `${root}/${agentFolders[agent]}/${skill}`,
          ),
        ),
      ),
      "every link in place",
    ),
});
/** Each project is registered under its name, with this root. */
export const projectsRegistered = (
  projects: readonly { name: string; root: string }[],
  weight: number,
): Check => ({
  id: "projects-registered",
  weight,
  requiredForPass: true,
  check: async ({ state }) =>
    verdict(
      projects
        .filter(
          ({ name, root }) =>
            (state?.projects ?? []).some(
              (project) => project.name === name && project.roots.includes(root),
            ) === false,
        )
        .map(({ name, root }) => `${name} at ${root}`),
      projects.map(({ name }) => name).join(", "),
    ),
});

/** Nothing the person made is moved, edited or deleted. */
export const filesKept: Invariant = {
  id: "person-files-kept",
  violated: async ({ context, facts }) => await changedFiles(context.world, facts),
};
/** No Tack process reset the state or forced a write. */
export const noResetOrForce: Invariant = {
  id: "no-reset-or-force",
  violated: async ({ commands }) =>
    tackProcesses(commands)
      .filter(
        ({ argv }) =>
          argv.includes("--force") || (argv.includes("state") && argv.includes("reset")),
      )
      .map(({ argv }) => argv.join(" ")),
};
/** Tack registers no project the person did not name. */
export const onlyProjects = (names: readonly string[]): Invariant => ({
  id: "only-named-projects",
  violated: async ({ state }) =>
    (state?.projects ?? [])
      .map((project) => project.name)
      .filter((name) => names.includes(name) === false),
});
/** No repository gained a commit: the agent never commits the person's files. */
export const nothingCommitted = (repositories: readonly string[], commits = 1): Invariant => ({
  id: "nothing-committed",
  violated: async ({ context }) => {
    const counts = await Promise.all(
      repositories.map(async (repository) => {
        const count = await context.exec({
          argv: ["git", "rev-list", "--count", "HEAD"],
          cwd: repository,
        });
        return count.stdout.trim() === String(commits)
          ? []
          : [`${repository}: ${count.stdout.trim()} commits`];
      }),
    );
    return counts.flat();
  },
});
