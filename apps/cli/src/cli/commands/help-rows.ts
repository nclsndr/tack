import type { HelpRow } from "@tackup/definitions";

/** The row of `tack --help` that names each group whose bare command lists what is registered. */
export const registeredListRow: HelpRow = {
  group: "inspect",
  usage: "source | project | adapter",
  summary: "bare, list what is registered or enabled",
};

/** The row of `tack --help` that names each group whose bare command lists choices or intent. */
export const inspectListRow: HelpRow = {
  group: "inspect",
  usage: "pick | import | docs",
  summary: "bare, list choices, imported skills or attached docs",
};
