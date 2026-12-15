import { Effect, Result } from "effect";
import { ImportRemote } from "../../services/import-remote.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { resolveCatalog } from "../sources/catalog.ts";
import { inspectSources } from "../sources/source.ts";
import type { ImportRecord } from "../../domain/imports/import-record.ts";
import type {
  ImportCheck,
  ImportCheckEntry,
  ImportSummary,
  UpstreamChange,
} from "../../domain/imports/import-schema.ts";
import type { NextCommands } from "../../domain/hints/next-commands.ts";
import { analyzeCandidates, listFolders, loadSkillFiles } from "./import-candidates.ts";
import { isTextBytes, recordFilesOf, type SkillFile } from "./import-files.ts";
import {
  observeImports,
  resolveImport,
  summarizeImport,
  type SourceImport,
} from "./import-inspect.ts";
import {
  canonicalLocationText,
  parseImportLocation,
  type ParsedImportLocation,
} from "./import-location.ts";
import { resolveRef } from "./import-resolve.ts";
import { removeImportCommand } from "./import-verdict.ts";
import { importAddCommand } from "./import.ts";
import { compareFilesToRecord } from "./local-change.ts";
import { unifiedDiff } from "./line-diff.ts";

/** What the operator typed for `import check`. */
export type ImportCheckRequest = {
  /** One imported skill, `name` or `source:name`; absent for every one. */
  readonly reference?: string | undefined;
  /** Whether to add the line changes of each changed file. */
  readonly diff: boolean;
};

/** The line changes of each changed, added or removed file, old revision against new. */
const fileDiffs = (
  before: ReadonlyArray<SkillFile>,
  after: ReadonlyArray<SkillFile>,
  paths: ReadonlyArray<string>,
) => {
  const empty = new Uint8Array();
  const decoder = new TextDecoder();
  return paths.map((path) => {
    const old = before.find((file) => file.path === path)?.bytes ?? empty;
    const next = after.find((file) => file.path === path)?.bytes ?? empty;
    const text = isTextBytes(old) && isTextBytes(next);
    return {
      path,
      lines: text ? unifiedDiff(decoder.decode(old), decoder.decode(next)) : [],
      text,
    };
  });
};

/**
 * The record's location as `import add` parses it: its provider's text and recorded ref, reached
 * over the transport the record names.
 */
const recordLocation = (record: ImportRecord) =>
  Result.map(
    parseImportLocation(
      record.ref === undefined ? record.location : `${record.location}#${record.ref}`,
    ),
    (parsed): ParsedImportLocation => ({ ...parsed, transport: record.transport }),
  );

/** The commands that replace the copy with the new version: remove it, then import it again. */
const takeNewVersion = (
  summary: ImportSummary,
  record: ImportRecord,
  location: ParsedImportLocation,
): NextCommands => {
  const folder = record.path.split("/").slice(0, -1).join("/");
  const upstream = record["upstream-path"];
  const text = canonicalLocationText({
    ...location,
    ...(upstream.length === 0 ? {} : { scope: upstream }),
  });
  return [
    removeImportCommand(summary.reference, summary.local.state === "changed"),
    importAddCommand(
      {
        location: text,
        into: folder.length === 0 ? summary.source : `${summary.source}:${folder}`,
        skills: [summary.name],
        all: false,
        fullDepth: false,
      },
      text,
      "apply",
    ),
  ];
};

/**
 * Why the printed commands could not take the new version, when they could not: a skill renamed
 * upstream, or an import reached over a transport the printed shorthand does not use.
 */
const commandBlocker = (
  summary: ImportSummary,
  upstreamName: string,
  location: ParsedImportLocation,
) => {
  if (upstreamName !== summary.name)
    return {
      code: "import-skill-renamed",
      message: `The upstream skill is now named ${upstreamName}. Import it under that name, then remove ${summary.reference}.`,
    };
  const shorthand = parseImportLocation(`${location.provider.name}:${location.repository}`);
  return Result.isSuccess(shorthand) && shorthand.success.transport !== location.transport
    ? {
        code: "import-transport-differs",
        message: `${summary.reference} was imported over ${location.transport}, which the printed shorthand does not use. Remove it and import it again in the form you used.`,
      }
    : undefined;
};

const noCommands: NextCommands = [];

const notChecked = (code: string, message: string) => ({
  upstream: { state: "not-checked", code, message } satisfies UpstreamChange,
  next: noCommands,
});

/**
 * Fetches one imported skill's upstream at the revision its recorded ref names now and compares
 * it with the record. It reads only: the fetch goes to a scratch area the scope removes.
 */
