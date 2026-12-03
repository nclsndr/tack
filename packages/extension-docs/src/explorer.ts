import {
  docsSettingsOf,
  docsSliceOf,
  type DocsProject,
  type ExplorerSlot,
} from "@tackup/definitions";
import type { DocsHost } from "@tackup/definitions";
import { Effect } from "effect";
import { attachDocs, detachDocs } from "./docs.ts";
import { sameDocsResource } from "./docs-error.ts";
import { ReaderCorpus } from "./services/reader-corpus.ts";

/** Docs rows of the explorer: a project's attached docs, and the Markdown files a row opens. */
export const docsExplorer: ExplorerSlot<"docs", DocsHost | ReaderCorpus> = {
  attached: (project) =>
    docsSettingsOf(project.name, project.slice, project.fixed, project.layered)?.attachments ?? [],
  staged: (project, changes) => {
    const settings: DocsProject = docsSettingsOf(
      project.name,
      project.slice,
      project.fixed,
      [],
    ) ?? {
      projectName: project.name,
      attachments: [],
    };
    return docsSliceOf(
      changes.reduce((latest, { resource, attached }) => {
        const others = latest.attachments.filter((entry) => !sameDocsResource(entry, resource));
        const { defaultWritingResource, ...rest } = latest;
        return {
          ...rest,
          attachments: attached ? [...others, resource] : others,
          // A detached resource is no longer where the project writes.
          ...(defaultWritingResource !== undefined &&
          (attached || !sameDocsResource(defaultWritingResource, resource))
            ? { defaultWritingResource }
            : {}),
        };
      }, settings),
    );
  },
  attach: (state, projectName, reference) =>
    attachDocs(state, { projectName }, { reference }).pipe(Effect.asVoid),
  detach: (state, projectName, reference) =>
    detachDocs(state, { projectName }, { reference }).pipe(Effect.asVoid),
  preview: Effect.fnUntraced(function* (resource) {
    const reader = yield* ReaderCorpus;
    const corpus = yield* reader
      .loadProject({
        project: { name: "explore", root: resource.sourcePath },
        resources: [
          {
            name: resource.name,
            sourceRegistrationId: resource.sourceRegistrationId,
            sourcePath: resource.sourcePath,
            directoryPath: resource.directoryPath,
            ...(resource.readerConfig === undefined ? {} : { readerConfig: resource.readerConfig }),
          },
        ],
        issues: [],
      })
      .pipe(
        Effect.catch((error) =>
          Effect.succeed({ documents: [], issues: [{ message: error.message }] }),
        ),
      );
    const lines = [
      ...corpus.documents.map((document) => document.relativePath),
      ...corpus.issues.map((issue) => `Cannot load docs: ${issue.message}`),
    ];
    return lines.length === 0 ? ["No Markdown files in the reader corpus."] : lines;
  }),
};
