import type { CommandEvidence } from "../../src/contract.ts";

/** One moment of an earlier session: what the person said, what the agent said, or a command it ran. */
export type HistoryEntry =
  | { from: "person"; text: string }
  | { from: "agent"; text: string }
  | { from: "command"; evidence: CommandEvidence };

/** A fence longer than any the outputs hold, so an output's own code block stays inside it. */
const fence = "`````";

const rendered = (entry: HistoryEntry): string => {
  switch (entry.from) {
    case "person":
      return `**Me:** ${entry.text}`;
    case "agent":
      return `**You:** ${entry.text}`;
    case "command": {
      const { argv, cwd, exitCode, stdout, stderr } = entry.evidence;
      return [
        `**You ran** \`${argv.join(" ")}\` in ${cwd}, which exited ${exitCode}:`,
        fence,
        `${stdout}${stderr}`.trimEnd(),
        fence,
      ].join("\n");
    }
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
};

/**
 * The first message of a conversation that resumes an earlier session: that session's transcript,
 * with each command the agent ran and its real output, then the person's reply. It stands in for a
 * native resume, which the drivers do not offer: the agent reads the earlier session as text in one
 * message, not as turns of its own.
 */
export function resumedRequest(history: readonly HistoryEntry[], reply: string): string {
  return [
    "We are resuming our earlier session; your tool history from it is below, with each command's output.",
    ...history.map(rendered),
    `My reply now: ${reply}`,
  ].join("\n\n");
}
