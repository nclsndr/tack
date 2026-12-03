import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Packs one package folder into a directory, with whichever package manager a caller runs. */
export type PackOne = (folder: string, destination: string) => void;

/**
 * Packs a package folder into its own directory and returns the tarball's path, whatever the package
 * manager names it.
 */
export const packInto = (folder: string, destination: string, packOne: PackOne): string => {
  mkdirSync(destination, { recursive: true });
  packOne(folder, destination);
  const tarball = readdirSync(destination).find((name) => name.endsWith(".tgz"));
  if (tarball === undefined) throw new Error(`Packing ${folder} produced no tarball.`);
  return join(destination, tarball);
};
