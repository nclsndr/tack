import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { readerCodeDigest } from "../../packages/docs/src/corpus/cache-key.ts";
import { checkout } from "../shared/checkout.ts";
import { buildCliPackage, type BuildStamp } from "./cli-package.ts";
import { buildCommit, commitsAhead } from "./commit.ts";
import { buildDocsPackage } from "./docs-package.ts";
import { readManifest, requireLockedInstall } from "./installed.ts";
import { readLockfile } from "./lockfile.ts";
import { packageLinks, packageManifest, packageVersion, type PackageId } from "./manifest.ts";

/** The published packages a build wrote, and what it stamped. */
export type BuiltPackages = BuildStamp & {
  readonly output: string;
  readonly folders: Readonly<Record<PackageId, string>>;
};

/** Writes a package's manifest, its README on npm and its license beside what the build made. */
const writePackage = (
  folder: string,
  id: PackageId,
  own: Readonly<Record<string, unknown>>,
  version: string,
) => {
  mkdirSync(folder, { recursive: true });
  cpSync(join(checkout, "LICENSE"), join(folder, "LICENSE"));
  cpSync(join(checkout, packageLinks[id].directory, "npm-readme.md"), join(folder, "README.md"));
  writeFileSync(
    join(folder, "package.json"),
    `${JSON.stringify(packageManifest(id, own, version), null, 2)}\n`,
  );
};

/**
 * Builds Tack as two plain npm packages that run on Node or Bun, `cli/` and `docs/` in an empty
 * directory. Both carry the checkout's version, or the Experimental one that `TACK_PACKAGE_VERSION`
 * names.
 *
 * @param output - An absolute directory that does not exist yet.
 */
export const buildPackages = async (
  output: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<BuiltPackages> => {
  if (isAbsolute(output) === false || existsSync(output) === true)
    throw new Error("Pass an absolute output directory that does not exist yet.");
  const stamp = {
    version: packageVersion(
      readManifest(".").version ?? "0.0.0",
      environment["TACK_PACKAGE_VERSION"],
    ),
    commit: buildCommit(checkout, environment),
    ahead: commitsAhead(checkout),
    readerCacheKey: readerCodeDigest(checkout),
  };
  const lockfile = readLockfile(checkout);
  requireLockedInstall(lockfile);

  const folders = { cli: join(output, "cli"), docs: join(output, "docs") };
  const cli = await buildCliPackage(folders.cli, stamp, lockfile);
  const docs = await buildDocsPackage(folders.docs, lockfile, stamp.readerCacheKey);
  writePackage(folders.cli, "cli", cli, stamp.version);
  writePackage(folders.docs, "docs", docs, stamp.version);
  return { ...stamp, output, folders };
};
