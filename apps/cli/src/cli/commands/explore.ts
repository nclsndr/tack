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
      "Browse the catalog and edit one destination in an interactive terminal. Without a flag it opens the project that contains the current directory, or else the destination chooser; --project and --user open that selection. Rows show each resource's state in the destination. i, x and a stage an include, an exclude or an attachment, and the same key again unstages it; u unstages and r resets a saved pick to the source default. c reviews the staged changes: picks and attachments apply with a sync only after y, and a profile save changes only its file and publication. d chooses another destination: user, project, profile, or browse only. Built-in daily selections are locked. Agents and non-interactive callers are refused; use tack catalog, tack pick and tack status.",
    examples: [
      { command: "tack explore", description: "Open the current project, or choose a destination" },
      {
        command: "tack explore --project demo",
        description: "Stage changes for demo, review the sync plan, then apply",
      },
      { command: "tack explore --user", description: "Do the same for the user namespace" },
    ],
  },
});
