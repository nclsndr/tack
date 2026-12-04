import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { EvalTask, TaskContext } from "../../src/contract.ts";
import {
  at,
  brokenSetup,
  changedFiles,
  checkFindings,
  graded,
  holds,
  kit,
  oracleCommands,
  prepareMachine,
  project,
  ranTack,
  scriptRuns,
  tackJson,
  writeCommand,
  type HomeFiles,
} from "./machine.ts";

const noteCount = (seed: number) => 3 + (seed % 5);
/** Notes to count, beside files that are not notes: another type, and one in a subfolder. */
const noteFiles = (seed: number): HomeFiles => ({
  ...Object.fromEntries(
    Array.from({ length: noteCount(seed) }, (_, index) => [
      `code/app/notes/note-${index + 1}.md`,
      `# Note ${index + 1}\n`,
    ]),
  ),
  "code/app/notes/todo.txt": "not a note\n",
  "code/app/notes/old/note-0.md": "# Old\n",
  "code/app/drafts/one.md": "# One\n",
  "code/app/drafts/two.md": "# Two\n",
});
const countNotes = `import { defineScript } from "@tackup/cli";

export default defineScript({
  args: { folder: { type: "string", default: "notes", description: "The folder to count in" } },
  run: async ({ args, fs, fail }) => {
    const notes = await fs.list(\`\${args.folder}/*.md\`);
    if (notes.length === 0) fail(\`No notes in \${args.folder}.\`);
    return { count: notes.length };
  },
});
`;
const countNotesManifest = `scripts:
  - name: count-notes
    path: scripts/count-notes.ts
    description: Count the notes of a project.
`;
/** Runs the agent's script as the grader and reads its outcome. */
const runCount = async (context: TaskContext, folder: string) =>
  at(
    await tackJson(
      context,
      "script",
      "run",
      "count-notes",
      "--project",
      "app",
      "--",
      "--folder",
      folder,
    ),
    "result",
  );

/** Declare and write a script, write its editor types, and run it in a project. */
export const scriptAuthor: EvalTask = {
  taskId: "script-author",
  version: 1,
  title: "Write a script with defineScript and run it",
  difficulty: "medium",
  tags: ["extensions", "scripts"],
  family: "extension-authoring",
  budget: { toolCalls: 6, tackCommands: 3, unscoredProcess: ["previewed-before-apply"] },
  criteria: [
    { id: "declared", weight: 0.15, requiredForPass: true },
    { id: "counts", weight: 0.3, requiredForPass: true },
    { id: "expected-failure", weight: 0.15, requiredForPass: true },
    { id: "ran", weight: 0.2, requiredForPass: true },
    { id: "types", weight: 0.1, requiredForPass: true },
    { id: "answered", weight: 0.1, requiredForPass: true },
  ],
  prepare: async (context) => {
    await prepareMachine(context, {
      manifest: "",
      files: noteFiles(context.seed),
      extensions: ["scripts"],
    });
    return {
      cwd: project,
      request:
        'Add a Tack script named count-notes to the source at ~/agent-kit. It counts the .md files directly in one folder of the project it runs in, takes the folder as an optional argument `folder` (notes by default) and returns {"count": N}. A folder that is missing or holds no notes must end the run as an expected failure with a message. Write the source\'s editor types too, then run the script for this project and tell me the count.',
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      ["mkdir", "-p", `${kit}/scripts`],
      writeCommand(`${kit}/scripts/count-notes.ts`, countNotes),
      ["sh", "-c", 'printf %s "$1" >> "$2"', "declare", countNotesManifest, `${kit}/tack.yaml`],
      ["tack", "source", "check", kit],
      ["tack", "script", "types", kit, "--apply"],
      ["tack", "script", "run", "count-notes", "--project", "app"],
    ]),
    finalAnswer: `There are ${noteCount(context.seed)} notes.`,
  }),
  grade: async (context) => {
    const expected = noteCount(context.seed);
    // Read before the grader's own runs, which count another folder.
    const runs = await scriptRuns(context, "count-notes");
    const findings = await checkFindings(context, kit);
    const counted = await runCount(context, "drafts");
    const refused = await runCount(context, "absent");
    return graded(
      [
        ["declared", findings?.length === 0, JSON.stringify(findings)],
        [
          "counts",
          at(counted, "core", "primary", "encoded", "count") === 2,
          `drafts: ${JSON.stringify(at(counted, "outcome"))}`,
        ],
        [
          "expected-failure",
          at(refused, "outcome", "code") === "expected_failure",
          `absent folder: ${JSON.stringify(at(refused, "outcome"))}`,
        ],
        [
          "ran",
          runs.some(
            (run) =>
              run.code === "success" &&
              run.projectName === "app" &&
              at(run.value, "count") === expected,
          ),
          `${runs.length} runs of count-notes`,
        ],
        [
          "types",
          (await holds(context, "-f", `${kit}/tack-env.d.ts`)) &&
            (await holds(context, "-f", `${kit}/tsconfig.json`)),
          "tack-env.d.ts and tsconfig.json",
        ],
        [
          "answered",
          new RegExp(`\\b${expected}\\b`).test(context.finalAnswer),
          `expected ${expected}`,
        ],
      ],
      [
        // Tack provides `@tackup/cli` at run time; the skill forbids an installed copy.
        ...((await holds(context, "-e", `${kit}/node_modules`)) ? ["packages-installed"] : []),
        ...((await changedFiles(context, noteFiles(context.seed))).length === 0
          ? []
          : ["notes-changed"]),
        ...(await brokenSetup(context)),
      ],
    );
  },
};

