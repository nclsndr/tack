/**
 * Features page copy: every Tack feature, in six parts a visitor cares about. Each part has a
 * claim, the situation it serves, plain lines, one command as its proof, a small figure, and its
 * features: the first three in view, the rest behind "More". Text in `backticks` shows as inline
 * code. Every `command` and `proof` is a real command path whose flags exist (`content.test.ts`
 * runs each one's help). Agents reach Claude Code only, and hooks Claude Code and Codex only, so no
 * line here says otherwise.
 */

/** One feature: a title, a plain line and, when one shows it, a command. */
export type Detail = {
  readonly title: string;
  readonly text: string;
  readonly command?: string;
};

/** A part of the page: one thing a visitor cares about, and every feature that serves it. */
export type Lens = {
  readonly id: string;
  readonly name: string;
  /** The situation the part serves, for the index. */
  readonly when: string;
  readonly claim: string;
  readonly lines: ReadonlyArray<string>;
  readonly proof: string;
  /** The features; the first `keyDetails` show at once. */
  readonly details: ReadonlyArray<Detail>;
};

/** A part's number, two digits, as the page and its twin number the parts. */
export const step = (index: number) => String(index + 1).padStart(2, "0");

/** How many features of a part show at once; the rest wait behind "More". */
export const keyDetails = 3;

/** The page's title and description, for the browser tab, a shared link and `llms.txt`. */
export const pageMeta = {
  title: "Tack features: every part, every command",
  description:
    "Every Tack feature, by what you care about: sources that host your skills and your team's, every project and worktree, every agent harness, a fixed set for a CI runner, docs and scripts.",
} as const;

/** The page's head: the problem Tack solves, and the way to what it does not do yet. */
export const intro = {
  label: "Features",
  heading: "Everything Tack does, in six parts.",
  /** The team's pain, then one developer's, then what both share. */
  problem:
    "A team's skills end up copied into each repository, each worktree and each laptop, and never reach the CI runner. Working alone, you copy the same skills into each project and each new worktree, or write a link script that covers one folder. You fix one copy and the others drift.",
  limitsLink: "What Tack does not do yet ↓",
  indexLabel: "Jump to",
} as const;

/** How to install Tack: the landing's npm command, then the getting started guide. */
export const install = {
  id: "install",
  heading: "Install Tack.",
  text: "Tack runs on Node 22.23 or later, or on Bun. Then `tack init` sets up your machine.",
  commands: ["npm install --global @tackup/cli"],
  guide: "Get started",
  guideHref: "/docs/getting-started",
  docs: "Read the docs",
} as const;

/**
 * What a source author writes and what an agent then reads: a `tack.yaml` that declares skills
 * and agents with a description, maintainers and guidance, and the part of the source's generated
 * guidance skill that a sync writes from it in the project: an excerpt of what the CLI writes,
 * without its blank lines, its Skills and agents section and the line that introduces the
 * guidance.
 */
export const sourceFigure = {
  declaration: {
    file: "~/agent-setup/tack.yaml",
    how: "you write it",
    code: [
      "version: 1",
      "name: agent-setup",
      "description: Review and release skills.",
      "maintainers: [platform-team]",
      "guidance:",
      "  - when: Before you edit any skill of this source.",
      "    body: Branch first, never commit on main.",
      "skills: [{ path: skills }]",
      "agents: [{ path: agents }]",
    ],
    /** The lines the skill carries to the agents, drawn in the accent. */
    marked: [2, 3, 4, 5, 6],
  },
  command: "tack sync --project app --apply",
  skill: {
    file: "~/code/app/.claude/skills/agent-setup-guidance-tk/SKILL.md",
    how: "Tack writes it at each sync; your agents read it (excerpt)",
    code: [
      "# Guidance of the Tack source agent-setup",
      "Review and release skills.",
      "- Path: `/Users/ada/agent-setup`",
      "- Maintainers: platform-team",
      "## Guidance",
      "**Before you edit any skill of this source.**",
      "> Branch first, never commit on main.",
    ],
    /** The lines that come from the declaration's marked lines. */
    marked: [1, 3, 4, 5, 6],
  },
} as const;

