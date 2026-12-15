import { sorted } from "@tackup/definitions";
import type { AdapterId } from "../adapters/adapter-schema.ts";
import { sharedHookAdapters } from "../adapters/adapter.ts";
import type { ProjectHooksIntent } from "../state/state-intent.ts";

/**
 * Says for each adapter with a shared hook file which projects have their project hooks on and which
 * off, as `status --details` and `doctor` word it. An adapter that is not enabled is named only
 * while a project has its hooks on.
 *
 * @returns Such as `codex on for app, off for site`; `undefined` when there is nothing to say.
 */
export const projectHooksText = (report: {
  readonly enabledAdapters: ReadonlyArray<AdapterId>;
  readonly projects: ReadonlyArray<ProjectHooksIntent>;
}): string | undefined => {
  const texts = sharedHookAdapters.flatMap((adapter) => {
    const isOn = (project: ProjectHooksIntent) =>
      (project.projectHookAdapters ?? []).includes(adapter);
    const on = report.projects.filter(isOn);
    const off = report.projects.filter((project) => isOn(project) === false);
    const isEnabled = report.enabledAdapters.includes(adapter);
    if (report.projects.length === 0 || (isEnabled === false && on.length === 0)) return [];
    const parts = (
      [
        ["on", on],
        ["off", off],
      ] as const
    ).flatMap(([word, projects]) =>
      projects.length === 0
        ? []
        : [`${word} for ${sorted(projects.map(({ name }) => name)).join(", ")}`],
    );
    return [`${adapter}${isEnabled ? "" : " (not enabled)"} ${parts.join("; ")}`];
  });
  return texts.length === 0 ? undefined : texts.join(". ");
};
