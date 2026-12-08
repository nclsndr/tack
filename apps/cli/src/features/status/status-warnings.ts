import { compareCodeUnits } from "@tackup/definitions";
import { Effect } from "effect";
import { unignoredLinksWarning } from "../../domain/hints/setup-warnings.ts";
import { ignoreLineOf, keptLinkTags } from "../../domain/status/destination-place.ts";
import type { StatusReport } from "../../domain/status/status-schema.ts";
import { isLinkableAddress } from "../../domain/sources/catalog-schema.ts";
import { Git } from "../../services/git.ts";
import { userLinksOf } from "../reconciliation/linked-for-user.ts";
import { selectionWarnings } from "../reconciliation/selection-warnings.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";

/**
 * Per project, the `.gitignore` lines of the links Tack keeps in it, as `status --details` lists
 * them, that no ignore rule of the root holding them matches, as Git answers. A root Git cannot
 * read warns nothing: the warning never guesses.
 */
const unignoredLinkWarnings = Effect.fnUntraced(function* (report: StatusReport) {
  const git = yield* Git;
  const links = report.destinations.flatMap(({ _tag, destinationPath, target }) => {
    const line = ignoreLineOf({ destinationPath, target });
    return keptLinkTags.has(_tag) && target._tag === "project-root" && line !== undefined
      ? [{ line, projectName: target.projectName, root: target.canonicalPath }]
      : [];
  });
  const missing = yield* Effect.forEach(
    Map.groupBy(links, ({ root }) => root),
    ([root, held]) =>
      git
        .ignoredPaths(
          root,
          held.map(({ line }) => line.slice(1)),
        )
        .pipe(
          Effect.map((ignored) =>
            held.filter(({ line }) => ignored.includes(line.slice(1)) === false),
          ),
          Effect.orElseSucceed(() => []),
        ),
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
    ),
    ...(yield* unignoredLinkWarnings(report)),
  ];
});
