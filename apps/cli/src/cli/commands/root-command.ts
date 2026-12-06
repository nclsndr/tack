import { Command } from "effect/cli";
import { optionalStringFlag } from "@tackup/definitions";
import { jsonFlag } from "./output-flag.ts";

const stateDirectoryFlag = optionalStringFlag("state-dir", "Override the Tack state directory");

/** Root command that owns shared transport flags. */
export const rootCommand = Command.make("tack").pipe(
  Command.withSharedFlags({ json: jsonFlag, stateDirectory: stateDirectoryFlag }),
  Command.withDescription(
    "Manage source-owned resources, such as skills and commands. Register sources and select resources for agent harnesses, such as Claude Code or Codex; extensions add more, and tack extension lists them.",
  ),
);
