import { isAbsolute, relative, sep } from "node:path";

/** A path relative to a folder when it lies inside that folder, otherwise undefined. */
export const pathInside = (folder: string, path: string): string | undefined => {
  const child = relative(folder, path);
  return child === ".." || child.startsWith(`..${sep}`) || isAbsolute(child) ? undefined : child;
};
