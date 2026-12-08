import type { ManagedLinkTarget } from "../links/managed-link-schema.ts";

type Placed = { readonly destinationPath: string; readonly target: ManagedLinkTarget };

/**
 * The destination tags whose path holds, or will hold once synced, a link Tack keeps: the links
 * that need a `.gitignore` line.
 */
export const keptLinkTags: ReadonlySet<string> = new Set(["matching", "drift", "expected-absent"]);

/**
 * The `.gitignore` line for a link in a project root: its path from the root, with a leading `/`
 * and no trailing one, since a link is a file to Git, such as `/.claude/skills/review`.
 *
 * @returns `undefined` for a user link, or one outside its root.
 */
export const ignoreLineOf = (destination: Placed): string | undefined => {
  const root = destination.target.canonicalPath;
  return destination.target._tag === "project-root" &&
    destination.destinationPath.startsWith(`${root}/`)
    ? destination.destinationPath.slice(root.length)
    : undefined;
};

/**
 * Names a destination by where it is, as `app:.claude/skills/review` for project `app` or
 * `user:.claude/skills/review` for the user target, so `status` and `doctor` name it alike.
 *
 * @returns `undefined` when the destination is not inside its target's directory.
 */
export const destinationPlace = (destination: Placed): string | undefined => {
  const root = destination.target.canonicalPath;
  const place =
    destination.target._tag === "project-root" ? destination.target.projectName : "user";
  return destination.destinationPath.startsWith(`${root}/`)
    ? `${place}:${destination.destinationPath.slice(root.length + 1)}`
    : undefined;
};
