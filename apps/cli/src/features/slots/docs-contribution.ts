import { docsSettingsOf } from "@tackup/definitions";
import { Effect } from "effect";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";
import { docsMountRequests } from "../docs/docs-links.ts";
import { figureDetector } from "../reader/page-rules.ts";
import { docsCheck } from "../docs/docs-doctor.ts";
import { docsMountDirectory } from "../docs/docs-resource.ts";

/**
 * What docs puts in the core's slots: the mounts of each project's attached docs, their folders in
 * the sources skill, the mount folder in status, the page rules of `tack check`, and the `docs`
 * doctor check.
 */
export const docsSlots: ExtensionSlots<"docs"> = {
  id: "docs",
  mountRequests: docsMountRequests,
  sourceMounts: (project) => {
    const settings = docsSettingsOf(project.name, project.slice, project.fixed);
    return settings === undefined
      ? []
      : settings.attachments.map((attachment) => ({
          sourceRegistrationId: attachment.sourceRegistrationId,
          name: attachment.name,
          path: `${docsMountDirectory(settings)}/${attachment.sourceRegistrationId}/${attachment.name}`,
        }));
  },
  statusProject: ({ slice }) =>
    slice === undefined || slice.attachments.length === 0
      ? {}
      : { docsDestination: docsMountDirectory(slice) },
  checkRules: [figureDetector],
  doctorChecks: (stateOptions, status, next) =>
    Effect.map(docsCheck(stateOptions, status, next), (check) => [check]),
};
