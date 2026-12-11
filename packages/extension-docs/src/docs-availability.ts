import type { DocsList, SourceResource } from "@tackup/definitions";
import { sameDocsResource } from "./docs-error.ts";

type Issue = DocsList["issues"][number];

/** One attachment that resolves to a declared docs entry, with the issues that stop it loading. */
type ResolvedAttachment = {
  readonly resource: DocsList["resources"][number];
  readonly causes: ReadonlyArray<Issue>;
};

/** Each resource once, in the order it first appears. */
const distinct = (resources: ReadonlyArray<SourceResource>) =>
  resources.reduce<ReadonlyArray<SourceResource>>(
    (known, resource) =>
      known.some((seen) => sameDocsResource(seen, resource)) ? known : [...known, resource],
    [],
  );

/**
 * Which attachments of a project load, derived once for the `docs` view and its warning.
 *
 * - `resolved` is every attachment that resolves, each with the resource-level issues about it: an
 *   empty `causes` means it loads. A resource that resolves and then fails to load is one entry,
 *   not one entry here and one more among the issues.
 * - `unresolved` is every resource-level issue about an attachment that does not resolve at all.
 * - `unavailable` is every attachment that does not load, each once, however many issues name it.
 * - `attached` counts the attachments, resolved or not, each once.
 * - `documentIssues` are the documents that failed inside resources that did load.
 */
export const docsAvailability = ({ resources, issues }: Pick<DocsList, "resources" | "issues">) => {
  const resourceIssues = issues.filter((issue) => issue.path === undefined);
  const resolved = resources.map((resource): ResolvedAttachment => ({
    resource,
    causes: resourceIssues.filter((issue) => sameDocsResource(resource, issue.resource)),
  }));
  const unresolved = resourceIssues.filter((issue) =>
    resources.every((resource) => sameDocsResource(resource, issue.resource) === false),
  );
  const unresolvedResources = distinct(unresolved.map((issue) => issue.resource));
  return {
    resolved,
    unresolved,
    unavailable: [
      ...resolved.flatMap(({ resource, causes }) => (causes.length === 0 ? [] : [resource])),
      ...unresolvedResources,
    ],
    attached: resolved.length + unresolvedResources.length,
    documentIssues: issues.filter((issue) => issue.path !== undefined),
  };
};

/**
 * The `docs-partial` warning: names each attachment that does not load, once, then counts the
 * documents that failed inside resources that did load.
 */
export const unavailableDocsMessage = (docs: Pick<DocsList, "resources" | "issues">) => {
  const { unavailable, documentIssues } = docsAvailability(docs);
  const names = unavailable.map((resource) => resource.name).join(", ");
  return [
    ...(unavailable.length === 0
      ? []
      : [
          unavailable.length === 1
            ? `1 attached docs resource does not load: ${names}.`
            : `${unavailable.length} attached docs resources do not load: ${names}.`,
        ]),
    ...(documentIssues.length === 0
      ? []
      : [
          documentIssues.length === 1
            ? "1 document does not load."
            : `${documentIssues.length} documents do not load.`,
        ]),
  ].join(" ");
};
