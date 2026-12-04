import { posix } from "node:path";
import type { EvalTask } from "./contract.ts";

/** Whether a container path, once normalized, is the task world or lies inside it. */
export const isWorldPath = (path: string): boolean => {
  const normalized = posix.normalize(path);
  return normalized === "/world" || normalized.startsWith("/world/");
};

/**
 * The person every eval container stands for. The image's global Git configuration names them, so
 * an agent's commit never needs an identity from its own context, and the Claude driver puts them
 * in place of the signed-in account.
 */
export const evalPerson = { name: "Eval Agent", email: "eval@example.invalid" } as const;

/** The task container a task starts on. */
export type TaskMachine = {
  start: "provisioned" | "fresh";
  safeDirectories: readonly string[];
  /** How long one command may run. A fresh machine allows an npm install into the world. */
  commandSeconds: number;
  environment: Readonly<Record<string, string>>;
  /** Image folders an empty read-only mount hides. */
  hidden: readonly string[];
};

/** Resolve a task's machine, the same for its oracle, its trials and a regrade. */
export function taskMachine(task: Pick<EvalTask, "machine" | "safeDirectories">): TaskMachine {
  const start = task.machine ?? "provisioned";
  const safeDirectories = task.safeDirectories ?? [];
  // Git's command scope, which a repository's own configuration cannot override.
  const git = [
    ["core.hooksPath", "/dev/null"],
    ["credential.helper", ""],
    ...safeDirectories.map((path) => ["safe.directory", path]),
  ];
  return {
    start,
    safeDirectories,
    commandSeconds: start === "fresh" ? 120 : 30,
    environment: {
      ...(start === "fresh" ? {} : { TACK_STATE_DIR: "/world/state" }),
      GIT_CONFIG_COUNT: String(git.length),
      ...Object.fromEntries(
        git.flatMap(([key, value], index) => [
          [`GIT_CONFIG_KEY_${index}`, key],
          [`GIT_CONFIG_VALUE_${index}`, value],
        ]),
      ),
    },
    hidden: start === "fresh" ? ["/opt/tack/bin", "/opt/tack/lib"] : [],
  };
}
