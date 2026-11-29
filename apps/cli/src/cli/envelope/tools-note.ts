import { argvLine } from "../../domain/hints/next-commands.ts";
import type { ToolId } from "../../domain/tools/tools.ts";

/**
 * The note a command adds when it lists resources of tools that are off: what the switch hides,
 * that the resources stay healthy, and the command that switches them on.
 */
export const toolsOffNote = (tools: ReadonlyArray<ToolId>) => {
  if (tools.length === 0) return [];
  const one = tools.length === 1;
  const command = argvLine(["tack", "init", ...tools.flatMap((tool) => ["--tool", tool])]);
  return [
    {
      code: "tools-off",
      severity: "info" as const,
      message: `${tools.join(" and ")} ${one ? "is" : "are"} off, so help, guides and skills leave ${one ? "it" : "them"} out; ${one ? "its" : "their"} resources stay listed and healthy. ${command} switches ${one ? "it" : "them"} on.`,
      details: { tools: [...tools] },
    },
  ];
};
