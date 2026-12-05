import { Effect, Option, Schema } from "effect";
import { Argument, Flag } from "effect/cli";
import {
  booleanFlag,
  cwdFlag,
  optionalFlag,
  optionalIntegerFlag,
  optionalStringFlag,
  projectFlag,
} from "../command/grammar.ts";
import { InvocationIssue } from "../command/invocation-issue.ts";
import { defineCommand, defineGroup } from "../command/spec.ts";
import {
  DocsIconsPayloadSchema,
  DocsListPayloadSchema,
  DocsTargetPayloadSchema,
  ReaderSessionPayloadSchema,
} from "./payloads.ts";
import { ReviewDeliverySchema } from "./review.ts";
import {
  defaultSearchLimit,
  maximumSearchLimit,
  maximumSearchQueryLength,
  ReaderSearchPayloadSchema,
} from "./search.ts";
import { DocsSettingsPayloadSchema } from "./settings.ts";

/** The `docs` group: its commands, and the words below it that run nothing themselves. */
const docsGroup = defineGroup({
  name: "docs",
  owner: "docs",
  shared: {},
  words: { review: "Receive the reviews people send from the docs reader" },
});

/**
 * The project selector of every docs command that reads a project: `--project`, or the registered
 * project containing `--cwd` or the current directory. `docs icons` reads none, so it takes neither.
 */
const docsSelectors = { projectName: projectFlag, cwd: cwdFlag };

/** Keeps only the selectors the operator passed; omitted, the project comes from the cwd. */
const docsSelection = ({
  projectName,
  cwd,
}: {
  readonly projectName: string | undefined;
  readonly cwd: string | undefined;
}) => ({
  ...(projectName === undefined ? {} : { projectName }),
  ...(cwd === undefined ? {} : { cwd }),
});

const requested = (reference: string) => ({ reference });
const sourceId = "00000000-0000-4000-8000-000000000001";
const projectRule =
  "The project is --project, or the registered project containing --cwd or the current directory.";
const reference = Argument.String("reference");

/** The row `docs attach` and `docs detach` share. */
const attachRow = {
  group: "docs",
  usage: "docs attach|detach <reference>",
  summary: "attach a source's docs to a project, then sync",
} as const;

/** `tack docs`: a project's attached docs. */
export const docsList = defineCommand({
  tag: "docs-list",
  owner: "docs",
  grammar: docsSelectors,
  decode: (parsed) => Effect.succeed(docsSelection(parsed)),
  writes: "nothing",
  payloads: { result: DocsListPayloadSchema },
  help: {
    // The core's list commands share this row, which the help map prints once for all three.
    row: {
      group: "docs",
      usage: "docs",
      summary: "bare, list the attached docs",
    },
    description: `Attach source-owned docs, mount them, search and serve them, and resolve writing targets; bare \`docs\` lists a project's attachments. ${projectRule}`,
    examples: [
      { command: "tack docs --project demo" },
      { command: "tack docs --cwd /path/to/worktree" },
    ],
  },
});

/** `tack docs attach`: attach a source's docs resource to a project. */
export const docsAttach = defineCommand({
  tag: "docs-attach",
  owner: "docs",
  group: docsGroup,
  grammar: { ...docsSelectors, name: reference },
  decode: ({ name, ...selection }) =>
    Effect.succeed({ ...docsSelection(selection), resource: requested(name) }),
  operands: { reference: "owned" },
  writes: "intent",
  inverse: "docs-detach",
  payloads: { applied: DocsSettingsPayloadSchema },
  help: {
    row: attachRow,
    description: `Attach a source-owned docs resource to a project; run sync to mount it. ${projectRule}`,
    examples: [
      { command: "tack docs attach handbook" },
      { command: `tack docs attach ${sourceId}:handbook --project demo` },
    ],
  },
});

/** `tack docs detach`: detach a docs resource from a project. */
export const docsDetach = defineCommand({
  tag: "docs-detach",
  owner: "docs",
  group: docsGroup,
  grammar: { ...docsSelectors, name: reference },
  decode: ({ name, ...selection }) =>
    Effect.succeed({ ...docsSelection(selection), resource: requested(name) }),
  operands: { reference: "owned" },
  writes: "intent",
  inverse: "docs-attach",
  payloads: { applied: DocsSettingsPayloadSchema },
  help: {
    row: attachRow,
    description: `Detach a docs resource from a project, clearing it as the writing default; run sync to unmount it. ${projectRule}`,
    examples: [
      { command: "tack docs detach handbook --project demo" },
      { command: `tack docs detach ${sourceId}:handbook --project demo` },
    ],
  },
});

