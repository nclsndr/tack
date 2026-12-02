import type { HelpRow } from "@tackup/definitions";

/** The row of `tack --help` that names each group whose bare command lists what is registered. */
export const registeredListRow: HelpRow = {
  group: "inspect",
  usage: "source | project | adapter",
  summary: "bare, list what is registered or enabled",
};
