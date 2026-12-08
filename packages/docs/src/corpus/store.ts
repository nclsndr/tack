/**
 * The reader cache's `build/` folder, which only the serving session writes. Its manifest names the
 * key everything in the folder was written under.
 */
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { Option, Schema } from "effect";
import { writeWhole } from "../write-whole.ts";

/** The manifest's name in the folder. */
const manifestFile = "cache.json";

/**
 * What decides whether the folder is kept: the key in its manifest. The manifest also says when the
 * key was set, for whoever debugs the cache.
 */
const decodeManifest = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ key: Schema.String })),
);

/** The key the folder at `buildCache` was written under, or `undefined` when no manifest says. */
const writtenKey = async (buildCache: string) =>
  Option.getOrUndefined(
    decodeManifest(await readFile(join(buildCache, manifestFile), "utf8").catch(() => undefined)),
  )?.key;

/**
 * Makes `buildCache` hold only what was written under `key`. A folder whose manifest names `key`
 * stays as it is; any other, a missing or unreadable manifest included, is emptied, then given a
 * manifest that names `key`. Call it holding the session's lock, before anything reads the folder.
 */
export async function claimBuildCache(buildCache: string, key: string): Promise<void> {
  if ((await writtenKey(buildCache)) === key) return;
  await rm(buildCache, { recursive: true, force: true });
  await writeWhole(join(buildCache, manifestFile), { key, written: new Date().toISOString() });
}