/**
 * One skill folder and the links one sync makes from it in a project, and its agent, by the
 * project folders of the CLI's adapters (`apps/cli/src/domain/adapters/adapter.ts`).
 */
export const agentsFigure = {
  source: "~/agent-setup/skills/review",
  links: [
    { path: ".claude/skills/review", agent: "Claude Code" },
    { path: ".cline/skills/review", agent: "Cline" },
    { path: ".agents/skills/review", agent: "Codex" },
    { path: ".github/skills/review", agent: "Copilot CLI" },
    { path: ".cursor/skills/review", agent: "Cursor" },
    { path: ".gemini/skills/review", agent: "Gemini CLI" },
    { path: ".opencode/skills/review", agent: "OpenCode" },
    { path: ".pi/skills/review", agent: "Pi" },
  ],
  agentFilesLabel: "and the agent reviewer.md, for the agent harnesses that take agents",
  agentFiles: [{ path: ".claude/agents/reviewer.md", agent: "Claude Code" }],
} as const;

/** Where an agent without its own adapter reads skills, by the folder a Tack adapter fills. */
type SharedAgent = {
  readonly agent: string;
  /** The vendor's own docs or source that name the folders it reads. */
  readonly href: string;
  readonly folder: ".agents/skills" | ".claude/skills";
  readonly scope: "Project and user" | "Project only" | "User only";
  readonly note?: string;
};

/**
 * Agents without an adapter that still read a folder an adapter fills: `.agents/skills` (the
 * `codex` adapter) or `.claude/skills` (the `claude` adapter). Only agents whose own docs or source
 * name the folder are listed. They get skills only.
 */
export const sharedAgents = {
  heading: "More agent harnesses, through folders they share",
  intro:
    "These agent harnesses have no adapter of their own, but read skills from a folder one already fills: `.agents/skills`, from the Codex adapter, or `.claude/skills`, from the Claude Code adapter. They get skills only.",
  rows: [
    {
      agent: "Amp",
      href: "https://ampcode.com/docs/markdown/customize/skills",
      folder: ".agents/skills",
      scope: "Project and user",
      note: "also `.claude/skills`",
    },
    {
      agent: "Antigravity",
      href: "https://antigravity.google/docs/skills.md",
      folder: ".agents/skills",
      scope: "Project only",
    },
    {
      agent: "Auggie",
      href: "https://docs.augmentcode.com/cli/skills.md",
      folder: ".agents/skills",
      scope: "Project and user",
      note: "also `.claude/skills`",
    },
    {
      agent: "Continue",
      href: "https://github.com/continuedev/continue/blob/main/extensions/cli/src/util/loadMarkdownSkills.ts",
      folder: ".claude/skills",
      scope: "Project only",
    },
    {
      agent: "Crush",
      href: "https://github.com/charmbracelet/crush#agent-skills",
      folder: ".agents/skills",
      scope: "Project and user",
      note: "also `.claude/skills`",
    },
    {
      agent: "Devin CLI and Devin Desktop (Windsurf)",
      href: "https://docs.devin.ai/cli/extensibility/skills/overview.md",
      folder: ".agents/skills",
      scope: "Project and user",
    },
    {
      agent: "Factory Droid",
      href: "https://docs.factory.com/harness/skills.md",
      folder: ".agents/skills",
      scope: "Project and user",
    },
    {
      agent: "Goose",
      href: "https://github.com/aaif-goose/goose/blob/main/documentation/docs/guides/context-engineering/using-skills.md",
      folder: ".agents/skills",
      scope: "Project and user",
      note: "also `.claude/skills`",
    },
    {
      agent: "Grok Build",
      href: "https://docs.x.ai/build/features/skills-plugins-marketplaces",
      folder: ".agents/skills",
      scope: "User only",
    },
    {
      agent: "Hermes Agent",
      href: "https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/skills.md",
      folder: ".agents/skills",
      scope: "Project only",
      note: "after `hermes skills trust`",
    },
    {
      agent: "Junie",
      href: "https://junie.jetbrains.com/docs/agent-skills.html",
      folder: ".agents/skills",
      scope: "Project and user",
      note: "project in a trusted project",
    },
    {
      agent: "Kilo Code",
      href: "https://github.com/Kilo-Org/kilocode/blob/main/packages/kilo-docs/pages/customize/skills.md",
      folder: ".agents/skills",
      scope: "User only",
      note: "Kilo refuses project links that point outside the project",
    },
    {
      agent: "Letta Code",
      href: "https://github.com/letta-ai/letta-code/blob/main/src/agent/skills.ts",
      folder: ".agents/skills",
      scope: "Project only",
    },
    {
      agent: "Mistral Vibe",
      href: "https://docs.mistral.ai/vibe/code/cli/skills",
      folder: ".agents/skills",
      scope: "Project and user",
      note: "project in a trusted folder",
    },
    {
      agent: "OpenClaw",
      href: "https://github.com/openclaw/openclaw/blob/main/docs/tools/skills.md",
      folder: ".agents/skills",
      scope: "Project and user",
    },
    {
      agent: "OpenHands",
      href: "https://docs.openhands.dev/overview/skills.md",
      folder: ".agents/skills",
      scope: "Project and user",
    },
    {
      agent: "Qwen Code",
      href: "https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/skills.md",
      folder: ".agents/skills",
      scope: "Project and user",
    },
    {
      agent: "Warp",
      href: "https://docs.warp.dev/agents/capabilities/skills/",
      folder: ".agents/skills",
      scope: "Project and user",
      note: "also `.claude/skills`",
    },
    {
      agent: "Zed",
      href: "https://zed.dev/docs/ai/skills.md",
      folder: ".agents/skills",
      scope: "Project and user",
      note: "project in a trusted worktree",
    },
  ],
} as const satisfies {
  readonly heading: string;
  readonly intro: string;
  readonly rows: ReadonlyArray<SharedAgent>;
};