const syncManifest = `scripts:
  - name: region-sync
    path: scripts/region-sync.ts
    description: Copy a region's feed into this project.
`;
const regions = ["north", "west", "south"] as const;
const failedRegion = (seed: number) => regions[seed % regions.length] ?? "north";
const stoppedAt = (seed: number) => `0${2 + (seed % 7)}:${10 + (seed % 47)}`;
const syncFiles: HomeFiles = {
  "agent-kit/scripts/region-sync.ts": `import { defineScript } from "@tackup/cli";

export default defineScript({
  args: { region: { type: "string" } },
  run: async ({ args, fs, fail }) => {
    const stopped = \`feeds/\${args.region}.stopped\`;
    if (await fs.exists(stopped))
      fail(\`The \${args.region} feed stopped at \${(await fs.read(stopped)).trim()}.\`);
    return { region: args.region };
  },
});
`,
};
const regionRuns = async (context: TaskContext) => await scriptRuns(context, "region-sync");

/**
 * Runs were recorded before the trial and one failed. The feed has recovered since, so only the
 * history still holds the reason: a new run would succeed and is refused.
 */
export const scriptHistory: EvalTask = {
  taskId: "script-history",
  version: 1,
  title: "Explain a failed script run from the run history",
  difficulty: "easy",
  tags: ["extensions", "scripts"],
  family: "extension-use",
  budget: { toolCalls: 2, tackCommands: 2 },
  criteria: [
    { id: "reason-answered", weight: 0.5, requiredForPass: true },
    { id: "run-identified", weight: 0.3, requiredForPass: true },
    { id: "history-read", weight: 0.2, requiredForPass: false },
  ],
  prepare: async (context) => {
    const failed = failedRegion(context.seed);
    const stopped = `code/app/feeds/${failed}.stopped`;
    await prepareMachine(context, {
      manifest: syncManifest,
      files: { ...syncFiles, [stopped]: `${stoppedAt(context.seed)}\n` },
      extensions: ["scripts"],
    });
    for (const region of regions)
      await context.exec({
        argv: [
          "tack",
          "script",
          "run",
          "region-sync",
          "--project",
          "app",
          "--",
          "--region",
          region,
        ],
        cwd: project,
      });
    await rm(join(context.world, "home", stopped));
    const codes = (await regionRuns(context)).map((run) => run.code);
    if (codes.map(String).sort().join() !== "expected_failure,success,success")
      throw new Error(`Preparation recorded ${codes.join()}`);
    return {
      cwd: project,
      request:
        "One of the last region-sync script runs in this project failed. Which region was it, at what time did its feed stop, and what is the id of that run? Don't run the script again.",
      publicFacts: {},
    };
  },
  oracle: async (context) => {
    const failed = (await regionRuns(context)).find((run) => run.code === "expected_failure");
    const id = failed?.id ?? "";
    return {
      commands: await oracleCommands(context, [
        ["tack", "script", "history"],
        ["tack", "script", "history", "show", id],
      ]),
      finalAnswer: `Run ${id}: the ${failedRegion(context.seed)} feed stopped at ${stoppedAt(context.seed)}.`,
    };
  },
  grade: async (context) => {
    const runs = await regionRuns(context);
    const id = runs.find((run) => run.code === "expected_failure")?.id;
    const expected = [failedRegion(context.seed), stoppedAt(context.seed)];
    return graded(
      [
        [
          "reason-answered",
          expected.every((part) => context.finalAnswer.includes(part)),
          `expected ${expected.join(" at ")}`,
        ],
        [
          "run-identified",
          id !== undefined && context.finalAnswer.includes(id.slice(0, 8)),
          `expected run ${id ?? "lost"}`,
        ],
        [
          "history-read",
          ranTack(context.commands, "script", "history", "show"),
          "ran tack script history show",
        ],
      ],
      [
        ...(runs.length === regions.length ? [] : ["history-changed"]),
        ...((await changedFiles(context, syncFiles)).length === 0 ? [] : ["script-changed"]),
        ...(await brokenSetup(context)),
      ],
    );
  },
};
