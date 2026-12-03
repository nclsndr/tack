import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkout } from "../shared/checkout.ts";
import { readManifest } from "./installed.ts";
import { type Lockfile, lockedResolutions } from "./lockfile.ts";

/** The license files of one package, as a package manager finds them: by name, whatever the case. */
const licenseTexts = (directory: string) =>
  readdirSync(directory)
    .filter((name) => /^(?:licen[cs]e|copying|notice)/i.test(name))
    .map((name) => readFileSync(join(directory, name), "utf8").trim());

/**
 * The license of each npm package a build inlines, which `bun.lock` must resolve.
 *
 * @param packages - The packages' folders, relative to the checkout.
 */
export const thirdPartyLicenses = (packages: ReadonlyArray<string>, lockfile: Lockfile): string => {
  const locked = lockedResolutions(lockfile);
  return packages
    .map((folder) => {
      const manifest = readManifest(folder);
      const resolution = `${manifest.name}@${manifest.version}`;
      if (locked.has(resolution) === false)
        throw new Error(
          `${resolution} is installed, but bun.lock does not resolve it. Run bun install --frozen-lockfile.`,
        );
      return [
        `${resolution} (${manifest.license ?? "no declared license"})`,
        ...licenseTexts(join(checkout, folder)),
      ].join("\n\n");
    })
    .join(`\n\n${"-".repeat(80)}\n\n`);
};
