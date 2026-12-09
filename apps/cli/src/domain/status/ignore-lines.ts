import type { ManagedLinkTarget } from "../links/managed-link-schema.ts";

/** The destination tags whose path holds, or will hold once synced, a link Tack keeps. */
const keptLinkTags: ReadonlySet<string> = new Set(["matching", "drift", "expected-absent"]);

/** What a status report holds that decides the `.gitignore` lines of its projects. */
type IgnoreLineSource = {
  readonly destinations: ReadonlyArray<{
    readonly _tag: string;
    readonly destinationPath: string;
    readonly target: ManagedLinkTarget;
  }>;
  readonly projects: ReadonlyArray<{
    readonly name: string;
    readonly docsDestination?: string;
    readonly roots: ReadonlyArray<{ readonly path: string }>;
  }>;
  readonly keptMounts?: ReadonlyArray<{
    readonly destinationPath: string;
    readonly projectName: string;
  }>;
};

/**
 * One `.gitignore` line a project needs, with the root and the path Git is asked about for it. A
 * line is a path from the root: a link is a file to Git, so its line ends without `/`, and a folder
 * of mounts ends with `/`. Git is asked about what Tack keeps there, the link or the docs folder
 * itself, rather than the whole `.tack/` folder, so a narrower rule or a committed file beside it
 * does not decide. `docs` marks the line of the project's docs mounts.
 */
export type IgnoreLine = {
  readonly projectName: string;
  readonly root: string;
  readonly line: string;
  /** The path from the root that Git is asked about, without the leading `/`. */
  readonly path: string;
  readonly docs: boolean;
};

/**
 * The `.gitignore` line for a path from the root: the whole `.tack/` folder for one inside it,
 * which Tack owns, or the path itself.
 */
const lineOf = (path: string) => (path.startsWith(".tack/") ? "/.tack/" : `/${path}`);

/**
 * Every `.gitignore` line the reported projects need, once per root that holds it: one per
 * harness link Tack keeps there, the docs mounts' folder in each root of a project with docs
 * attached, and the mounts an extension that is off keeps, the `.tack/` folder for those inside it.
 * `status --details` prints the lines, and `link-not-ignored` asks Git about their paths.
 */
export const projectIgnoreLines = (report: IgnoreLineSource): ReadonlyArray<IgnoreLine> => [
  ...report.projects.flatMap(({ docsDestination, name, roots }) =>
    docsDestination === undefined
      ? []
      : roots.map(({ path }) => ({
          projectName: name,
          root: path,
          line: lineOf(`${docsDestination}/`),
          path: `${docsDestination}/`,
          docs: true,
        })),
  ),
  ...report.destinations.flatMap(({ _tag, destinationPath, target }) =>
    target._tag === "project-root" &&
    keptLinkTags.has(_tag) &&
    destinationPath.startsWith(`${target.canonicalPath}/`)
      ? [
          {
            projectName: target.projectName,
            root: target.canonicalPath,
            line: destinationPath.slice(target.canonicalPath.length),
            path: destinationPath.slice(target.canonicalPath.length + 1),
            docs: false,
          },
        ]
      : [],
  ),
  ...(report.keptMounts ?? []).flatMap(({ destinationPath, projectName }) => {
    const root = report.projects
      .find(({ name }) => name === projectName)
      ?.roots.find(({ path }) => destinationPath.startsWith(`${path}/`));
    if (root === undefined) return [];
    const path = destinationPath.slice(root.path.length + 1);
    return [{ projectName, root: root.path, line: lineOf(path), path, docs: false }];
  }),
];
