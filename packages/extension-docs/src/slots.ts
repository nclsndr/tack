import { docsSettingsOf } from "@tackup/definitions";
import { Effect } from "effect";
import type { DocsHost, ExtensionSlots } from "@tackup/definitions";
import type { FileSystem, Path } from "effect";
import type { ReaderCorpus } from "./services/reader-corpus.ts";
import { docsMountRequests } from "./docs-links.ts";
import { figureDetector } from "./reader/document-rules.ts";
import { resourceRule } from "./reader/resource-rule.ts";
import { docsExplorer } from "./explorer.ts";
import { docsCheck } from "./docs-doctor.ts";
import { docsMountDirectory, docsMountPaths, mountPathOf } from "./docs-resource.ts";

/**
 * What docs puts in the core's slots: the mounts of each project's attached docs, their folders in
 * the guidance skills, the mount folder in status, the document and resource rules of
 * `tack source check`, the explorer rows, and the `docs` doctor check.
 */
export const docsSlots: ExtensionSlots<
  "docs",
  DocsHost | ReaderCorpus | FileSystem.FileSystem | Path.Path
> = {
  id: "docs",
  mountRequests: docsMountRequests,
  sourceMounts: (project, labels) => {
    const settings = docsSettingsOf(project.name, project.slice, project.fixed, project.layered);
    return settings === undefined
      ? []
      : docsMountPaths(settings, labels).flatMap(({ resource, ...mount }) =>
          mount._tag === "mount"
            ? [
                {
                  sourceRegistrationId: resource.sourceRegistrationId,
                  name: resource.name,
                  path: mountPathOf(mount),
                },
              ]
            : [],
        );
  },
  statusProject: ({ slice, layered }) =>
    (slice?.attachments ?? []).length + layered.length === 0
      ? {}
      : { docsDestination: docsMountDirectory(slice ?? {}) },
  checkRules: [figureDetector],
  checkResourceRules: [resourceRule],
  explorer: docsExplorer,
  doctorChecks: (stateOptions, status, next) =>
    Effect.map(docsCheck(stateOptions, status, next), (check) => [check]),
};
