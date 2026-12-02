import { reportMountLink } from "../../src/domain/links/mount-schema.ts";
import type { MountPlan, MountLink } from "../../src/domain/links/mount-schema.ts";
import { crashApplyRegistrationId } from "./crash-apply-catalog.ts";

/** The project every crash-mixed docs mount belongs to, below `home`. */
export const mixedProjectRoot = (home: string) => `${home}/project`;

/** The directory of the `index`-th docs source below `sourcesDirectory`. */
export const mixedDocsSource = (sourcesDirectory: string, index: number) =>
  `${sourcesDirectory}/docs/doc-${String(index).padStart(3, "0")}`;

/** The docs mounts of `count` docs resources, one per source directory `mixedDocsSource` names. */
export const mixedDocsMounts = (
  home: string,
  sourcesDirectory: string,
  count: number,
): ReadonlyArray<MountLink> =>
  Array.from({ length: count }, (_, index): MountLink => {
    const name = `doc-${String(index).padStart(3, "0")}`;
    const root = mixedProjectRoot(home);
    return {
      projectName: "workspace",
      root,
      resource: { kind: "docs" as const, sourceRegistrationId: crashApplyRegistrationId, name },
      destinationPath: `${root}/.tack/docs/${crashApplyRegistrationId}/${name}`,
      sourceDirectoryPath: mixedDocsSource(sourcesDirectory, index),
    };
  });

/** A docs plan that creates each of the mounts that `missing` accepts. */
export const mixedDocsPlan = (
  mounts: ReadonlyArray<MountLink>,
  missing: (mount: MountLink) => boolean = () => true,
): MountPlan => ({
  owner: "docs" as const,
  actions: mounts.map((mount) => ({
    action: missing(mount) ? ("create" as const) : ("keep" as const),
    evidence: reportMountLink(mount),
  })),
  complete: true,
  issues: [],
  kind: "mount-plan",
});
