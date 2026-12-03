// Builds the offline npm registry from an npm lockfile:
//   node npm-registry-build.mjs <package-lock.json> <output directory>
// `registry.json` holds each package's registry document, and `tarballs/` the tarballs of the
// packages npm can install on this platform. A package of another platform keeps its document, so
// npm skips it by its `os`, `cpu` and `libc`.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const [lockfile, output] = process.argv.slice(2);
const lock = JSON.parse(await readFile(lockfile, "utf8"));
const tarballs = join(output, "tarballs");
await mkdir(tarballs, { recursive: true });

// Only what npm reads from a version's document; the lockfile's own bookkeeping stays out.
const documentFields = [
  "version",
  "bin",
  "bundleDependencies",
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "peerDependenciesMeta",
  "engines",
  "os",
  "cpu",
  "libc",
  "hasInstallScript",
];
const supports = (allowed, actual) =>
  allowed === undefined ||
  (allowed.includes(`!${actual}`) === false &&
    (allowed.includes(actual) || allowed.every((value) => value.startsWith("!"))));
const libc =
  process.platform !== "linux"
    ? undefined
    : process.report.getReport().header.glibcVersionRuntime === undefined
      ? "musl"
      : "glibc";
const installable = (entry) =>
  supports(entry.os, process.platform) &&
  supports(entry.cpu, process.arch) &&
  (entry.libc === undefined || supports(entry.libc, libc));

const documents = {};
for (const [path, entry] of Object.entries(lock.packages)) {
  // The root is no package, and a bundled dependency ships inside its parent's tarball.
  if (path === "" || entry.inBundle === true) continue;
  const name = entry.name ?? path.slice(path.lastIndexOf("node_modules/") + 13);
  const tarball = `${name.replace("/", "-")}-${entry.version}.tgz`;
  const document = (documents[name] ??= { name, "dist-tags": {}, versions: {} });
  if (document.versions[entry.version] !== undefined) continue;
  document["dist-tags"].latest ??= entry.version;
  document.versions[entry.version] = {
    name,
    ...Object.fromEntries(
      documentFields
        .filter((field) => entry[field] !== undefined)
        .map((field) => [field, entry[field]]),
    ),
    dist: { tarball, integrity: entry.integrity },
  };
  if (installable(entry) === false) continue;
  const destination = join(tarballs, tarball);
  if (entry.resolved.startsWith("file:")) {
    const source = entry.resolved.slice("file:".length);
    await copyFile(resolve(dirname(lockfile), source), destination);
  } else {
    const response = await fetch(entry.resolved);
    if (response.ok === false) throw new Error(`${entry.resolved}: ${response.status}`);
    await writeFile(destination, Buffer.from(await response.arrayBuffer()));
  }
}
await writeFile(join(output, "registry.json"), JSON.stringify(documents));
