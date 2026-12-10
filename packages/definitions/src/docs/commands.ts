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
const reference = Argument.String("reference").pipe(
  Argument.withDescription("A docs resource: name or source:name"),
);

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
    description:
      "Attach source-owned docs to a project, mount, search and serve them, and resolve writing targets; bare, list a project's attachments. The project is --project, or the registered project containing --cwd or the current directory",
    examples: [{ command: "tack docs --project demo" }],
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
    description: "Attach a source-owned docs resource to a project; sync mounts it",
    examples: [{ command: "tack docs attach handbook --project demo" }],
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
    description:
      "Detach a docs resource from a project and clear it as the writing default; sync unmounts it",
    examples: [{ command: "tack docs detach handbook --project demo" }],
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
      "Search the project's attached documents, citing each source file; needs no server or mount",
    examples: [
      { command: "tack docs search ownership --project demo --limit 5" },
      { command: "tack docs search selection --type spec --tag skills" },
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
      "List the Lucide icons a document may draw with <Icon name>, by category, with their Lucide version; pick a name here rather than recall one",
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
    description:
      "Resolve the verified writing target of the default, or a named, attached docs resource",
    examples: [
      { command: "tack docs target --project demo" },
      { command: "tack docs target --name handbook" },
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

/** `tack docs serve`: serve the pages of a project's attached documents in the foreground. */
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
      "Report and open this page's own URL; pass its path in its source, docs folder included, such as knowledge/oncall.md",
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
      "Serve the pages of the project's attached documents in the foreground until interrupted, and report the reader URL; with --page, also that page's own URL, the link to give for one page. A --page that names no page, or several, fails before the reader starts. A browser opens only in an interactive terminal, unless --no-open",
    examples: [
      { command: "tack docs serve --project demo" },
      { command: "tack docs serve --no-open --port 0" },
      { command: "tack docs serve --page knowledge/oncall.md --no-open --port 0" },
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
    description: "Set a project's docs mount directory or default writing resource",
    examples: [
      { command: "tack docs configure --project demo --destination knowledge" },
      { command: "tack docs configure --default handbook" },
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
      "Wait only for reviews of this page: its file, or the end of its path when that names one page",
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
    description:
      "Wait until a person sends a review of a page from the docs reader, print it and mark it received, so the next run returns the next one; a review sent while nothing waited returns at once. When --timeout passes first, it succeeds with the status timed-out and keeps later reviews for the next run",
    examples: [
      { command: "tack docs review wait --project demo --page docs/plan.mdx" },
      { command: "tack docs review wait --project demo --timeout 540" },
    ],
  },
});
