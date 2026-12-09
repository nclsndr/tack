import { isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** A path relative to a folder, with `/` separators, when it lies inside that folder; otherwise undefined. */
export const pathInside = (folder: string, path: string): string | undefined => {
  const child = relative(folder, path);
  return child === ".." || child.startsWith(`..${sep}`) || isAbsolute(child)
    ? undefined
    : child.split(sep).join("/");
};

/** The file a stack frame or a module error names, given as a `file:` URL or as a path. */
export const pathOfPlace = (place: string): string =>
  place.startsWith("file://") ? fileURLToPath(place) : place;