const metadataFlag = (name: string) =>
  optionalFlag(
    Flag.String(name).pipe(Flag.withSchema(Schema.Trim.check(Schema.isMinLength(1)))),
    `Match documents whose ${name} metadata equals this value`,
  );

/** `tack docs search`: search a project's attached documents without a server or a mount. */
export const docsSearch = defineCommand({
  tag: "docs-search",
  owner: "docs",
  group: docsGroup,
  grammar: {
    ...docsSelectors,
    query: Argument.String("query").pipe(
      Argument.withSchema(Schema.Trim.check(Schema.isMaxLength(maximumSearchQueryLength))),
      Argument.withDescription(
        `Search terms, matched case-insensitively together; at most ${maximumSearchQueryLength} characters`,
      ),
    ),
    type: metadataFlag("type"),
    status: metadataFlag("status"),
    tag: metadataFlag("tag"),
    limit: optionalIntegerFlag(
      "limit",
      { minimum: 1, maximum: maximumSearchLimit },
      `Return at most this many hits; defaults to ${defaultSearchLimit}, at most ${maximumSearchLimit}`,
    ).pipe(Flag.map((limit) => limit ?? defaultSearchLimit)),
  },
  decode: ({ query, type, status, tag, limit, ...selection }) =>
    query.length === 0
      ? Effect.fail(
          new InvocationIssue({
            code: "missing-argument",
            message: "Give at least one search term: the docs search query is empty.",
          }),
        )
      : Effect.succeed({
          query,
          limit,
          ...docsSelection(selection),
          ...(type === undefined ? {} : { type }),
          ...(status === undefined ? {} : { status }),
          ...(tag === undefined ? {} : { tag }),
        }),
  operands: { query: "free" },
  writes: "nothing",
  payloads: { result: ReaderSearchPayloadSchema },
  help: {
    row: { group: "docs", usage: "docs search <query>", summary: "search the attached docs" },
    description:
      "Search the project's attached documents with physical source citations, without starting a server or needing a mount",
    examples: [
      { command: "tack docs search ownership --project demo --limit 5" },
      { command: "tack docs search selection --cwd /path/to/worktree --type spec --tag skills" },
    ],
  },
});

/** `tack docs icons`: the Lucide icons docs may use, without a project or registered state. */
export const docsIcons = defineCommand({
  tag: "docs-icons",
  owner: "docs",
  group: docsGroup,
  grammar: {
    word: Argument.String("word").pipe(
      Argument.withSchema(Schema.Trim.check(Schema.isMinLength(1))),
      Argument.withDescription(
        "A word to find in icon names, categories and old Lucide names; omit it to list every icon",
      ),
      Argument.optional,
    ),
  },
  decode: ({ word }) => Effect.succeed(Option.isSome(word) ? { word: word.value } : {}),
  operands: { word: "free" },
  writes: "nothing",
  payloads: { result: DocsIconsPayloadSchema },
  help: {
    row: { group: "docs", usage: "docs icons [word]", summary: "find the icons docs may use" },
    description:
      "List the Lucide icons a document may draw with <Icon name>, by category, with the Lucide version they come from. Use it to pick a name instead of recalling one",
    examples: [{ command: "tack docs icons database" }, { command: "tack docs icons" }],
  },
});

/** `tack docs target`: the verified writing target of the default or a named resource. */
export const docsTarget = defineCommand({
  tag: "docs-target",
  owner: "docs",
  group: docsGroup,
  grammar: {
    ...docsSelectors,
    name: optionalStringFlag("name", "Select an attached docs resource by name"),
  },
  decode: ({ name, ...selection }) =>
    Effect.succeed({
      ...docsSelection(selection),
      ...(name === undefined ? {} : { resource: requested(name) }),
    }),
  writes: "nothing",
  payloads: { result: DocsTargetPayloadSchema },
  help: {
    row: { group: "docs", usage: "docs target", summary: "the verified path to write docs to" },
    description: `Resolve the verified writing target of the default or a named attached docs resource. ${projectRule}`,
    examples: [
      { command: "tack docs target --project demo" },
      { command: "tack docs target --name handbook" },
      { command: `tack docs target --project demo --name ${sourceId}:handbook` },
    ],
  },
});

/** What `docs serve` asks for: the project, whether to keep the browser closed, and the port. */
type DocsServeRequest = {
  readonly projectName?: string;
  readonly cwd?: string;
  /** `false` keeps the browser closed; absent, the host opens one only at an interactive terminal. */
  readonly open?: false;
  readonly port?: number;
  /** The page whose own URL the result reports and the browser opens: its file, or the end of its path. */
  readonly page?: string;
};

