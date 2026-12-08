/**
 * The pages of the command reference and the commands each one documents. The sidebar reads this
 * list, and `command-reference.ts` fills each page's generated parts from the CLI grammar.
 */

/** One page of the command reference: a command group, or a few commands that work together. */
export type CommandGroup = {
  /** The page's file name under `reference/commands`, and its route. */
  readonly slug: string;
  /** The page title and sidebar label. */
  readonly title: string;
  /** The commands the page documents, in its order, as command paths without `tack`. */
  readonly commands: ReadonlyArray<string>;
};

/** The pages of the command reference, in sidebar order, and the commands each one documents. */
export const commandGroups: ReadonlyArray<CommandGroup> = [
  { slug: "init", title: "tack init, guide and upgrade", commands: ["init", "guide", "upgrade"] },
  { slug: "state", title: "tack state", commands: ["state init", "state clean", "state reset"] },
  {
    slug: "adapter",
    title: "tack adapter",
    commands: ["adapter", "adapter enable", "adapter disable"],
  },
  {
    slug: "extension",
    title: "tack extension",
    commands: ["extension", "extension enable", "extension disable"],
  },
  {
    slug: "source",
    title: "tack source",
    commands: ["source", "source add", "source check", "source relocate", "source remove"],
  },
  {
    slug: "project",
    title: "tack project",
    commands: [
      "project",
      "project add",
      "project rename",
      "project hooks",
      "project hooks enable",
      "project hooks disable",
      "project refresh",
      "project remove",
    ],
  },
  {
    slug: "selection",
    title: "tack catalog, pick and explore",
    commands: ["catalog", "pick", "pick include", "pick exclude", "pick remove", "explore"],
  },
  { slug: "sync", title: "tack sync, status and doctor", commands: ["sync", "status", "doctor"] },
  {
    slug: "profile",
    title: "tack profile",
    commands: [
      "profile",
      "profile check",
      "profile enable",
      "profile disable",
      "profile save",
      "profile apply",
    ],
  },
  {
    slug: "bundle",
    title: "tack bundle",
    commands: ["bundle export", "bundle inspect", "bundle check", "bundle apply"],
  },
  {
    slug: "import",
    title: "tack import",
    commands: ["import", "import add", "import remove", "import check"],
  },
  {
    slug: "docs",
    title: "tack docs",
    commands: [
      "docs",
      "docs attach",
      "docs detach",
      "docs configure",
      "docs target",
      "docs search",
      "docs serve",
      "docs review wait",
      "docs icons",
    ],
  },
  {
    slug: "script",
    title: "tack script",
    commands: [
      "script run",
      "script show",
      "script types",
      "script history",
      "script history show",
      "script history clear",
    ],
  },
];
