/**
 * Landing page copy. The landing page carries no benchmark figures, and no count of agents leads
 * it.
 */

import { intro, sharedAgents } from "../features-page/content.ts";
import { repositoryUrl } from "../site.ts";

/**
 * What Tack is, in one sentence, word for word wherever a page or package describes it: the site,
 * the docs overview and the package descriptions (`content.test.ts` checks each one).
 */
export const definingSentence =
  "Tack is an open-source CLI your agents use to manage your skills and harness setup: it combines the skills, agent definitions, hooks, docs and scripts in the folders and Git repositories you and your team own, brings each one to the agent harnesses, projects and Git worktrees that use it, and shows what it will link before it does.";

/**
 * Hero copy: the tagline, the lead line under it, the free line under the buttons, some agents Tack
 * has an adapter for, the visual and the three messages. The messages go in audience order: a team,
 * then CI and remote agents, then one developer. Each one says what to ask an agent, then what Tack
 * does. Tack does not pull from Git, so the first one says who does. Tack prints a plan, and whether
 * an agent asks before it applies one is up to the agent, so no line says that it waits. `lights`
 * names the parts of the visual each message lights. Text in `backticks` shows as inline code.
 */
export const hero = {
  headline: "The CLI your agents use to manage your skills and harness setup.",
  subhead:
    "Tell your agent what you want. It runs Tack to combine your team's skills, hooks and docs with your own, and to put them where your harnesses read them, in each project and worktree.",
  free: ["Free and open source, MIT", "No account", "No telemetry"],
  agents: "Claude Code, Codex, Cursor, OpenCode, Pi, Copilot and more.",
  visual: {
    label:
      "Diagram: a team repository in Git and your own skills go through Tack into Claude Code, Codex and Cursor, in the project app, its worktree and the project api. One bundle file goes to a CI runner or a remote agent.",
    team: { name: "acme/skills", note: "Git, your team" },
    yours: { name: "~/my-skills", note: "yours" },
    agents: ["Claude Code", "Codex", "Cursor"],
    places: ["app", "app, worktree", "api"],
    bundle: { name: "CI, remote agents", note: "one bundle file" },
  },
  messages: [
    {
      title: "Ask for your team's skills",
      text: '"Pull the team\'s skills and link what is new." Your agent runs `git pull` and Tack, and Tack shows the plan before it links.',
      lights: ["team", "agents"],
    },
    {
      title: "Ask for the same set in CI",
      text: '"Pack our reviewed profile for the runner." Tack writes one bundle file; on the runner, `tack bundle apply` links the set from it, with no source to fetch.',
      lights: ["bundle"],
    },
    {
      title: "Ask for your own skills too",
      text: '"Use my review skill in this project too." Tack links it into the project and its worktrees, and the skill stays in your folder.',
      lights: ["team", "yours", "agents"],
    },
  ],
} as const;

/** The docs overview, where every page sends a reader for more. */
export const docsHref = "/docs/";

/** The landing page's title, for the browser tab and for a shared link. */
export const pageTitle = "Tack: the CLI your agents use to manage your skills and harness setup";

/**
 * The story plate, right after the hero: the metaphor of what Tack does. The agent is the horse and
 * Tack the gear fitted to it, and each beat lights the part of the plate it stands for: the
 * studies (your sources), the saddle (the links), the track (the syncs that keep it running).
 * `region` and `caption` are percentages of the plate, which is 1916 by 821. A `proof` is one
 * command or fact a reader can check, set in monospace.
 */
export const story = {
  heading: "Tack is the gear, not the horse.",
  intro:
    "Your coding agent does the running. Tack fits your skills onto whichever you ride, and takes them off clean.",
  beats: [
    {
      id: "sources",
      title: "Write it once.",
      text: "Skills, agents, hooks and docs live in sources: folders you own and Git repositories your team shares.",
      proof: "~/skills/review/SKILL.md",
      region: { left: 1.6, top: 5.5, width: 27.6, height: 67.5 },
      caption: { left: 31, top: 12 },
    },
    {
      id: "fit",
      title: "Fit every harness.",
      text: "Tack links your skills into each agent harness you use. Linked, never copied: edit a skill once and every harness sees it.",
      proof: ".claude/skills/review → ~/skills/review",
      region: { left: 44.6, top: 29, width: 11.4, height: 31 },
      caption: { left: 58, top: 46 },
    },
    {
      id: "track",
      title: "Stay on track.",
      text: "Every sync shows its plan before it writes, and keeps each project and its worktrees current. Tack removes only the links it made.",
      proof: "tack sync --all --apply",
      region: { left: 69, top: 4.3, width: 29.6, height: 43 },
      caption: { left: 40, top: 8 },
    },
  ],
} as const;

