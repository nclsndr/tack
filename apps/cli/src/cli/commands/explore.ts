import { defineCommand } from "@tackup/definitions";
import { Effect } from "effect";
import { ExploreSessionSchema } from "./command-payloads.ts";
import { namespaceFrom, projectFlag, userFlag } from "./target-selector.ts";

/** `tack explore`: the interactive explorer, which edits a selection or profile after a review. */
export const explore = defineCommand({
  tag: "explore",
  owner: "core",
  grammar: { projectName: projectFlag, user: userFlag },
  decode: ({ projectName, user }) =>
    namespaceFrom({ projectName, user }, false).pipe(
      Effect.map((destination) => (destination === undefined ? {} : { destination })),
    ),
  writes: "interactive",
  userTarget: "always",
  payloads: { result: ExploreSessionSchema },
  help: {
    row: {
      group: "select-and-deliver",
      usage: "explore",
      summary: "browse and edit picks and profiles in a terminal; saves after review",
    },
    description:
      "Browse the catalog and edit one destination in an interactive terminal: the current project, else a chooser; --project or --user opens that one. i, x and a stage an include, exclude or attachment, and again unstage it; u unstages, r resets a pick to the source default, c reviews and y applies with a sync; d changes destination. Built-in selections are locked. Agents and non-interactive callers are refused: use tack catalog, tack pick and tack status",
    examples: [{ command: "tack explore" }, { command: "tack explore --project demo" }],
  },
});
