import { Effect, Result } from "effect";
import { ImportRemote, type FetchSession } from "../../services/import-remote.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { resolveCatalog } from "../sources/catalog.ts";
import { inspectSources } from "../sources/source.ts";
import { splitLocation, type ImportProvider } from "../../domain/imports/providers/provider.ts";
import { providerNamed } from "../../domain/imports/providers/registry.ts";
import type { ImportRecord } from "../../domain/imports/import-record.ts";
import type {
  ImportCheck,
  ImportCheckEntry,
  ImportSummary,
  UpstreamChange,
} from "../../domain/imports/import-schema.ts";
import type { NextCommands } from "../../domain/hints/next-commands.ts";
import { analyzeCandidates, loadSkillFiles } from "./import-candidates.ts";
import { isTextBytes, recordFilesOf, type SkillFile } from "./import-files.ts";
import {
  observeImports,
  resolveImport,
  summarizeImport,
  type SourceImport,
} from "./import-inspect.ts";
import { canonicalLocationText } from "./import-location.ts";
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

/** Reads the regular files of one folder of a fetched revision. */
const readFolder = Effect.fnUntraced(function* (session: FetchSession, folder: string) {
  // A skill at the repository root needs the whole tree, which an empty pathspec list asks for.
  const tree = yield* session.list(folder.length === 0 ? [] : [folder]);
  yield* session.prefetch([folder]);
  return yield* loadSkillFiles(session, folder, tree);
});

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
 * The `import add` location that takes the skill's upstream folder at its recorded ref: the
 * shorthand of the record's provider, scoped to the folder.
 */
const addLocation = (record: ImportRecord, provider: ImportProvider) =>
  canonicalLocationText({
    provider,
    repository: splitLocation(record.location).text,
    ...(record["upstream-path"].length === 0 ? {} : { scope: record["upstream-path"] }),
    ...(record.ref === undefined ? {} : { ref: record.ref }),
  });

/** The commands that replace the copy with the new version: remove it, then import it again. */
const takeNewVersion = (
  summary: ImportSummary,
  record: ImportRecord,
  provider: ImportProvider,
): NextCommands => {
  const folder = record.path.split("/").slice(0, -1).join("/");
  return [
    removeImportCommand(summary.reference, summary.local.state === "changed"),
    importAddCommand(
      {
        location: addLocation(record, provider),
        into: folder.length === 0 ? summary.source : `${summary.source}:${folder}`,
        skills: [summary.name],
        all: false,
        fullDepth: false,
      },
      addLocation(record, provider),
      "apply",
    ),
  ];
};

const unreachable = (code: string, message: string): UpstreamChange => ({
  state: "unreachable",
  code,
  message,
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
  const provider = providerNamed(splitLocation(record.location).provider);
  if (provider === undefined)
    return {
      upstream: unreachable(
        "import-provider-unknown",
        `This Tack has no import provider for ${record.location}.`,
      ),
      next: [],
    };
  const parsed = provider.parseText(splitLocation(record.location).text);
  if (Result.isFailure(parsed))
    return { upstream: unreachable(parsed.failure.code, parsed.failure.message), next: [] };
  const location = {
    ...parsed.success,
    provider,
    transport: record.transport,
    ...(record.ref === undefined ? {} : { ref: record.ref }),
  };
  const remote = yield* ImportRemote;
  const target = provider.remote(location);
  const refs = yield* remote.listRefs(target);
  const resolved = resolveRef(location, refs);
  if (Result.isFailure(resolved)) return yield* resolved.failure;
  const revision = resolved.success.commit;
  if (revision === record.revision)
    return { upstream: { state: "unchanged", revision } satisfies UpstreamChange, next: [] };
  const folder = record["upstream-path"];
  const session = yield* remote.open(target, revision);
  const tree = (yield* session.treeIds([folder])).get(folder);
  if (tree === undefined)
    return { upstream: { state: "folder-gone", revision } satisfies UpstreamChange, next: [] };
  if (tree === record["upstream-tree"])
    return { upstream: { state: "unchanged", revision } satisfies UpstreamChange, next: [] };
  const analysis = yield* analyzeCandidates({
    session,
    folders: [{ path: folder, place: folder }],
    limits: remote.limits,
  });
  const verdict = analysis.candidates[0]?.verdict;
  const files = yield* loadSkillFiles(session, folder, analysis.tree);
  const upstreamFiles = recordFilesOf(files).files;
  const change = compareFilesToRecord(
    {
      files: new Map(upstreamFiles.map((file) => [file.path, file])),
      special: [],
    },
    record,
  );
  // The tree differs, so some file does; an unchanged comparison would mean a broken record.
  const changes =
    change.state === "changed" ? change : { added: [], removed: [], changed: [], executable: [] };
  const before = diff ? yield* readFolder(yield* remote.open(target, record.revision), folder) : [];
  const refusal =
    verdict === undefined || verdict.importable
      ? undefined
      : { code: verdict.code, message: verdict.message };
  const upstream: UpstreamChange = {
    state: "changed",
    revision,
    added: changes.added,
    removed: changes.removed,
    changed: changes.changed,
    executable: changes.executable,
    ...(refusal === undefined ? {} : { refusal }),
    ...(diff
      ? {
          diff: fileDiffs(before, files, [
            ...changes.changed,
            ...changes.added,
            ...changes.removed,
          ]),
        }
      : {}),
  };
  return {
    upstream,
    next: refusal === undefined ? takeNewVersion(summary, record, provider) : [],
  };
});

/**
 * `import check`: fetches the upstream of each imported skill, or of the named one, and reports
 * whether it changed since the import. It never writes the copy, the record or state, and an
 * upstream that cannot be read is reported on its skill without failing the others.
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
          ImportFetchError: (error) =>
            Effect.succeed({ upstream: unreachable(error.code, error.message), next: [] }),
          ImportError: (error) =>
            Effect.succeed({ upstream: unreachable(error.code, error.message), next: [] }),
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