/** The labels of a read-only file or link tab in the demo window. */
export const entryView = {
  readOnly: "read-only",
  pointsTo: "Points to",
  resolvesTo: "Resolves to",
  reaches: "Reaches",
  folder: "a folder",
  file: "a file",
  dangling: "nothing: the destination is gone",
  notACopy: "A link, not a copy: an edit in the source shows up here at once.",
  empty: "Empty folder.",
  missing: "Gone: a command removed it.",
} as const;

/**
 * The demo, between the features and Get started: a terminal and a file explorer over a machine with two sources
 * (skills and team docs) and two Git projects. The page says nothing about how it runs.
 */
export const demo = {
  heading: "Watch an agent set it up",
  lead: "It opens with the prompt that Get started lets you copy.",
  yourTurn: "Your turn. Tab completes commands, flags and names; reset restores the machine.",
  screenLabel: "Demo terminal output",
  inputLabel: "Type a command",
  play: "Play",
  pause: "Pause",
  resume: "Resume",
  replay: "Replay",
  openTerminal: "Open a terminal",
  markdown: "In the landing page's terminal, the same setup walks through these commands:",
  agent: {
    intro: "A coding agent sets Tack up from one prompt, on a machine that lives in this page.",
    done: "That's the setup. Open a terminal to look around the same machine.",
    interrupted: "Interrupted · continuing in the terminal",
    header: "Coding agent session, replayed. Every tack command runs for real.",
    screenLabel: "Coding agent session",
    tab: "agent — ~/code/app",
    footerMode: "◆ previews before it links",
    footerHint: " · esc to interrupt",
  },
  terminal: {
    note: "# Same machine, your keyboard. The tack CLI walkthrough continues from where the agent stopped: its next step is typed for you, Enter runs it. Tab completes, Up recalls, help lists commands.",
    next: "Next:",
  },
} as const;

/**
 * The features, as a strip of six parts that each lead to their section of the features page,
 * which has the commands, figures and details. The parts follow the features page's order, and
 * `content.test.ts` keeps their ids and names in step with it. Text in `backticks` shows as inline
 * code. Agents reach Claude Code only, and hooks Claude Code and Codex only, so no line here says
 * otherwise.
 */
export const features = {
  label: "Features",
  heading: "Share skills like code.",
  /** The features page's problem: the team's pain, then one developer's. */
  problem: intro.problem,
  intro: "Six parts, one CLI. Your agent runs it, and the features page has every command.",
  parts: [
    {
      id: "sources",
      name: "Sources",
      line: "A source hosts your skills, agents, hooks, docs and scripts, yours beside your team's. Every project links to it; edits arrive with `git pull`. Agents learn who maintains each source and its rules.",
    },
    {
      id: "projects",
      name: "Projects",
      line: "Each project picks its own skills, and every Git worktree gets the same links.",
    },
    {
      id: "agents",
      name: "Agent harnesses",
      line: `Claude Code, Codex, Cursor, Copilot CLI, Gemini CLI, Cline, OpenCode, Pi, and ${sharedAgents.rows.length} more agent harnesses that read the same folders. All of them get skills; Claude Code also gets agent definitions, and Claude Code and Codex get hooks.`,
    },
    {
      id: "profiles",
      name: "Profiles",
      line: "One reviewed file: turn it on beside your own picks and off again, or apply exactly that set to a CI runner, without the source and without fetching anything.",
    },
    {
      id: "docs",
      name: "Docs",
      line: "Your docs in every worktree under `.tack/docs`, searched by agents, read and reviewed by you in a local reader. An extension you turn on.",
    },
    {
      id: "scripts",
      name: "Scripts",
      line: "Scripts declared beside your skills. Each run gets only the secrets it declares. An extension you turn on.",
    },
  ],
  /** The way on to the features page, which details every feature by part. */
  more: { label: "See every feature, part by part →", href: "/features" },
} as const;

/** The `tack.yaml` of the getting-started source, as the JSON `tack source add --config` takes. */
const agentSetupConfig = '{"version": 1, "name": "agent-setup", "skills": [{"path": "skills"}]}';

/**
 * Getting started: the facts that reassure a first visitor, the way to the source, the install
 * command, the first commands and the Node requirement.
 */
