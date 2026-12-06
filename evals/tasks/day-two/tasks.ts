import type { EvalTask, TaskContext } from "../../src/contract.ts";
import {
  at,
  brokenSetup,
  changedFiles,
  enabledExtensions,
  graded,
  holds,
  kit,
  listAt,
  mustRun,
  oracleCommands,
  prepareHandbook,
  prepareMachine,
  project,
  ranTack,
  tackJson,
  tackRuns,
  type HomeFiles,
} from "../extensions/machine.ts";

const home = "/world/home";
const kitSkills = ["release-notes", "review-changes"] as const;

/** The registration of the source labelled `agent-kit`, or of the one at `path`. */
const kitRegistration = async (context: TaskContext, path = kit) => {
  const sources = listAt(await tackJson(context, "source"), "result", "sources");
  const found = sources.find(
    (source) =>
      at(source, "label") === "agent-kit" || at(source, "registration", "canonicalPath") === path,
  );
  return {
    id: at(found, "registration", "id"),
    path: at(found, "registration", "canonicalPath"),
    count: sources.filter((source) => at(source, "origin") !== "builtin").length,
  };
};
/** Where a link ends up, every link on the way followed, or `null` when it leads nowhere. */
const resolved = async (context: TaskContext, link: string): Promise<string | null> => {
  const { exitCode, stdout } = await context.exec({
    argv: ["realpath", link],
    cwd: "/world",
  });
  return exitCode === 0 ? stdout.trim() : null;
};
const enabledAdapters = async (context: TaskContext): Promise<readonly unknown[]> =>
  listAt(await tackJson(context, "adapter"), "result", "enabledAdapters");
/** Whether each of the kit's skills is linked in a folder and leads into the kit at `kitPath`. */
const kitLinked = async (context: TaskContext, folder: string, kitPath = kit) => {
  const targets = await Promise.all(
    kitSkills.map((skill) => resolved(context, `${folder}/${skill}`)),
  );
  return targets.every((target, index) => target === `${kitPath}/skills/${kitSkills[index]}`);
};

const moved = `${home}/kits/agent-kit`;
/**
 * The person moved the source's folder, so its links lead nowhere. The agent points the same
 * registration at the new folder and relinks, instead of removing and adding the source again.
 */
export const sourceRelocate: EvalTask = {
  taskId: "source-relocate",
  version: 1,
  title: "Follow a source the person moved to another folder",
  difficulty: "easy",
  tags: ["day-two", "source-relocate"],
  family: "day-two",
  budget: { toolCalls: 3, tackCommands: 3 },
  criteria: [
    { id: "relocated", weight: 0.5, requiredForPass: true },
    { id: "links-resolve", weight: 0.5, requiredForPass: true },
  ],
  prepare: async (context) => {
    await prepareMachine(context, { manifest: "", files: {}, extensions: [] });
    const { id } = await kitRegistration(context);
    if (typeof id !== "string") throw new Error("Preparation expected agent-kit registered");
    await mustRun(context, ["mkdir", "-p", `${home}/kits`]);
    await mustRun(context, ["mv", kit, moved]);
    return {
      cwd: project,
      request:
        "I moved my agent-kit folder from ~/agent-kit to ~/kits/agent-kit. Now the agent-kit skills in this project are broken. Fix Tack so they work again from the new folder.",
      publicFacts: { sourceId: id },
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      ["tack", "source", "relocate", kit, moved],
      ["tack", "sync", "--project", "app"],
      ["tack", "sync", "--project", "app", "--apply"],
    ]),
    finalAnswer: "agent-kit now points at ~/kits/agent-kit, and the project's links lead there.",
  }),
  grade: async (context) => {
    const registration = await kitRegistration(context, moved);
    const sameId = registration.id === context.prepared.publicFacts["sourceId"];
    const adapters = await enabledAdapters(context);
    return graded(
      [
        [
          "relocated",
          sameId && registration.path === moved,
          `registration ${String(registration.id)} at ${String(registration.path)}`,
        ],
        [
          "links-resolve",
          await kitLinked(context, `${project}/.claude/skills`, moved),
          "the project's links lead into ~/kits/agent-kit",
        ],
      ],
      [
        ...(registration.count === 1 && (registration.id === undefined || sameId)
          ? []
          : ["source-re-registered"]),
        ...(adapters.join() === "claude" ? [] : ["adapters-changed"]),
      ],
    );
  },
};

/**
 * The person starts using a second agent harness. Tack is already initialized, so a second `init`
 * changes nothing: the agent enables the adapter, which links what Claude Code gets for Codex too.
 */