const checkOne = Effect.fnUntraced(function* (
  item: SourceImport,
  summary: ImportSummary,
  diff: boolean,
) {
  const { record } = item;
  const parsed = recordLocation(record);
  if (Result.isFailure(parsed)) return notChecked(parsed.failure.code, parsed.failure.message);
  const location = parsed.success;
  const remote = yield* ImportRemote;
  const target = location.provider.remote(location);
  const resolved = resolveRef(location, yield* remote.listRefs(target));
  if (Result.isFailure(resolved)) return yield* resolved.failure;
  const revision = resolved.success.commit;
  const unchanged = {
    upstream: { state: "unchanged", revision } satisfies UpstreamChange,
    next: [],
  };
  if (revision === record.revision) return unchanged;
  const folder = record["upstream-path"];
  const session = yield* remote.open(target, revision);
  const tree = (yield* session.treeIds([folder])).get(folder);
  if (tree === undefined)
    return { upstream: { state: "folder-gone", revision } satisfies UpstreamChange, next: [] };
  if (tree === record["upstream-tree"]) return unchanged;
  const analysis = yield* analyzeCandidates({
    session,
    folders: [{ path: folder, place: folder }],
    limits: remote.limits,
  });
  const [candidate] = analysis.candidates;
  // Coverage skip: analysis returns one candidate for each folder it is given.
  /* v8 ignore next -- @preserve */
  if (candidate === undefined) return unchanged;
  const noFiles = { added: [], removed: [], changed: [], executable: [] };
  // A refused folder is not read: a limit refusal means its files may be too large to load.
  if (candidate.verdict.importable === false)
    return {
      upstream: {
        state: "changed",
        revision,
        ...noFiles,
        refusal: { code: candidate.verdict.code, message: candidate.verdict.message },
      } satisfies UpstreamChange,
      next: [],
    };
  const files = yield* loadSkillFiles(session, folder, analysis.tree);
  const change = compareFilesToRecord(
    { files: new Map(recordFilesOf(files).files.map((file) => [file.path, file])), special: [] },
    record,
  );
  // The tree also changes for a link or a submodule, which import never copies.
  if (change.state === "unchanged") return unchanged;
  const { added, removed, changed, executable } = change;
  // A recorded revision that can no longer be fetched leaves the change without its lines.
  const before = diff
    ? yield* remote.open(target, record.revision).pipe(
        Effect.flatMap((old) =>
          listFolders(old, [folder]).pipe(
            Effect.flatMap((entries) => loadSkillFiles(old, folder, entries)),
          ),
        ),
        Effect.option,
      )
    : undefined;
  const refusal = commandBlocker(summary, candidate.name, location);
  return {
    upstream: {
      state: "changed",
      revision,
      added,
      removed,
      changed,
      executable,
      ...(refusal === undefined ? {} : { refusal }),
      ...(before === undefined || before._tag === "None"
        ? {}
        : { diff: fileDiffs(before.value, files, [...changed, ...added, ...removed]) }),
    } satisfies UpstreamChange,
    next: refusal === undefined ? takeNewVersion(summary, record, location) : [],
  };
});

/**
 * `import check`: fetches the upstream of each imported skill, or of the named one, and reports
 * whether it changed since the import. It never writes the copy, the record or state, and an
 * upstream that cannot be compared is reported on its skill without failing the others.
 */
export const checkImports = Effect.fn("imports.checkImports")(function* (
  stateOptions: StateOptions,
  request: ImportCheckRequest,
) {
  const { state } = yield* readInvocationSnapshot(stateOptions);
  const inspections = yield* inspectSources(state);
  const catalog = yield* resolveCatalog(inspections);
  const observed = yield* observeImports(inspections);
  const items =
    request.reference === undefined
      ? observed.imports
      : [yield* resolveImport(observed.imports, request.reference)];
  const imports = yield* Effect.forEach(items, (item) =>
    Effect.gen(function* () {
      const summary = yield* summarizeImport(item, catalog);
      const checked = yield* Effect.scoped(checkOne(item, summary, request.diff)).pipe(
        Effect.catchTags({
          ImportFetchError: (error) => Effect.succeed(notChecked(error.code, error.message)),
          ImportError: (error) => Effect.succeed(notChecked(error.code, error.message)),
        }),
      );
      return { ...summary, ...checked } satisfies ImportCheckEntry;
    }),
  );
  return {
    kind: "import-check",
    imports,
    problems: request.reference === undefined ? observed.problems : [],
  } satisfies ImportCheck;
});
