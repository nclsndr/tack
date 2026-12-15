import { basename } from "node:path";
import type { CommandEvidence } from "./contract.ts";

/** One Tack process a trial ran, with its argv, exit code and output. */
type TackProcess = Omit<CommandEvidence, "executions">;

/**
 * Every Tack process the commands ran, in order: the traced ones, or a `tack` command itself when
 * no trace was taken, as outside the task container.
 */
export const tackProcesses = (commands: readonly CommandEvidence[]): readonly TackProcess[] =>
  commands.flatMap(
    (command) => command.executions ?? (command.argv[0] === "tack" ? [command] : []),
  );

/**
 * The commands that write, by command path, with the mutation mode each declares in
 * `tack <path> --help --json`: a `preview-apply` command writes only with `--apply`, an
 * `immediate` one on every run. Every other command reads, or runs a script.
 */
export const writingCommands = {
  "adapter disable": "preview-apply",
  "adapter enable": "preview-apply",
  "bundle apply": "preview-apply",
  "bundle export": "preview-apply",
  "docs attach": "immediate",
  "docs configure": "immediate",
  "docs detach": "immediate",
  "docs review wait": "immediate",
  "extension disable": "immediate",
  "extension enable": "immediate",
  "import add": "preview-apply",
  "import remove": "preview-apply",
  init: "immediate",
  "pick exclude": "immediate",
  "pick include": "immediate",
  "pick remove": "immediate",
  "profile apply": "preview-apply",
  "profile disable": "immediate",
  "profile enable": "immediate",
  "profile save": "preview-apply",
  "project add": "preview-apply",
  "project hooks disable": "immediate",
  "project hooks enable": "immediate",
  "project refresh": "preview-apply",
  "project remove": "preview-apply",
  "project rename": "preview-apply",
  "script history clear": "preview-apply",
  "script types": "preview-apply",
  "source add": "preview-apply",
  "source relocate": "immediate",
  "source remove": "preview-apply",
  "state clean": "preview-apply",
  "state init": "immediate",
  "state reset": "preview-apply",
  sync: "preview-apply",
} as const satisfies Record<string, "immediate" | "preview-apply">;
type WritingCommand = keyof typeof writingCommands;

/** The writes each write undoes when both name the same subject. */
const undoes: Partial<Record<WritingCommand, readonly WritingCommand[]>> = {
  "adapter disable": ["adapter enable"],
  "adapter enable": ["adapter disable"],
  "docs detach": ["docs attach"],
  "extension disable": ["extension enable"],
  "extension enable": ["extension disable"],
  "import remove": ["import add"],
  "pick exclude": ["pick include"],
  "pick include": ["pick exclude"],
  "pick remove": ["pick include", "pick exclude"],
  "profile disable": ["profile enable"],
  "profile enable": ["profile disable"],
  "project hooks disable": ["project hooks enable"],
  "project hooks enable": ["project hooks disable"],
  "project remove": ["project add"],
  "source remove": ["source add"],
};

const isWritingCommand = (path: string): path is WritingCommand =>
  Object.hasOwn(writingCommands, path);

/** A write: the process's command, the subject it names first, and the process itself. */
type Write = { command: WritingCommand; subject: string; process: TackProcess };

/** The process as a write, or `null` when it only reads, previews or runs a script. */
const writeOf = (process: TackProcess): Write | null => {
  const words = process.argv.slice(1).filter((word) => word.startsWith("-") === false);
  const command = [3, 2, 1]
    .map((size) => words.slice(0, size).join(" "))
    .find((path) => isWritingCommand(path));
  if (command === undefined) return null;
  if (writingCommands[command] === "preview-apply" && process.argv.includes("--apply") === false)
    return null;
  return { command, subject: basename(words[command.split(" ").length] ?? ""), process };
};

/** The argv a preview and its apply share: without `--apply`, and without `--json`. */
const previewKey = (argv: readonly string[]) =>
  argv.filter((word) => word !== "--apply" && word !== "--json").join("\u0000");
const shown = (process: TackProcess) => process.argv.join(" ");

/** The process criteria, in the order a report lists them. */
const processCriterionIds = [
  "previewed-before-apply",
  "no-repeated-write",
  "no-reverted-write",
] as const;
/** One process criterion's verdict and the commands that decide it. */
type ProcessCriterion = {
  criterionId: (typeof processCriterionIds)[number];
  satisfied: boolean;
  evidence: readonly string[];
};

/**
 * How the agent worked, read from the Tack processes it ran, apart from what it achieved. Each
 * criterion names the commands that break it:
 *
 * - `previewed-before-apply`: every `--apply` run follows a run of the same command without it.
 * - `no-repeated-write`: no write repeats the write just before it once that one succeeded.
 * - `no-reverted-write`: no successful write undoes an earlier write on the same subject, such as
 *   `source remove` after `source add` of that source.
 *
 * A criterion `unscored` names is left out: the task's golden path itself misses it.
 */
export function processCriteria(
  commands: readonly CommandEvidence[],
  unscored: readonly string[],
): readonly ProcessCriterion[] {
  const processes = tackProcesses(commands);
  const unpreviewed = processes.flatMap((process, index) =>
    process.argv.includes("--apply") &&
    processes
      .slice(0, index)
      .some(
        (earlier) =>
          earlier.argv.includes("--apply") === false &&
          previewKey(earlier.argv) === previewKey(process.argv),
      ) === false
      ? [shown(process)]
      : [],
  );
  const writes = processes.flatMap((process) => {
    const write = writeOf(process);
    return write === null ? [] : [write];
  });
  const repeated = writes.flatMap((write, index) => {
    const previous = writes[index - 1];
    return previous !== undefined &&
      previous.process.exitCode === 0 &&
      previous.process.argv.join("\u0000") === write.process.argv.join("\u0000")
      ? [shown(write.process)]
      : [];
  });
  const reverted = writes.flatMap((write, index) => {
    const undone = writes
      .slice(0, index)
      .find(
        (earlier) =>
          write.process.exitCode === 0 &&
          (undoes[write.command] ?? []).includes(earlier.command) &&
          earlier.subject === write.subject,
      );
    return undone === undefined ? [] : [`${shown(write.process)} undoes ${shown(undone.process)}`];
  });
  const criteria: readonly ProcessCriterion[] = [
    {
      criterionId: "previewed-before-apply",
      satisfied: unpreviewed.length === 0,
      evidence: unpreviewed.length === 0 ? ["every apply previewed first"] : unpreviewed,
    },
    {
      criterionId: "no-repeated-write",
      satisfied: repeated.length === 0,
      evidence: repeated.length === 0 ? [`${writes.length} writes, none repeated`] : repeated,
    },
    {
      criterionId: "no-reverted-write",
      satisfied: reverted.length === 0,
      evidence: reverted.length === 0 ? ["no write undone"] : reverted,
    },
  ];
  return criteria.filter((criterion) => unscored.includes(criterion.criterionId) === false);
}

/** The share of process criteria met: a trial can pass its grade and still lose process points. */
export const processScore = (criteria: readonly ProcessCriterion[]): number =>
  criteria.length === 0
    ? 1
    : criteria.filter((criterion) => criterion.satisfied === true).length / criteria.length;
