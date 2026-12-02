import { DocsHost, docsSettingsOf, type StateHandle } from "@tackup/definitions";
import { Effect } from "effect";
import type { DoctorCheck } from "../../domain/doctor/doctor-schema.ts";
import { plural, skippedCheck, sorted } from "../../domain/doctor/doctor-checks.ts";
import type { NextCommand } from "../extensions/slot-contract.ts";
import { inspectDocs } from "./docs.ts";
import { DocsError } from "./docs-error.ts";

/**
 * Attached docs per project: resources or documents that fail to load and conflicting mounts fail
 * the check; mounts still to create or settle only warn. A project whose root cannot be used is
 * left to the `projects` check. Any other failure to observe a project's docs fails the check with
 * its cause: an observation that did not happen is never reported as healthy.
 */
export const docsCheck = Effect.fnUntraced(function* (
  state: StateHandle,
  status: { readonly projects: ReadonlyArray<{ readonly name: string }> },
  next: NextCommand,
) {
  const reader = yield* (yield* DocsHost).read(state);
  const attached = reader.projects.flatMap((project) => {
    const settings = docsSettingsOf(project.name, project.slice, project.fixed);
    return settings !== undefined &&
      settings.attachments.length > 0 &&
      status.projects.some((reported) => reported.name === project.name)
      ? [settings]
      : [];
  });
  if (attached.length === 0)
    return skippedCheck("docs", "No docs resource is attached to a project.");
  const findings = yield* Effect.forEach(attached, ({ projectName }) =>
    inspectDocs(state, { projectName }).pipe(
      Effect.map((docs) => ({
        projectName,
        unloadable: docs.issues.length > 0,
        conflict: docs.mounts.some((mount) => mount.state === "conflict"),
        pending: docs.mounts.some((mount) => mount.state !== "mounted"),
      })),
      Effect.map((finding) => ({ ...finding, failure: undefined as string | undefined })),
      Effect.catch((error) =>
        Effect.succeed({
          projectName,
          unloadable: false,
          conflict: false,
          pending: false,
          // Only the root-ineligible case belongs to the `projects` check; anything else did not
          // observe the docs, so it cannot be a pass.
          failure:
            error instanceof DocsError && error.code === "docs-project-unavailable"
              ? undefined
              : error.message,
        }),
      ),
    ),
  );
  const unobserved = findings.filter(({ failure }) => failure !== undefined);
  const [firstUnobserved] = unobserved;
  if (firstUnobserved !== undefined)
    return {
      id: "docs",
      outcome: "failed",
      message: `${plural(unobserved.length, "project")} whose docs could not be observed: ${firstUnobserved.failure}`,
      subjects: sorted(unobserved.map(({ projectName }) => projectName)),
      next: next(["tack", "docs", "--project", firstUnobserved.projectName]),
    } satisfies DoctorCheck;
  const problems = findings
    .filter(({ unloadable, pending }) => unloadable || pending)
    .map((finding) => ({ ...finding, failing: finding.unloadable || finding.conflict }));
  const first = problems.find(({ failing }) => failing) ?? problems[0];
  if (first === undefined)
    return {
      id: "docs",
      outcome: "ok",
      message: `${plural(attached.length, "project")} with attached docs, all mounted and loading.`,
    } satisfies DoctorCheck;
  return {
    id: "docs",
    outcome: first.failing ? "failed" : "warning",
    message: first.failing
      ? `${plural(problems.length, "project")} with a docs resource or document that fails to load, or a conflicting mount.`
      : `${plural(problems.length, "project")} with an attached docs resource that is not mounted.`,
    subjects: sorted(problems.map(({ projectName }) => projectName)),
    // Mounts are repaired by reconciling; a document or resource that fails to load is inspected.
    next: next(
      first.unloadable && !first.conflict && !first.pending
        ? ["tack", "docs", "--project", first.projectName]
        : ["tack", "sync", "--project", first.projectName],
    ),
  } satisfies DoctorCheck;
});