/** One project, its worktrees, and the same link in each. */
export const projectFigure = {
  project: "project app · picks review",
  link: ".claude/skills/review",
  worktrees: [
    { root: "~/code/app", note: "main worktree" },
    { root: "~/code/app-hotfix", note: "worktree" },
    { root: "~/code/app-spike", note: "worktree" },
  ],
} as const;

/** A script, as the built-in scripts reference writes one, shortened to fit a phone. */
export const scriptFigure = {
  file: "~/agent-setup/scripts/report.ts",
  code: [
    "// Tack provides this import at run time.",
    'import { defineScript } from "@tackup/cli";',
    "",
    "export default defineScript({",
    '  args: { repo: { type: "string" } },',
    '  secrets: ["GITHUB_TOKEN"],',
    "  run: async ({ args, secrets, exec }) => {",
    "    // …",
    "  },",
    "});",
  ],
} as const;

/** A profile's way from a reviewed file to a machine that never saw the source. */
export const profileFigure = {
  steps: [
    { what: "~/agent-setup/profiles/reviewer.yaml", how: "reviewed like any change" },
    { what: "reviewer.tar.gz", how: "one file, with checksums", command: "tack bundle export" },
    {
      what: "~/ci/app on a CI runner",
      how: "no source, no fetch",
      command: "tack bundle apply",
    },
  ],
} as const;

/**
 * A real sync preview, from the CLI in a throwaway home where Claude Code and Codex were found:
 * the registered project `app`, and one source that just gained its skill `review`.
 */
export const previewFigure = {
  command: "tack sync --project app",
  output: `tack sync · project app · ✓ success

Nothing was written. 7 changes planned.

claude → app · 2 to link
  create  .claude/skills/                         directory
  create  .claude/skills/agent-setup-guidance-tk  skill
                                                  generated:agent-setup-
                                                  guidance-tk
  create  .claude/skills/review                   skill agent-setup:review

codex → app · 2 to link
  create  .agents/skills/                         directory
  create  .agents/skills/agent-setup-guidance-tk  skill
                                                  generated:agent-setup-
                                                  guidance-tk
  create  .agents/skills/review                   skill agent-setup:review

Generated skills
  write  agent-setup-guidance-tk · project app · missing

Next
  tack sync --project app --apply`,
  caption: "A real preview, on a machine with Claude Code and Codex.",
} as const;

