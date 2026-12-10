import { Effect, FileSystem, Match } from "effect";
import type { CheckFinding } from "../../domain/check/check-schema.ts";
import type { UnresolvedDependencyEdge } from "../../domain/choices/dependency-resolution.ts";
import { catalogEntryPath } from "../../domain/sources/catalog-schema.ts";
import { referenceOfParts, renamedEdgeRepair } from "../../domain/references/resource-reference.ts";
import { dependencyLine } from "./finding-location.ts";
import { andList } from "../../domain/word-lists.ts";

const and = (names: ReadonlyArray<string>) => andList(new Set(names));

/** The finding code of each reason a dependency edge names no single resource. */
const findingCodes = {
  missing: "dependency-missing",
  quarantined: "dependency-quarantined",
  "source-undeclared": "dependency-source-undeclared",
  "source-unregistered": "dependency-source-unchecked",
  "source-unhealthy": "dependency-source-unhealthy",
  ambiguous: "dependency-ambiguous",
} as const satisfies Record<UnresolvedDependencyEdge["failure"]["reason"], string>;

/**
 * Why the edge fails and how to fix it, worded for a check that reads only its paths. `own` is the
 * label of the requester's source.
 */
const explanation = (
  { dependency, failure }: UnresolvedDependencyEdge,
  own: string,
): { readonly why: string; readonly remedy: string } =>
  Match.value(failure).pipe(
    Match.when({ reason: "missing" }, () => ({
      why: `which ${dependency.source} does not provide`,
      remedy: "Correct the name or the source of the dependency.",
    })),
    Match.when({ reason: "quarantined" }, ({ source }) => ({
      why: `which is quarantined in ${source}`,
      remedy: `Run tack source check ${source} to see why, then fix it.`,
    })),
    Match.when({ reason: "source-undeclared" }, ({ ownMatch }) =>
      ownMatch === true
        ? {
            why: `from ${dependency.source}, a label no checked source carries, while ${own} holds a ${dependency.kind} named ${dependency.name}`,
            remedy: renamedEdgeRepair(own, dependency),
          }
        : {
            why: `from ${dependency.source}, which ${own} does not declare`,
            remedy: `Add ${dependency.source} to depends-on in the tack.yaml of ${own}.`,
          },
    ),
    Match.when({ reason: "source-unregistered" }, ({ labels }) => ({
      why: `from ${dependency.source}, which is not among the checked sources`,
      remedy: `Add the folder of ${and(labels)} as another target of the same source check, or register it and check this source by its label, to verify the dependency.`,
    })),
    Match.when({ reason: "source-unhealthy" }, ({ labels, unhealthySources }) => ({
      why: `from ${dependency.source}, which may be a source Tack cannot read`,
      remedy: `Fix the findings of ${and(unhealthySources)}, or add the folder of ${and(labels)} as another target of the same source check.`,
    })),
    // Only a label several sources share makes an edge ambiguous: it names one source by it.
    Match.when({ reason: "ambiguous" }, () => ({
      why: `which several sources named ${dependency.source} provide`,
      remedy: `Give each source named ${dependency.source} its own name in its tack.yaml.`,
    })),
    Match.exhaustive,
  );

/**
 * Whether an edge is broken whatever else is registered. An edge that cannot resolve blocks its
 * requester at sync, so it is an error. An edge to a source the check cannot read is a warning:
 * the check cannot say it is broken.
 */
const severityOf = ({ failure }: UnresolvedDependencyEdge): CheckFinding["severity"] =>
  failure.reason === "source-unregistered" || failure.reason === "source-unhealthy"
    ? "warning"
    : "error";

/**
 * One finding per edge of one source, anchored at the line of the edge in the requester's file.
 * `own` names that source in the messages.
 */
export const dependencyEdgeFindings = Effect.fnUntraced(function* (
  edges: ReadonlyArray<UnresolvedDependencyEdge>,
  own: string,
): Effect.fn.Return<ReadonlyArray<CheckFinding>, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  return yield* Effect.forEach(edges, (edge) =>
    Effect.gen(function* () {
      const { dependency, requester } = edge;
      const file = catalogEntryPath(requester);
      const text = yield* fs.readFileString(file).pipe(
        // Coverage skip: the catalog has just read this file, so only a race can fail the read.
        /* v8 ignore next -- @preserve */
        Effect.orElseSucceed(() => ""),
      );
      const { why, remedy } = explanation(edge, own);
      return {
        code: findingCodes[edge.failure.reason],
        severity: severityOf(edge),
        file,
        line: dependencyLine(text, edge.position),
        message: `${requester.address.kind} ${requester.address.name} needs ${referenceOfParts(dependency)}, ${why}.`,
        remedy,
      };
    }),
  );
});