/** `tack docs serve`: serve a project's attached documents in the foreground. */
export const docsServe = defineCommand({
  tag: "docs-serve",
  owner: "docs",
  group: docsGroup,
  grammar: {
    ...docsSelectors,
    noOpen: booleanFlag("no-open", "Do not open the local reader in a browser"),
    port: optionalIntegerFlag(
      "port",
      { minimum: 0, maximum: 65535 },
      "Serve the reader on this port; 0 selects an available port",
    ),
    page: optionalStringFlag(
      "page",
      "Report this page's own URL and open it instead of the index. Pass its path in its source, docs folder included, such as knowledge/oncall.md; the end of its path works when that names one page",
    ),
  },
  decode: ({ noOpen, port, page, ...selection }) =>
    Effect.succeed<DocsServeRequest>({
      ...docsSelection(selection),
      ...(noOpen === true ? { open: false } : {}),
      ...(port === undefined ? {} : { port }),
      ...(page === undefined ? {} : { page }),
    }),
  writes: "nothing",
  payloads: { result: ReaderSessionPayloadSchema },
  help: {
    row: { group: "docs", usage: "docs serve", summary: "open the browser reader" },
    description:
      "Serve the attached documents of --project, or of the project containing --cwd, in the foreground until interrupted; the result reports the reader URL, and with --page that page's own URL, which is the link to give for one page. A --page that names no page, or several, fails before the reader starts. A browser opens only in an interactive terminal, unless --no-open is given",
    examples: [
      { command: "tack docs serve --project demo" },
      { command: "tack docs serve --project demo --page knowledge/oncall.md --no-open --port 0" },
      { command: "tack docs serve --cwd /path/to/worktree --no-open --port 0" },
    ],
  },
});

/** `tack docs configure`: a project's docs mount directory and default writing resource. */
export const docsConfigure = defineCommand({
  tag: "docs-configure",
  owner: "docs",
  group: docsGroup,
  grammar: {
    ...docsSelectors,
    destination: optionalStringFlag("destination", "Set the relative docs mount directory"),
    defaultName: optionalStringFlag("default", "Set the default writing resource name"),
    clearDefault: booleanFlag("clear-default", "Clear the default writing resource"),
  },
  decode: ({ destination, defaultName, clearDefault, ...selection }) =>
    clearDefault === true && defaultName !== undefined
      ? Effect.fail(
          new InvocationIssue({
            code: "invalid-flag",
            message: "--clear-default and --default cannot be used together.",
          }),
        )
      : Effect.succeed({
          ...docsSelection(selection),
          clearDefault,
          ...(destination === undefined ? {} : { destination }),
          ...(defaultName === undefined ? {} : { defaultWritingResource: requested(defaultName) }),
        }),
  writes: "intent",
  payloads: { applied: DocsSettingsPayloadSchema },
  help: {
    row: {
      group: "docs",
      usage: "docs configure",
      summary: "set the mount directory and default writing resource",
    },
    description: `Set a project's docs mount directory or default writing resource. ${projectRule}`,
    examples: [
      { command: "tack docs configure --project demo --destination knowledge" },
      { command: "tack docs configure --default handbook" },
      { command: `tack docs configure --project demo --default ${sourceId}:handbook` },
      { command: "tack docs configure --project demo --clear-default" },
    ],
  },
});

/** `tack docs review wait`: receive the next review a person sends from the reader. */
export const docsReviewWait = defineCommand({
  tag: "docs-review-wait",
  owner: "docs",
  group: docsGroup,
  grammar: {
    ...docsSelectors,
    page: optionalStringFlag(
      "page",
      "Wait for the reviews of this page only: its file, or the end of its path when that names one page",
    ),
    timeout: optionalIntegerFlag(
      "timeout",
      { minimum: 1, maximum: 86_400 },
      "Stop waiting after this many seconds; without it, wait until a review arrives",
    ),
  },
  decode: ({ page, timeout, ...selection }) =>
    Effect.succeed({
      ...docsSelection(selection),
      ...(page === undefined ? {} : { page }),
      ...(timeout === undefined ? {} : { timeoutSeconds: timeout }),
    }),
  writes: "receipt",
  stable: true,
  payloads: { applied: ReviewDeliverySchema },
  help: {
    row: {
      group: "docs",
      usage: "docs review wait",
      summary: "receive the next review a person sends",
    },
    description: `Wait until a person sends a review of a page from the docs reader, then print it and mark it received once it is printed, so the next run returns the next one. A review sent while nothing waited is returned at once. When --timeout passes first, the command succeeds with the status timed-out; run it again, a review sent meanwhile is kept. ${projectRule}`,
    examples: [
      { command: "tack docs review wait --project demo --page docs/plan.mdx" },
      { command: "tack docs review wait --project demo --timeout 540" },
    ],
  },
});
