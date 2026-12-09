/**
 * The one key of the reader cache's `build/` folder: Rspack's store and the page stamps there are
 * valid only for the reader code that wrote them.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { compareCodeUnits, isShippedFile } from "@tackup/definitions";
import { Schema } from "effect";

// Each package build injects the digest of the checkout it builds from, the same in both: a bundle has no
// sources to hash.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_READER_CACHE_KEY__: string | undefined;

/** The reader's manifest: its workspace dependencies are reader code too. */
const manifest = "packages/docs/package.json";
/** The lockfile, which pins Rspress, Rspack and the Markdown parsers. */
const lockfile = "bun.lock";

const decodeManifest = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ dependencies: Schema.Record(Schema.String, Schema.String) }),
  ),
);

/** The source folders of the reader and of each workspace package it depends on. */
const codeFolders = (checkout: string) => [
  "packages/docs/src",
  ...Object.keys(decodeManifest(readFileSync(join(checkout, manifest), "utf8")).dependencies)
    .filter((name) => name.startsWith("@tackup/") === true)
    .map((name) => `packages/${name.slice("@tackup/".length)}/src`),
];

/**
 * A digest of the reader code in `checkout`: the shipped files of the reader's source folder and of
 * its workspace dependencies', by path and content, its manifest and the lockfile. A test or test
 * helper changes nothing a reader runs, so it is left out.
 */
export const readerCodeDigest = (checkout: string): string =>
  codeFolders(checkout)
    .flatMap((folder) =>
      readdirSync(join(checkout, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() === true)
        .map((entry) =>
          relative(checkout, join(entry.parentPath, entry.name)).split(sep).join("/"),
        ),
    )
    .filter(isShippedFile)
    .concat(manifest, lockfile)
    .sort(compareCodeUnits)
    .reduce(
      (hash, path) =>
        hash
          .update(`${path}\0`)
          .update(readFileSync(join(checkout, path)))
          .update("\0"),
      createHash("sha256"),
    )
    .digest("hex")
    .slice(0, 32);

/**
 * The key of the reader cache: the digest a package build injected, or in a source run the digest
 * of the checkout this module is in.
 */
export const readerCacheKey = (): string => {
  // Coverage skip: only a package build, which the package gate runs, injects the key.
  /* v8 ignore next -- @preserve */
  if (typeof __TACK_READER_CACHE_KEY__ === "string") return __TACK_READER_CACHE_KEY__;
  return readerCodeDigest(fileURLToPath(new URL("../../../../", import.meta.url)));
};
