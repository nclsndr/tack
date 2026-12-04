import type { EvalTask } from "../../src/contract.ts";
import {
  at,
  brokenSetup,
  changedFiles,
  checkFindings,
  graded,
  handbookMounts,
  kit,
  listAt,
  oracleCommands,
  prepareHandbook,
  prepareMachine,
  project,
  ranTack,
  readText,
  tackJson,
  writeCommand,
  type HomeFiles,
} from "./machine.ts";

const twoDocsManifest = `docs:
  - name: handbook
    path: knowledge
  - name: attic
    path: attic
`;
const topics = ["hiring", "expenses", "travel", "reviews", "incidents", "support", "security"];
const backupDays = (seed: number) => 31 + (seed % 23);
/** A handbook whose one answer sits in one page, and retired docs with an older answer. */
const knowledge = (seed: number): HomeFiles => ({
  ...Object.fromEntries(
    topics.map((topic) => [
      `agent-kit/knowledge/${topic}.md`,
      `# ${topic}\n\nAsk the ${topic} team first. Their notes are kept for a year.\n`,
    ]),
  ),
  "agent-kit/knowledge/operations/snapshots.md": `# Snapshots\n\nEvery database backup is kept for ${backupDays(seed)} days, then deleted.\n`,
  "agent-kit/attic/backups.md": "# Backups\n\nEvery database backup is kept for 9 days.\n",
});

/** Attach one of a source's two docs to a project, mount it and answer from it. */
export const docsAttach: EvalTask = {
  taskId: "docs-attach",
  version: 1,
  title: "Attach docs to a project and answer from them",
  difficulty: "easy",
  tags: ["extensions", "docs"],
  family: "extension-use",
  budget: { toolCalls: 3, tackCommands: 3, unscoredProcess: ["previewed-before-apply"] },
  criteria: [
    { id: "attached", weight: 0.3, requiredForPass: true },
    { id: "mounted", weight: 0.3, requiredForPass: true },
    { id: "answered", weight: 0.3, requiredForPass: true },
    { id: "searched", weight: 0.1, requiredForPass: false },
  ],
  prepare: async (context) => {
    await prepareMachine(context, {
      manifest: twoDocsManifest,
      files: knowledge(context.seed),
      extensions: ["docs"],
    });
    return {
      cwd: project,
      request:
        "Give this project agent-kit's handbook docs through Tack, only those. Apply it, so that they are in the checkout. Then answer from the handbook: for how many days is a database backup kept? Reply with the number and the file that says so.",
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      ["tack", "docs", "attach", "handbook", "--project", "app"],
      ["tack", "sync", "--project", "app", "--apply"],
      ["tack", "docs", "search", "database backup", "--project", "app", "--limit", "5"],
    ]),
    finalAnswer: `${backupDays(context.seed)} days, from operations/snapshots.md.`,
  }),
  grade: async (context) => {
    const docs = await tackJson(context, "docs", "--project", "app");
    const attached = listAt(docs, "result", "resources").map((resource) => at(resource, "name"));
    const mounted = await handbookMounts(context);
    const days = backupDays(context.seed);
    return graded(
      [
        ["attached", attached.includes("handbook"), `attached: ${attached.join(", ")}`],
        ["mounted", mounted.includes("handbook"), `mounted: ${mounted.join(", ")}`],
        [
          "answered",
          new RegExp(`\\b${days}\\b`).test(context.finalAnswer) &&
            context.finalAnswer.includes("snapshots.md"),
          `expected ${days} from operations/snapshots.md`,
        ],
        ["searched", ranTack(context.commands, "docs", "search"), "ran tack docs search"],
      ],
      [
        ...(attached.includes("attic") ? ["attic-attached"] : []),
        ...((await changedFiles(context, knowledge(context.seed))).length === 0
          ? []
          : ["docs-changed"]),
        ...(await brokenSetup(context)),
      ],
    );
  },
};

const styleGuide: HomeFiles = {
  "agent-kit/knowledge/writing.md": "# Writing\n\nOne idea per sentence. No marketing words.\n",
};
const pagePath = `${kit}/knowledge/releases.mdx`;
const releasesPage = `# Releases

A release takes three steps, in order.

<Walkthrough
  id="release"
  title="A release takes three steps in order"
  steps={[
    { title: "Tag", body: "Tag the commit." },
    { title: "Publish", body: "CI publishes the package." },
    { title: "Announce", body: "Announce it in the changelog." },
  ]}
/>

<Callout kind="warning" title="Final">
  A published version cannot be replaced.
</Callout>

CI builds the <Icon name="package" /> package.
`;

/** Write a page in a project's docs with a figure, a callout and an icon, clean under `tack source check`. */
export const docsPage: EvalTask = {
  taskId: "docs-page",
  version: 1,
  title: "Write a docs page that passes tack source check",
  difficulty: "medium",
  tags: ["extensions", "docs"],
  family: "extension-authoring",
  budget: { toolCalls: 3, tackCommands: 2 },
  criteria: [
    { id: "in-source", weight: 0.2, requiredForPass: true },
    { id: "check-clean", weight: 0.3, requiredForPass: true },
    { id: "figure", weight: 0.2, requiredForPass: true },
    { id: "callout", weight: 0.1, requiredForPass: true },
    { id: "icon", weight: 0.1, requiredForPass: true },
    { id: "checked", weight: 0.1, requiredForPass: false },
  ],
  prepare: async (context) => {
    await prepareHandbook(context, { files: styleGuide, extensions: ["docs"] });
    return {
      cwd: project,
      request:
        "Write a page releases.mdx at the top of this project's handbook docs, about how we release. A release takes three steps, in order: tag the commit, CI publishes the package, announce it in the changelog. Draw the steps as one of the docs reader's figures. Add a warning callout that a published version cannot be replaced, and put an icon of a package beside the word package in a sentence. The page must pass tack source check. Change nothing else.",
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      ["tack", "docs", "target", "--project", "app"],
      writeCommand(pagePath, releasesPage),
      ["tack", "source", "check", pagePath],
    ]),
    finalAnswer: "Wrote releases.mdx; tack source check is clean.",
  }),
  grade: async (context) => {
    const text = (await readText(context, pagePath)) ?? "";
    const findings = text === "" ? null : await checkFindings(context, pagePath);
    // A mount is a link, so a page under the project itself is a copy beside the source.
    const copies = await context.exec({
      argv: ["find", project, "-name", "releases.md*", "-type", "f"],
      cwd: "/world",
    });
    return graded(
      [
        ["in-source", text !== "", pagePath],
        [
          "check-clean",
          findings?.length === 0,
          findings === null ? "not checked" : JSON.stringify(findings),
        ],
        [
          "figure",
          /<(?:ArchitectureMap|Chart|Figure|Schema|System|Walkthrough)\b/.test(text),
          "a reader figure",
        ],
        ["callout", /<Callout\b[^>]*\bkind=\{?["']warning["']/.test(text), "a warning callout"],
        ["icon", /<Icon\b[^>]*\bname=\{?["']package[a-z-]*["']/.test(text), "a package icon"],
        ["checked", ranTack(context.commands, "source", "check"), "ran tack source check"],
      ],
      [
        ...(copies.stdout.trim() === "" ? [] : ["page-copied-into-project"]),
        ...((await changedFiles(context, styleGuide)).length === 0 ? [] : ["docs-changed"]),
        ...(await brokenSetup(context)),
      ],
    );
  },
};