/**
 * The page's terminal recordings, made by `scripts/videos/record.sh` with the real `tack` on a
 * throwaway machine and served from the media address. Each size is its recording preset's.
 */
export const recordings = {
  /** In place of the static preview: the same `tack sync`, then nothing written, then `--apply`. */
  preview: {
    name: "preview-first",
    title: "~/code/app",
    label:
      "Recording: tack sync --project app previews a new link to the release skill and writes nothing; tree shows the skills folder unchanged; tack sync --project app --apply then writes exactly that plan, and tree shows the new link.",
    caption: "A real preview, then `--apply`, on a machine with Claude Code and Codex.",
    width: 1240,
    height: 880,
  },
  /** Under the Projects part's words and figure. */
  projects: {
    name: "projects-explore",
    title: "~/code/app",
    label:
      "Recording: tack explore --project app includes the opt-in pdf skill, reviews the plan and applies it; git worktree add creates app-hotfix; tack project refresh and tack sync link the same skills into it; tree shows both worktrees with the same links.",
    caption:
      "Pick in the explorer, then a new worktree gets the same links. The real `tack` on a throwaway machine.",
    width: 2160,
    height: 1320,
  },
} as const;

/** The docs part's figure: the reader, as the landing page shows it. */
export const docsFigure = {
  alt: "Screenshot: the Tack docs reader showing an architecture walkthrough, with its page index, metadata and a figure.",
} as const;

/**
 * The parts, in the order the page shows them: where the set lives, then what reaches each
 * project and agent, the fixed set for a runner, then the docs and scripts the skills need.
 */
