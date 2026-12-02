import { Effect } from "effect";
import { docsSettingsFor } from "../../domain/state/state-intent.ts";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";
import { planDocsLinks } from "../docs/docs-links.ts";
import { figureDetector } from "../reader/page-rules.ts";
import { docsCheck } from "../docs/docs-doctor.ts";
import { docsMountDirectory } from "../docs/docs-resource.ts";

/**
 * What docs puts in the core's slots: the mounts of each project's attached docs, their folders in
 * the sources skill, the mount folder in status, the page rules of `tack check`, and the `docs`
 * doctor check.
 */
export const docsSlots: ExtensionSlots = {
  id: "docs",
  mounts: planDocsLinks,
  sourceMounts: (state, projectName) => {
    const settings = docsSettingsFor(state, projectName);
    return settings === undefined
      ? []
      : settings.attachments.map((attachment) => ({
          sourceRegistrationId: attachment.sourceRegistrationId,
          name: attachment.name,
          path: `${docsMountDirectory(settings)}/${attachment.sourceRegistrationId}/${attachment.name}`,
        }));
  },
  statusProject: (state, projectName) => {
    const docs = state.data.projects.find((project) => project.name === projectName)?.extensions
      ?.docs;
    return docs === undefined || docs.attachments.length === 0
      ? {}
      : { docsDestination: docsMountDirectory(docs) };
  },
  checkRules: [figureDetector],
  doctorChecks: (stateOptions, status, next) =>
    Effect.map(docsCheck(stateOptions, status, next), (check) => [check]),
};