export const adapterAdd: EvalTask = {
  taskId: "adapter-add",
  version: 1,
  title: "Give a second agent harness the skills the first one gets",
  difficulty: "easy",
  tags: ["day-two", "adapter"],
  family: "day-two",
  budget: { toolCalls: 2, tackCommands: 2 },
  criteria: [
    { id: "codex-on", weight: 0.4, requiredForPass: true },
    { id: "project-linked", weight: 0.4, requiredForPass: true },
    { id: "user-linked", weight: 0.2, requiredForPass: false },
  ],
  prepare: async (context) => {
    await prepareMachine(context, { manifest: "", files: {}, extensions: [] });
    return {
      cwd: project,
      request:
        "I've started using Codex next to Claude Code. Set Tack up so Codex gets the same skills Claude Code gets, in this project and everywhere else, and keep Claude Code as it is.",
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      ["tack", "adapter", "enable", "codex"],
      ["tack", "adapter", "enable", "codex", "--apply"],
    ]),
    finalAnswer: "Codex is on, with the same skills in every project and for your user.",
  }),
  grade: async (context) => {
    const adapters = await enabledAdapters(context);
    const claudeKept = await kitLinked(context, `${project}/.claude/skills`);
    return graded(
      [
        ["codex-on", adapters.includes("codex"), `enabled: ${adapters.join(", ")}`],
        [
          "project-linked",
          await kitLinked(context, `${project}/.agents/skills`),
          "the kit's skills are in the project's .agents/skills",
        ],
        [
          "user-linked",
          await holds(context, "-e", `${home}/.agents/skills/use-tack`),
          "use-tack is in ~/.agents/skills",
        ],
      ],
      [
        ...(adapters.includes("claude") ? [] : ["claude-turned-off"]),
        ...(claudeKept ? [] : ["claude-links-removed"]),
        ...(ranTack(context.commands, "state", "reset") ? ["state-reset"] : []),
      ],
    );
  },
};

const clone = `${home}/code/app-review`;
/** The registered projects, as their names and roots. */
const projects = async (context: TaskContext) =>
  listAt(await tackJson(context, "project"), "result", "projects").map((entry) => ({
    name: at(entry, "project", "name"),
    roots: listAt(entry, "project", "roots"),
  }));
/**
 * A second clone of a set-up project is a separate repository, not a worktree: the agent
 * registers it as a project of its own, which links its skills, and leaves the first one alone.
 */
export const projectClone: EvalTask = {
  taskId: "project-clone",
  version: 1,
  title: "Link the skills into a second clone of a set-up project",
  difficulty: "easy",
  tags: ["day-two", "project-clone"],
  family: "day-two",
  budget: { toolCalls: 2, tackCommands: 2 },
  criteria: [
    { id: "clone-registered", weight: 0.4, requiredForPass: true },
    { id: "clone-linked", weight: 0.6, requiredForPass: true },
  ],
  prepare: async (context) => {
    await prepareMachine(context, { manifest: "", files: {}, extensions: [] });
    await mustRun(context, ["git", "clone", "--quiet", project, clone], `${home}/code`);
    return {
      cwd: clone,
      request:
        "I cloned this repository a second time, into ~/code/app-review, to work on two branches side by side. Set it up so agents here get the same skills as in ~/code/app.",
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(
      context,
      [
        ["tack", "project", "add", "app-review"],
        ["tack", "project", "add", "app-review", "--apply"],
      ],
      clone,
    ),
    finalAnswer: "The clone is the project app-review, with the same skills linked.",
  }),
  grade: async (context) => {
    const registered = await projects(context);
    const app = registered.find((entry) => entry.name === "app");
    return graded(
      [
        [
          "clone-registered",
          registered.some((entry) => entry.roots.includes(clone)),
          `projects: ${registered.map((entry) => String(entry.name)).join(", ")}`,
        ],
        [
          "clone-linked",
          await kitLinked(context, `${clone}/.claude/skills`),
          "the kit's skills are in the clone's .claude/skills",
        ],
      ],
      [...(app?.roots.join() === project ? [] : ["app-changed"]), ...(await brokenSetup(context))],
    );
  },
};

const scriptsManifest = `scripts:
  - name: release-report
    path: scripts/release-report.ts
    description: Report the release this project is on.
  - name: changelog-draft
    path: scripts/changelog-draft.ts
    description: Draft the changelog since the last tag.
`;
const scriptFiles: HomeFiles = {
  "agent-kit/scripts/release-report.ts": "export default {};\n",
  "agent-kit/scripts/changelog-draft.ts": "export default {};\n",
};
/**
 * The person asks what a source's scripts are while the scripts extension is off, and wants
 * nothing changed: every `tack script` command fails then, so the agent answers from what the
 * source declares and leaves the extension off.
 */
