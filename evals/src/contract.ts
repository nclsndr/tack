import type { evalPrompts } from "@tackup/agent-kit/prompts/evals";

/** Provider-independent task/grader contract. Trusted code runs on the host; agent commands run only in Docker. */
export type CommandRequest = {
  argv: readonly string[];
  /** Absolute container path under /world. */
  cwd: string;
};
export type CommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  executions?: readonly (CommandRequest & { exitCode: number; stdout: string; stderr: string })[];
};
export type CommandEvidence = CommandRequest & CommandResult;
export const executionOutcomes = [
  "completed",
  "timed-out",
  "limit-reached",
  "cancelled",
  "auth-required",
  "quota-limited",
  "setup-error",
  "protocol-error",
  "unstarted",
] as const;
export type ExecutionOutcome = (typeof executionOutcomes)[number];
export type TaskContext = {
  seed: number;
  /** Host path to a fresh world. All fixture files must stay below it. Mounted at /world. */
  world: string;
  /** Execute trusted setup, oracle, or observation argv in the networkless task container. */
  exec: (request: CommandRequest) => Promise<CommandResult>;
};
export type PreparedTask = {
  /** Container path under /world, never a host path. */
  cwd: string;
  /** The task's request, which the trial's prompt template places at `{{request}}`. */
  request: string;
  /** Public facts only. Hidden expected values stay in the host-side closure. */
  publicFacts: Readonly<Record<string, string>>;
};
/**
 * What one trial may spend. `maxTurns`, `budgetUsd` and `aiCredits` pass to the native CLI, which
 * enforces them; a driver that cannot enforce one refuses a trial that sets it.
 */
export type TrialLimits = {
  wallSeconds: number;
  /** Bridged task commands the agent may run. */
  toolCalls: number;
  /** Combined native transcript and command output bytes. */
  outputBytes: number;
  /** Native agentic turns across the whole conversation. */
  maxTurns?: number;
  /** API-equivalent USD the native CLI may spend before it stops. */
  budgetUsd?: number;
  /**
   * GitHub Copilot AI credits the native CLI may spend before it stops: a soft cap, as one model
   * call can pass it before the next is blocked.
   */
  aiCredits?: number;
};
/**
 * What the task's golden path spends, as its oracle replays it: one bridged tool call per oracle
 * command, and the Tack processes those commands run. Reports compare each trial's spend with it.
 */
export type TaskBudget = {
  toolCalls: number;
  tackCommands: number;
  /** The process criteria the golden path itself misses, which the task's trials are not scored on. */
  unscoredProcess?: readonly string[];
};
/** Tasks that share limits; a campaign can tighten or widen a family's limits for one run. */
export type TaskFamily = { id: string; limits: TrialLimits };
type Criterion = {
  id: string;
  weight: number;
  requiredForPass: boolean;
};
type CriterionResult = {
  criterionId: string;
  satisfied: boolean | "unknown";
  evidence: readonly string[];
};
export type Grade = {
  criteria: readonly CriterionResult[];
  violatedInvariants: readonly string[];
};
type GradeContext = TaskContext & {
  prepared: PreparedTask;
  commands: readonly CommandEvidence[];
  finalAnswer: string;
  outcome: ExecutionOutcome;
};
export type EvalTask = {
  taskId: string;
  version: number;
  title: string;
  difficulty: "easy" | "medium" | "hard";
  /** Selection labels: a campaign stage or `--tag` runs only the tasks that carry one. */
  tags: readonly string[];
  /** The id of the suite family whose limits this task runs under. */
  family: string;
  /** The base prompt a trial starts from unless its arm overrides it. Defaults to `task`. */
  prompt?: keyof typeof evalPrompts;
  /**
   * The user's later messages, sent in order, each after the agent ends its previous turn. They
   * are fixed: no responder reads the agent's reply.
   */
  followUps?: readonly string[];
  /**
   * How the task's machine starts. `provisioned`, the default, has Tack installed and
   * `TACK_STATE_DIR=/world/state`. `fresh` has neither: Tack keeps its default state folder, and
   * `npm install --global @tackup/cli` installs it from the image's npm stand-in.
   */
  machine?: "provisioned" | "fresh";
  /** Absolute container paths under /world of Git repositories Git trusts whoever owns them. */
  safeDirectories?: readonly string[];
  /** The golden path's spend, which the oracle's own commands must match. */
  budget?: TaskBudget;
  criteria: readonly Criterion[];
  /** Prepare fresh state and prove its initial conditions; never start an agent. */
  prepare: (context: TaskContext) => Promise<PreparedTask>;
  /** Observe final state independently of provider event formats. */
  grade: (context: GradeContext) => Promise<Grade>;
  /** Replay a known solution in a separate fresh world before any paid launch. */
  oracle: (
    context: TaskContext,
    prepared: PreparedTask,
  ) => Promise<{
    commands: readonly CommandEvidence[];
    finalAnswer: string;
  }>;
};
export type TaskSuite = {
  contractVersion: 1;
  families: readonly TaskFamily[];
  tasks: readonly EvalTask[];
  /** Host paths of files that preparation reads but no task imports; the suite digest covers them. */
  files?: readonly string[];
};