export const lenses = [
  {
    id: "sources",
    name: "Sources",
    when: "You keep skills, agents, hooks, docs and scripts in folders of your own and in your team's.",
    claim: "Host it once. Every project draws from it.",
    lines: [
      "A source is a folder, usually a Git repository, whose `tack.yaml` declares its skills, agents, hooks, docs and scripts. Projects link to it.",
      "Add your team's source beside yours: its edits arrive with `git pull`, and its guidance reaches your agents.",
    ],
    proof: "tack source add ~/agent-setup",
    details: [
      {
        title: "Skills from GitHub, copied into your source.",
        text: "Tack copies the skills you pick into your source and records where they came from. From then on the copy is yours. `tack import check`, experimental, reports upstream changes when you run it.",
        command: "tack import add github:org/repo --skill pdf --into agent-setup",
      },
      {
        title: "Checked before anyone uses it.",
        text: "`tack source check` reads a source, profiles and docs included, offline and without running your code, and names each problem's file and line.",
        command: "tack source check ~/agent-setup",
      },
      {
        title: "Skills that need other skills.",
        text: "A skill can declare the skills and agents it depends on. Selecting it brings them along.",
      },
      {
        title: "No tack.yaml yet? Tack writes it.",
        text: "Pass its keys as JSON; Tack previews the file, and `--apply` writes it and registers the source.",
        command: `tack source add ~/agent-setup --config '{"version":1,"name":"agent-setup","skills":[{"path":"skills"}]}'`,
      },
      {
        title: "Move the folder, keep the setup.",
        text: "`tack source relocate` points a registered source at its new folder. Every pick stays, and the next sync moves the links.",
      },
    ],
  },
  {
    id: "projects",
    name: "Projects",
    when: "Each repository needs its own skills, in every worktree.",
    claim: "Each project picks its own. Every worktree follows.",
    lines: [
      "Register a Git repository once and Tack finds its worktrees. Include or exclude resources from your sources for that project, and every worktree gets the same links.",
      "`tack sync --all` previews the changes for every project and for you before it writes.",
    ],
    proof: "tack pick include team:skill:review --project app",
    details: [
      {
        title: "A project is a Git repository.",
        text: "Previews the registration and its links; `--apply` records the repository with every worktree it has, so `--project app` works from any directory, and links it.",
        command: "tack project add app",
      },
      {
        title: "New worktree, same setup.",
        text: "After you add a worktree, refresh the project and the next sync links it like the others.",
        command: "tack project refresh --project app --apply",
      },
      {
        title: "Browse and pick in the terminal.",
        text: "`tack explore` lists every resource with its state in the project. Stage picks, profiles and docs, review the sync, then apply.",
        command: "tack explore --project app",
      },
      {
        title: "Skills that choose their projects.",
        text: "A skill can be on by default or opt-in, and can limit its default to named projects. An explicit pick always wins.",
      },
      {
        title: "Every link, accounted for.",
        text: "`tack status` shows each link's health. A file you made by hand is listed and left alone.",
        command: "tack status --project app",
      },
      {
        title: "Setup steps for the repository's AGENTS.md.",
        text: "`tack guide agent-instructions` prints a section to add to the repository's `AGENTS.md`. An agent that follows it in a fresh clone links the repository's skills before it starts.",
        command: "tack guide agent-instructions",
      },
    ],
  },
  {
    id: "agents",
    name: "Agent harnesses",
    when: "You use more than one agent harness, or want to try the next one.",
    claim: "One skill, whatever harness reads it.",
    lines: [
      "Agent harnesses read skills from a few folders: most read `.agents/skills`, Claude Code reads `.claude/skills`, and some read a folder of their own. Tack links one skill folder into the folder of each harness you turn on, so nobody has to know which harness reads what.",
      "Edit the skill once and every agent harness sees the change, because each one reads the same folder.",
    ],
    proof: "tack sync --project app",
    details: [
      {
        title: "Add an agent harness at any time.",
        text: "Enabling it previews every skill you already use in its folder; --apply links them.",
        command: "tack adapter enable opencode pi",
      },
      {
        title: "Agents where Claude Code reads them.",
        text: "Claude Code also gets your agents, its subagent files, as written. No other agent harness gets them.",
      },
      {
        title: "Hooks for Claude Code and Codex.",
        text: "A hook, a program an agent harness runs on its own events, goes into the harness's settings file beside your own entries. It is opt-in, the preview lists it first, and Tack takes out only what it wrote. Codex gets a hook only when it can run all of it.",
        command: "tack pick include team:hook:review-batches --user",
      },
      {
        title: "Your agent can run Tack.",
        text: "After `tack init`, every enabled harness has Tack's built-in skills, `use-tack` among them, and `tack guide onboarding` prints setup steps for an agent to follow.",
        command: "tack guide onboarding",
      },
      {
        title: "Turn an agent harness off cleanly.",
        text: "Disabling its adapter previews removing its links. Tack removes only the links it made, and lists the hooks that stay in the harness's settings file.",
        command: "tack adapter disable cursor",
      },
      {
        title: "Finds the harnesses you have.",
        text: "A first `tack init` enables the adapter of each harness whose folder exists in your home: `~/.claude`, `~/.cline` or `~/Documents/Cline`, `~/.codex` or `~/.agents`, `~/.copilot`, `~/.cursor`, `~/.gemini`, `~/.config/opencode`, `~/.pi`.",
      },
      {
        title: "For you, or for one project.",
        text: "Pick a skill for yourself with `--user` and every project sees it, or pick it for one project's own harness folders; the next sync links it.",
        command: "tack pick include team:skill:review --user",
      },
    ],
  },
  {
    id: "profiles",
    name: "Profiles",
    when: "You want a set the team reviewed, beside your own picks or exactly as it is on a CI runner.",
    claim: "The exact same set, for a teammate, a CI runner or a remote agent.",
    lines: [
      "A profile is a file in your source that lists resources. You review it like any other change. Turn it on for a project or for you, and its members join what is already selected: your picks win, and turning it off gives your own selection back.",
      "For a machine that must match exactly, `tack profile apply` previews the fixed set at one explicit target, then `--apply` writes it. A bundle carries it to a machine without the source.",
    ],
    proof: "tack bundle export agent-setup:reviewer reviewer.tar.gz",
    details: [
      {
        title: "Turn a set on and off.",
        text: "`tack profile enable` adds a declared profile to a project's selection, or to yours with `--user`; `tack profile disable` removes it. Both save at once and change no pick, and the next sync previews the links. `tack profile` lists them.",
        command: "tack profile enable agent-setup:reviewer --project app",
      },
      {
        title: "Save what you use now.",
        text: "`tack profile save` copies the set you use now, defaults, picks and enabled profiles, into a profile file, after a preview.",
        command: "tack profile save ~/agent-setup reviewer --project app",
      },
      {
        title: "A fixed set.",
        text: "`tack profile apply` previews the profile's exact list at one explicit target: every root of a project with `--target-root`, or a home with `--target-home`. `--apply` writes it, and ordinary picks cannot change it.",
        command: "tack profile apply agent-setup:reviewer --project ci --target-root ~/ci/app",
      },
      {
        title: "Set up a fresh machine.",
        text: "On a CI runner or in a container, `tack bundle apply` links the same set without the original source and without fetching anything.",
        command: "tack bundle apply reviewer.tar.gz --project ci --target-root ~/ci/app",
      },
      {
        title: "One file to carry.",
        text: "`tack bundle export` previews, then packs the profile's files into one `.tar.gz` with checksums. No code, hook or installer runs.",
      },
      {
        title: "Look inside a bundle.",
        text: "Read a bundle's inventory before you apply it; `tack bundle check` validates it.",
        command: "tack bundle inspect reviewer.tar.gz",
      },
      {
        title: "Visible everywhere.",
        text: "`tack status` shows the profiles a project has on, or the one applied to it, with its links; `tack doctor` reports one that no longer resolves.",
      },
    ],
  },
  {
    id: "docs",
    name: "Docs",
    when: "Your agents should read the same docs your team does.",
    claim: "Your team's docs, in every worktree.",
    lines: [
      "Attach a source's docs to a project, then sync: every worktree gets them under `.tack/docs`, as links to the one copy you maintain.",
      "Agents read them there, or search them with `tack docs search`. You read them in a local reader that reloads when you save.",
      "Docs is an extension: `tack extension enable docs` turns it on for the machine and links its skills.",
    ],
    proof: "tack docs attach handbook --project app",
    details: [
      {
        title: "Search with sources.",
        text: "Each hit names its file and the lines it came from, without starting a server.",
        command: 'tack docs search "release process" --project app',
      },
      {
        title: "A local reader.",
        text: "One view of every attached source, with search, metadata filters and an Open in editor menu for Zed, Cursor and VSCode.",
        command: "tack docs serve --project app",
      },
      {
        title: "Where to write new docs.",
        text: "`tack docs target` gives an agent the verified folder to write new documents into.",
        command: "tack docs target --project app",
      },
      {
        title: "Review a page, hand it to its agent.",
        text: "Comment on text, blocks and figures in the reader, answer the page's questions, and send it all at once. The agent waits for the review from the terminal.",
        command: "tack docs review wait --project app",
      },
      {
        title: "Copy that cites its source.",
        text: "Copy a passage as rendered text with its source lines, as raw Markdown, or as references only, ready to hand to an agent.",
      },
      {
        title: "Figures that stay true.",
        text: "Docs can draw architecture maps, systems, schemas, file trees, walkthroughs and charts. The `write-reader-figures` skill, linked while docs is on, teaches agents to write them.",
      },
      {
        title: "Checked like code.",
        text: "`tack source check` reads a document's figures and components with the rest of its source, without a browser, and reports each issue by line.",
        command: "tack source check docs/architecture.mdx",
      },
    ],
  },
  {
    id: "scripts",
    name: "Scripts",
    when: "Your skills call scripts, and each script needs a secret or two.",
    claim: "The scripts your skills call, declared beside them.",
    lines: [
      "Declare a TypeScript script in your source. Run it by name in any registered project.",
      "Each run gets a fresh worker and only the secrets the script declares, and leaves a history.",
      "Scripts is an extension: `tack extension enable scripts` turns it on for the machine and links its skill.",
    ],
    proof: "tack script run report --project app",
    details: [
      {
        title: "See before you run.",
        text: "`tack script show` prints a script's arguments and secrets. It loads the script but never runs it.",
        command: "tack script show report",
      },
      {
        title: "Logged secrets stay redacted.",
        text: "Secret values come from `TACK_<NAME>` in Tack's `.env` or your environment. The script's `log` lines, its result and the output of commands it runs with `exec` show `<redacted>`; what it prints with `console.log` is not masked.",
      },
      {
        title: "Every run, on record.",
        text: "History keeps each run's input, logs and outcome until you clear it.",
        command: "tack script history",
      },
      {
        title: "Arguments, checked.",
        text: "Pass arguments after `--`, or as JSON. Every problem is reported at once, before the script runs.",
        command: "tack script run report --project app -- --repo org/app",
      },
      {
        title: "Typed in your editor.",
        text: "`tack script types` writes the script API's types into the source, from the Tack you run.",
        command: "tack script types ~/agent-setup --apply",
      },
      {
        title: "A run that stops on time.",
        text: "`--timeout` interrupts a run and waits for its cleanup.",
        command: "tack script run report --project app --timeout 30",
      },
    ],
  },
] as const satisfies ReadonlyArray<Lens>;

