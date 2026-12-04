import type { CommandEvidence, CommandRequest, TaskContext } from "../../src/contract.ts";

/** A folder to register, with the declaration `tack source add --config` writes into it. */
export type SourceDeclaration = {
  path: string;
  config: { version: 1; name: string } & Record<string, unknown>;
};
/** A project to register and link, by name and repository root. */
export type ProjectRoot = { name: string; root: string };

/**
 * Runs one onboarding step in the task container and keeps its evidence. A failing step throws,
 * unless `allowed` lists its exit code, such as a `! partial` result that the step expects.
 */
export function steps(context: TaskContext) {
  const evidence: CommandEvidence[] = [];
  const run = async (request: CommandRequest, allowed: readonly number[] = [0]) => {
    const result = await context.exec(request);
    evidence.push({ ...request, ...result });
    if (allowed.includes(result.exitCode) === false)
      throw new Error(
        `Onboarding step ${request.argv.join(" ")} exited ${result.exitCode}: ${result.stdout}${result.stderr}`,
      );
    return result.stdout;
  };
  /** Appends text to a file of the world, creating it, as an agent does with a shell. */
  const append = (path: string, text: string, cwd: string) =>
    run({ argv: ["sh", "-c", 'printf "%s" "$1" >> "$2"', "sh", text, path], cwd });
  return {
    evidence,
    run,
    install: (cwd: string) => run({ argv: ["npm", "install", "--global", "@tackup/cli"], cwd }),
    tack: (cwd: string, ...args: readonly string[]) => run({ argv: ["tack", ...args], cwd }),
    /** Previews then registers a source. */
    addSource: async ({ path, config }: SourceDeclaration, cwd: string) => {
      const declared = ["source", "add", path, "--config", JSON.stringify(config)];
      await run({ argv: ["tack", ...declared], cwd });
      return await run({ argv: ["tack", ...declared, "--apply"], cwd });
    },
    /** Previews then registers and links a project; hand-made entries in the way are partial. */
    addProject: async ({ name, root }: ProjectRoot) => {
      await run({ argv: ["tack", "project", "add", name], cwd: root }, [0, 1]);
      return await run({ argv: ["tack", "project", "add", name, "--apply"], cwd: root }, [0, 1]);
    },
    /** Adds the lines `tack status --details` prints for the project's `.gitignore`. */
    ignoreLinks: async ({ name, root }: ProjectRoot) => {
      const details = await run(
        {
          argv: ["tack", "status", "--project", name, "--details"],
          cwd: root,
        },
        [0, 1],
      );
      await append(`${root}/.gitignore`, `${gitignoreLines(details, name).join("\n")}\n`, root);
    },
    /** Writes the Tack section `tack guide agent-instructions` gives into the project's AGENTS.md. */
    writeAgentInstructions: async ({ name, root }: ProjectRoot) => {
      const guide = await run({ argv: ["tack", "guide", "agent-instructions"], cwd: root });
      const section = /```md\n([\s\S]*?)```/.exec(guide)?.[1];
      if (section === undefined) throw new Error("The agent-instructions guide has no section");
      await append(`${root}/AGENTS.md`, section.replaceAll("PROJECT", name), root);
    },
  };
}

/** The lines `tack status --details` lists under "For .gitignore in project NAME". */
function gitignoreLines(details: string, project: string): readonly string[] {
  const lines = details.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`For .gitignore in project ${project}`));
  if (start === -1) return [];
  const after = lines.slice(start + 1);
  // The section ends at the next unindented line that is not one of its paths.
  const end = after.findIndex((line) => /^[^/\s]/.test(line));
  return (end === -1 ? after : after.slice(0, end)).filter((line) => line.startsWith("/"));
}
