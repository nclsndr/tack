import { compareCodeUnits } from "@tackup/definitions";
import { Effect } from "effect";
import { unignoredLinksWarning } from "../../domain/hints/setup-warnings.ts";
import { projectIgnoreLines } from "../../domain/status/ignore-lines.ts";
import type { StatusReport } from "../../domain/status/status-schema.ts";
import { isLinkableAddress } from "../../domain/sources/catalog-schema.ts";
import { Git } from "../../services/git.ts";
import { userLinksOf } from "../reconciliation/linked-for-user.ts";
import { selectionWarnings } from "../reconciliation/selection-warnings.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";

/**
 * Per project, the `.gitignore` lines `status --details` lists, harness links, docs mounts and kept
 * mounts alike, whose path Git neither ignores nor tracks in the root holding it: a committed link
 * is the project's choice. When Git refuses the question for a root, such as for a path beyond a
 * folder link, each path is asked alone, and a path Git cannot answer warns nothing: the warning
 * never guesses.
 */
const unignoredLinkWarnings = Effect.fnUntraced(function* (report: StatusReport) {
  const git = yield* Git;
  const keptIn = (
    root: string,
    paths: ReadonlyArray<string>,
  ): Effect.Effect<ReadonlyArray<string>> =>
    git
      .ignoredOrTracked(root, paths)
      .pipe(
        Effect.catch(() =>
          Effect.forEach(paths, (path) =>
            git.ignoredOrTracked(root, [path]).pipe(Effect.orElseSucceed(() => [path])),
          ).pipe(Effect.map((answers) => answers.flat())),
        ),
      );
  const missing = yield* Effect.forEach(
    Map.groupBy(projectIgnoreLines(report), ({ root }) => root),
    ([root, held]) =>
      keptIn(root, [...new Set(held.map(({ path }) => path))]).pipe(
        Effect.map((kept) => held.filter(({ path }) => kept.includes(path) === false)),
      ),
    // Each root is its own question; the answers are regrouped by project below.
    { concurrency: 8 },
  );
  // Grouped in project order: a group keeps the order of its first line.
  const byProject = Map.groupBy(
    missing.flat().toSorted((left, right) => compareCodeUnits(left.projectName, right.projectName)),
    ({ projectName }) => projectName,
  );
  return [...byProject].map(([projectName, held]) =>
    unignoredLinksWarning(
      projectName,
      [...new Set(held.map(({ line }) => line))].toSorted(compareCodeUnits),
    ),
  );
});

/**
 * The setup warnings of a status report: the selection warnings of the projects it reports, as a
 * sync of them reports them, and the links Git does not ignore. Status and doctor both read them.
 */
export const statusWarnings = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  report: StatusReport,
) {
  const catalog = yield* snapshot.catalog;
  const layers = yield* snapshot.profileLayers;
  return [
    ...selectionWarnings(
      snapshot.state,
      catalog,
      userLinksOf(snapshot.state, catalog, layers),
      report.namespaces.flatMap(({ desired, namespace }) =>
        namespace._tag === "project"
          ? [{ projectName: namespace.projectName, selected: desired.filter(isLinkableAddress) }]
          : [],
      ),
      report.scope._tag === "user",
    ),
    ...(yield* unignoredLinkWarnings(report)),
  ];
});
