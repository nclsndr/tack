/** The task groups of `tack --help` and their titles, in reading order. */
export const helpGroupTitles = {
  "set-up": "Set up",
  inspect: "Inspect",
  "select-and-deliver": "Select and deliver",
  docs: "Docs",
  scripts: "Scripts",
  maintain: "Maintain",
} as const;

/** One task group of `tack --help`. */
export type HelpGroup = keyof typeof helpGroupTitles;

/**
 * One row of the operation map in `tack --help`. Commands that share a row hold the same row
 * object, so its usage and summary are written once.
 */
export type HelpRow = {
  readonly group: HelpGroup;
  readonly usage: string;
  readonly summary: string;
};

/** One titled block of `term  meaning` rows that a command's help prints after its flags. */
export type HelpNote = {
  readonly title: string;
  readonly rows: ReadonlyArray<{ readonly term: string; readonly text: string }>;
};

/** What `tack --help` and `tack <command> --help` say about one command. */
export type CommandHelp = {
  readonly row: HelpRow;
  /** The command's own help paragraph; for a group's bare command, the group's. */
  readonly description: string;
  readonly examples: ReadonlyArray<{ readonly command: string; readonly description?: string }>;
  /** Blocks its help prints after the flags, such as what each status value means. */
  readonly notes?: ReadonlyArray<HelpNote>;
};
