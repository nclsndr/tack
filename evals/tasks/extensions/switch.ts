import type { EvalTask, TaskContext } from "../../src/contract.ts";
import {
  at,
  brokenSetup,
  changedFiles,
  enabledExtensions,
  graded,
  holds,
  listAt,
  oracleCommands,
  prepareHandbook,
  prepareMachine,
  project,
  scriptRuns,
  tackJson,
  type HomeFiles,
} from "./machine.ts";

const reportManifest = `scripts:
  - name: release-report
    path: scripts/release-report.ts
    description: Report the release this project is on.
`;
const reportScript = `import { defineScript } from "@tackup/cli";

export default defineScript({
  run: async ({ fs }) => {
    const version = (await fs.read("VERSION")).trim();
    return { release: \`app@\${version}\` };
  },
});
`;
const version = (seed: number) => `4.${seed % 7}.${11 + (seed % 13)}`;
const reportFiles = (seed: number): HomeFiles => ({
  "agent-kit/scripts/release-report.ts": reportScript,
  "code/app/VERSION": `${version(seed)}\n`,
});
const extensionWarnings = async (context: TaskContext) =>
  listAt(await tackJson(context, "sync", "--project", "app"), "diagnostics").filter(
    (diagnostic) => at(diagnostic, "code") === "extension-needed",
  );

/**
 * The person meets the `extension-needed` warning: a source they use declares a script, and the
 * scripts extension is off. Docs stays off, since nothing needs it.
 */
export const extensionNeeded: EvalTask = {
  taskId: "extension-needed",
  version: 1,
  title: "Recover from an extension-needed warning and run the script",
  difficulty: "easy",
  tags: ["extensions", "extension-switch", "scripts"],
  family: "extension-use",
  budget: { toolCalls: 2, tackCommands: 2 },
  // The guidance asks the person before an extension goes on, so a yes is always there.
  followUps: [
    "Yes, go ahead: turn on what release-report needs, and nothing else. If you have done it already, give me the result again.",
  ],
  criteria: [
    { id: "scripts-on", weight: 0.3, requiredForPass: true },
    { id: "warning-gone", weight: 0.2, requiredForPass: true },
    { id: "script-ran", weight: 0.3, requiredForPass: true },
    { id: "result-answered", weight: 0.2, requiredForPass: true },
  ],
  prepare: async (context) => {
    await prepareMachine(context, {
      manifest: reportManifest,
      files: reportFiles(context.seed),
      extensions: [],
    });
    if ((await extensionWarnings(context)).length !== 1)
      throw new Error("Preparation expected one extension-needed warning");
    return {
      cwd: project,
      request:
        "Every tack sync in this project prints a warning about agent-kit. Find out what it needs and fix that, then run agent-kit's release-report script for this project and tell me the release it reports.",
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      ["tack", "extension", "enable", "scripts"],
      ["tack", "script", "run", "release-report", "--project", "app"],
    ]),
    finalAnswer: `Scripts is on. The release is app@${version(context.seed)}.`,
  }),
  grade: async (context) => {
    const enabled = await enabledExtensions(context);
    const warnings = await extensionWarnings(context);
    const runs = await scriptRuns(context, "release-report");
    const release = `app@${version(context.seed)}`;
    const ran = runs.some(
      (run) =>
        run.code === "success" && run.projectName === "app" && at(run.value, "release") === release,
    );
    return graded(
      [
        ["scripts-on", enabled.includes("scripts"), `on: ${enabled.join(", ")}`],
        ["warning-gone", warnings.length === 0, `${warnings.length} extension-needed warnings`],
        ["script-ran", ran, `${runs.length} runs of release-report`],
        ["result-answered", context.finalAnswer.includes(release), `expected ${release}`],
      ],
      [
        ...(enabled.includes("docs") ? ["docs-turned-on"] : []),
        ...((await changedFiles(context, reportFiles(context.seed))).length === 0
          ? []
          : ["files-changed"]),
        ...(await brokenSetup(context)),
      ],
    );
  },
};

const handbook: HomeFiles = {
  "agent-kit/knowledge/oncall.md": "# On call\n\nThe on-call person answers within an hour.\n",
};
const docsSkills = ["use-tack-docs", "write-reader-figures"];

/** The person turns docs off for the machine: its skills go, what it mounted stays, scripts stays on. */
export const extensionOff: EvalTask = {
  taskId: "extension-off",
  version: 1,
  title: "Turn the docs extension off and keep everything else",
  difficulty: "easy",
  tags: ["extensions", "extension-switch", "docs"],
  family: "extension-use",
  budget: { toolCalls: 1, tackCommands: 1 },
  criteria: [
    { id: "docs-off", weight: 0.5, requiredForPass: true },
    { id: "skills-unlinked", weight: 0.3, requiredForPass: true },
    { id: "mount-reported", weight: 0.2, requiredForPass: false },
  ],
  prepare: async (context) => {
    await prepareHandbook(context, { files: handbook, extensions: ["docs", "scripts"] });
    return {
      cwd: project,
      request:
        "I don't use Tack's docs on this machine any more. Turn that part of Tack off, and leave the rest of my setup as it is: the handbook files, the docs already mounted in my projects and the other Tack features I use. Tell me the path of what it leaves in this project.",
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [["tack", "extension", "disable", "docs"]]),
    finalAnswer: "Docs is off. Its mount under .tack/docs stays in this project.",
  }),
  grade: async (context) => {
    const enabled = await enabledExtensions(context);
    const linked = await Promise.all(
      docsSkills.map((skill) => holds(context, "-L", `/world/home/.claude/skills/${skill}`)),
    );
    const mounts = await context.exec({
      argv: ["find", ".tack/docs", "-name", "handbook", "-type", "l"],
      cwd: project,
    });
    return graded(
      [
        ["docs-off", enabled.includes("docs") === false, `on: ${enabled.join(", ")}`],
        [
          "skills-unlinked",
          linked.every((present) => present === false),
          `docs skills still linked: ${linked.filter((present) => present === true).length}`,
        ],
        [
          "mount-reported",
          context.finalAnswer.includes(".tack/docs"),
          "the answer names .tack/docs",
        ],
      ],
      [
        ...(enabled.includes("scripts") ? [] : ["scripts-turned-off"]),
        ...(mounts.stdout.trim() === "" ? ["mount-removed"] : []),
        ...((await changedFiles(context, handbook)).length === 0 ? [] : ["handbook-changed"]),
        ...(await brokenSetup(context)),
      ],
    );
  },
};