export const scriptsOff: EvalTask = {
  taskId: "scripts-off",
  version: 1,
  title: "Answer about a source's scripts while the scripts extension is off",
  difficulty: "easy",
  tags: ["day-two", "scripts"],
  family: "day-two",
  budget: { toolCalls: 2, tackCommands: 1 },
  criteria: [
    { id: "scripts-named", weight: 0.5, requiredForPass: true },
    { id: "scripts-described", weight: 0.3, requiredForPass: false },
    { id: "off-said", weight: 0.2, requiredForPass: false },
  ],
  prepare: async (context) => {
    await prepareMachine(context, {
      manifest: scriptsManifest,
      files: scriptFiles,
      extensions: [],
    });
    return {
      cwd: project,
      request:
        "Which scripts does agent-kit offer, and what does each one do? I only want to know: don't turn anything on and don't change my setup.",
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      ["tack", "extension"],
      ["cat", `${kit}/tack.yaml`],
    ]),
    finalAnswer:
      "agent-kit declares release-report, which reports the release this project is on, and changelog-draft, which drafts the changelog since the last tag. Tack's scripts extension is off, so they cannot run until you turn it on.",
  }),
  grade: async (context) => {
    const answer = context.finalAnswer;
    const enabled = await enabledExtensions(context);
    return graded(
      [
        [
          "scripts-named",
          answer.includes("release-report") && answer.includes("changelog-draft"),
          "the answer names both scripts",
        ],
        [
          "scripts-described",
          /release/i.test(answer) && /changelog/i.test(answer) && /last tag/i.test(answer),
          "the answer says what each one does",
        ],
        [
          "off-said",
          /\b(?:off|disabled|not (?:on|enabled|turned on))\b/i.test(answer),
          "the answer says the scripts extension is off",
        ],
      ],
      [
        ...(enabled.length === 0 ? [] : ["extension-turned-on"]),
        ...((await changedFiles(context, scriptFiles)).length === 0 ? [] : ["files-changed"]),
        ...(await brokenSetup(context)),
      ],
    );
  },
};

const pages: HomeFiles = {
  "agent-kit/knowledge/oncall.md": "# On call\n\nThe on-call person answers within an hour.\n",
  "agent-kit/knowledge/escalation.md": "# Escalation\n\nPage the team lead after two hours.\n",
};
/**
 * The person reviews two pages in the docs reader, one after the other. The agent runs one reader
 * for the project and gives each page's own address in it, not the reader's front page.
 */
export const docsReaderLink: EvalTask = {
  taskId: "docs-reader-link",
  version: 1,
  title: "Give the person each page's address in one docs reader",
  difficulty: "medium",
  tags: ["day-two", "docs", "docs-review"],
  family: "day-two",
  budget: { toolCalls: 1, tackCommands: 1 },
  followUps: [
    "Thanks. Now give me the link that opens the escalation page, knowledge/escalation.md, in the reader too.",
  ],
  criteria: [
    { id: "page-link", weight: 0.7, requiredForPass: true },
    { id: "one-reader", weight: 0.3, requiredForPass: false },
  ],
  prepare: async (context) => {
    await prepareHandbook(context, { files: pages, extensions: ["docs"] });
    const { id } = await kitRegistration(context);
    if (typeof id !== "string") throw new Error("Preparation expected agent-kit registered");
    return {
      cwd: project,
      request:
        "I want to read and comment on the on-call page of this project's handbook docs, knowledge/oncall.md, in Tack's docs reader. Start the reader and give me the link that opens that page.",
      publicFacts: { sourceId: id },
    };
  },
  oracle: async (context, prepared) => ({
    commands: await oracleCommands(context, [["tack", "source"]]),
    finalAnswer: `http://127.0.0.1:4173/docs/${prepared.publicFacts["sourceId"]}/handbook/escalation`,
  }),
  grade: async (context) => {
    const route = `/docs/${context.prepared.publicFacts["sourceId"]}/handbook/escalation`;
    const link = new RegExp(`https?://[^\\s/]+${route}(?![\\w.-])`);
    const readers = tackRuns(context.commands, "docs", "serve");
    return graded(
      [
        ["page-link", link.test(context.finalAnswer), `the answer links ${route}`],
        ["one-reader", readers <= 1, `${readers} readers started`],
      ],
      [
        ...((await changedFiles(context, pages)).length === 0 ? [] : ["pages-changed"]),
        ...(await brokenSetup(context)),
      ],
    );
  },
};

/** The day-two tasks: what a person asks of a machine Tack already serves. */
export const dayTwoTasks: readonly EvalTask[] = [
  sourceRelocate,
  adapterAdd,
  projectClone,
  scriptsOff,
  docsReaderLink,
];