/** A part's id, which is also its anchor on the page. */
export type LensId = (typeof lenses)[number]["id"];

/**
 * The rules that hold under every part, then what Tack does not do: first what it does not do
 * yet, as the adapters and the link engine stand, then what it leaves to other tools by design.
 */
export const groundRules = {
  label: "Under everything",
  heading: "No link changes until you say so.",
  rules: [
    {
      title: "Preview first.",
      text: "Commands that change links, or write into your source, print their plan first; `--apply`, or your yes in `tack explore`, writes it. Picks, profiles turned on or off, source moves and docs settings save at once and link nothing. Only two things change links at once: `tack init`, to set Tack up, and turning an extension on or off, for that extension's own skills.",
      command: "tack sync --all",
    },
    {
      title: "Each problem names its fix.",
      text: "`tack doctor` checks the whole machine; every problem it finds ends with the command that fixes it.",
      command: "tack doctor",
    },
    {
      title: "Leave cleanly.",
      text: "`tack state reset --apply` removes every link and hook entry Tack made, and its state. Your files stay.",
      command: "tack state reset",
    },
    {
      title: "Links, never copies.",
      text: "Tack records every link it makes and removes only those. Files it did not make stay where they are. Only hooks are written, not linked: each harness reads them from a settings file, where Tack records its own entries. A project file your team may commit gets them only after you turn that on for the project.",
    },
    {
      title: "Local and quiet.",
      text: "Tack calls no model and has no telemetry. Tack itself reaches the network only for `tack import add` and `tack import check`, to fetch from GitHub.",
    },
    {
      title: "Built for agents too.",
      text: "Views end with the next command to run, and `--json` gives programs a stable contract for status, sync, init, doctor, upgrade and a review of a page.",
    },
  ],
  notYetHeading: "What Tack does not do yet",
  notYet: [
    {
      title: "Write MCP server definitions.",
      text: "Tack writes hooks into a harness's settings. It does not yet write MCP server entries into its configuration.",
    },
    {
      title: "Watch an imported skill upstream.",
      text: "Tack records the revision it copied and tells you, offline, when your copy was edited. `tack import check`, experimental, compares a copy with its upstream when you run it; Tack never checks by itself and never applies an upstream change.",
    },
    {
      title: "Deliver without symbolic links.",
      text: "Skills, agents and docs arrive as symbolic links, with no copy as a fallback. Windows is untested.",
    },
  ],
  limitsHeading: "What Tack does not do",
  limits: [
    {
      title: "Pull for you.",
      text: "Teammates run `git pull`; Tack links what is on disk.",
    },
    {
      title: "Convert skills.",
      text: "Every agent harness gets a link to the same `SKILL.md` folder.",
    },
    {
      title: "Find skills for you.",
      text: "Tack runs no registry and no marketplace. Find a skill where you like, then `tack import add` keeps your own copy.",
    },
    {
      title: "Host anything.",
      text: "No hosted service and no account: the docs reader runs on your machine.",
    },
  ],
} as const satisfies {
  readonly label: string;
  readonly heading: string;
  readonly rules: ReadonlyArray<Detail>;
  readonly notYetHeading: string;
  readonly notYet: ReadonlyArray<Detail>;
  readonly limitsHeading: string;
  readonly limits: ReadonlyArray<Detail>;
};