export const getStarted = {
  heading: "Free and open source. Start with one prompt.",
  source: "Read the source on GitHub",
  facts: [
    { title: "Free and open source", text: "MIT license, no account." },
    {
      title: "No telemetry",
      text: "It calls no model. Only `tack import add` and `tack import check` reach the network.",
    },
    {
      title: "Preview before it links",
      text: "Commands that change links to your files show their plan and write only with `--apply`.",
    },
    {
      title: "Leaves cleanly",
      text: "`tack state reset --apply` removes every link and hook entry it made. Your files stay.",
    },
  ],
  manualIntro:
    "tack init sets up Tack at once. Every command after it here prints a preview first.",
  commands: [
    "npm install --global @tackup/cli",
    "tack init",
    `tack source add ~/agent-setup --config '${agentSetupConfig}'`,
    `tack source add ~/agent-setup --config '${agentSetupConfig}' --apply`,
    "tack project add app",
    "tack project add app --apply",
  ],
  note: "Requires Node 22.23 or later, or Bun. Your files are not moved or copied.",
  teammate:
    "Joining a repository that already uses Tack? Its `AGENTS.md` tells your agent what to run.",
} as const;

/** Questions, from the common objections, the likeliest first. */
export const questions = [
  {
    question: "Do I have to learn the commands?",
    answer:
      "No. tack init links Tack's own skills into each harness it enables, and they teach your agent to run it. Every step is still a plain command that you can read, run yourself or put in a script.",
  },
  {
    question: "Does Tack manage my whole harness config?",
    answer:
      "No. It manages skills in every harness it has an adapter for, agent definitions in Claude Code, and hooks in Claude Code and Codex, with docs and scripts beside them. It does not write MCP servers yet, and permissions, models and your AGENTS.md stay yours to edit.",
  },
  {
    question: "I can symlink my skills myself.",
    answer:
      "You can, and for one agent harness, one repository and one machine a script is enough. Tack adds what a script does not have: a set for each project, every worktree of each project, a preview of what it will link before it does, a record of every link so that it removes only its own, and your own skills combined with your team's. tack status tells you when a link is broken.",
  },
  {
    question: "Most agent harnesses read .agents/skills now. Do I still need Tack?",
    answer:
      "Not always. With one repository, one machine and harnesses that all read .agents/skills, commit the folder and use no tool. Tack is for the next step: the same skills in several repositories, a different set for each project, worktrees, a teammate on Claude Code, which reads .claude/skills, and a CI runner.",
  },
  {
    question: "How is Tack different from the skills CLI?",
    answer:
      "The skills CLI installs skills from a repository into a project or your home, and tracks their updates in a lockfile. Tack links your skills and your team's, from as many repositories as you keep, into every project and worktree for each agent harness, shows what it will link before it does, and carries docs and scripts with the skills. Compare, in the docs, has the table and says when another tool fits better.",
  },
  {
    question: "Does it work in CI, or for a remote agent?",
    answer:
      "Yes. tack bundle export packs a profile your team reviewed into one file with checksums, and tack bundle apply sets it up on a fresh machine without the source and without fetching anything.",
  },
  {
    question: "How does my agent know a skill is my team's?",
    answer:
      "Each sync writes a skill for every linked source with guidance, such as team-handbook-guidance-tk, that names the source, where it lives, who maintains it and the guidance its authors wrote in tack.yaml, such as which branch to edit on. Its description carries the moments that guidance applies, so the agent loads it before it edits a skill of that source. A tack-user-resources skill lists your own skills and agents with the source behind each.",
  },
  {
    question: "Will it touch my files?",
    answer:
      "Commands that change links to your files preview first and write only with --apply; tack init writes at once to set up Tack and link its own skills, and turning an extension on or off links or unlinks that extension's skills at once. Tack writes symlinks, never copies, and never overwrites a file it did not create. One kind is written into a file of yours: a hook you turn on goes into Claude Code's or Codex's settings file, beside your entries, and Tack takes out only what it wrote. Where a project's hooks go into a file your team may commit, as with Codex, Tack writes there only after you turn that on for the project, and the preview says the file may be committed.",
  },
  {
    question: "What if I stop using Tack?",
    answer:
      "Your skills are plain SKILL.md folders in your own sources. tack state reset --apply removes every link Tack created, every hook entry it wrote into your settings files, and its state. Your files stay.",
  },
  {
    question: "Does it call a model or send data?",
    answer:
      "No. Tack is a local CLI. It calls no model and has no telemetry. Only tack import add and tack import check reach the network, to fetch from GitHub.",
  },
] as const;

/** The footer's links: the docs, how Tack compares with the other ways, and its repository. */
export const footer = {
  links: [
    { label: "Docs", href: docsHref },
    { label: "Compare", href: "/docs/compare" },
    { label: "GitHub", href: repositoryUrl },
  ],
} as const;

/** The closing section and the footer line. */
export const closing = {
  heading: "Change agent harnesses. Keep your setup.",
  text: "Your skills stay in your sources. Tack links them into the next harness you try.",
  footerLine: "Tack up any agent harness.",
} as const;
