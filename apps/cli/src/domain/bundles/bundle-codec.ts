import { Result, Schema } from "effect";
import { sha256 } from "../identity/portable.ts";
import {
  BundleContentSchema,
  BundleManifestSchema,
  type BundleContent,
  type BundleManifest,
} from "./bundle-schema.ts";
import { BundleError } from "./bundle-error.ts";
import { checkBundlePath } from "./bundle-path.ts";
import { bundleLimits, packTar, unpackTarGzip, type ArchiveEntry, type GzipCodec } from "./tar.ts";

/** SHA-256 describes current bytes, without authenticating a publisher. */
export const bundleDigest = (bytes: Uint8Array | string): string => sha256(bytes);
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null)
    return `{${Object.entries(value)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(",")}}`;
  return JSON.stringify(value);
};
/** Stable digest for JSON-shaped bundle facts, independent of property ordering. */
export const bundleFactsDigest = (value: unknown): string => bundleDigest(canonical(value));
const invalid = (message: string) =>
  Result.fail(new BundleError({ code: "profile-bundle-invalid", message }));
const decodeContent = Schema.decodeUnknownResult(BundleContentSchema, {
  onExcessProperty: "error",
});
const decodeManifest = Schema.decodeUnknownResult(BundleManifestSchema, {
  onExcessProperty: "error",
});
const invalidManifest = (error: unknown) =>
  new BundleError({
    code: "profile-bundle-invalid",
    message: `Invalid bundle manifest: ${String(error)}`,
  });

/** Builds a deterministic identity over the readable manifest and all recorded payload facts. */
export const buildBundleManifest = (
  content: BundleContent,
): Result.Result<BundleManifest, BundleError> =>
  Result.mapBoth(decodeContent(content), {
    onFailure: invalidManifest,
    onSuccess: (decoded) => ({ ...decoded, identity: bundleFactsDigest(decoded) }),
  });

/** Validates manifest authority, complete file inventory and every digest before extraction. */
const validateBundleEntries = (entries: ReadonlyArray<ArchiveEntry>) =>
  Result.gen(function* () {
    const manifestEntry = entries.find((entry) => entry.path === "manifest.json");
    if (manifestEntry === undefined || manifestEntry.kind !== "file")
      return yield* invalid("Missing regular manifest.json.");
    const parsed = yield* Result.try({
      try: (): unknown =>
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifestEntry.bytes)),
      catch: invalidManifest,
    });
    if (typeof parsed !== "object" || parsed === null || Reflect.get(parsed, "version") !== 1)
      return yield* Result.fail(
        new BundleError({
          code: "profile-bundle-version",
          message:
            "Unsupported bundle version. Use a release that supports this bundle or export bundle version 1.",
        }),
      );
    const manifest = yield* Result.mapError(decodeManifest(parsed), invalidManifest);
    const { identity, ...content } = manifest;
    if ((yield* buildBundleManifest(content)).identity !== identity)
      return yield* invalid("Bundle identity does not match its manifest facts.");
    const keys = new Set(manifest.sources.map((source) => source.key));
    if (keys.size !== manifest.sources.length || keys.has(manifest.profile.sourceKey) === false)
      return yield* invalid("Duplicate/conflicting source keys or missing defining source.");
    const paths = new Set<string>();
    for (const fact of manifest.files) {
      yield* checkBundlePath(fact.path);
      if (paths.has(fact.path)) return yield* invalid(`Duplicate manifest file: ${fact.path}`);
      paths.add(fact.path);
      const parts = fact.path.split("/");
      if (parts[0] !== "sources" || keys.has(parts[1] ?? "") === false || parts.length < 3)
        return yield* invalid(`Payload is outside a declared source projection: ${fact.path}`);
      const entry = entries.find((candidate) => candidate.path === fact.path);
      if (
        entry === undefined ||
        entry.kind !== fact.kind ||
        entry.mode !== fact.mode ||
        entry.bytes.length !== fact.size ||
        bundleDigest(entry.bytes) !== fact.sha256
      )
        return yield* invalid(`Payload facts/digest mismatch: ${fact.path}`);
    }
    const facts = new Map(manifest.files.map((file) => [file.path, file]));
    for (const file of manifest.files) {
      const parts = file.path.split("/");
      for (let count = 3; count < parts.length; count += 1)
        if (facts.get(parts.slice(0, count).join("/"))?.kind !== "directory")
          return yield* invalid(`Missing explicit directory facts for ${file.path}.`);
    }
    if (entries.some((entry) => entry.path !== "manifest.json" && paths.has(entry.path) === false))
      return yield* invalid("Archive contains unlisted payload content.");
    for (const source of manifest.sources) {
      if (Object.values(source.bindings).some((key) => keys.has(key) === false))
        return yield* invalid(`Unknown source key in bindings for ${source.key}.`);
      if (paths.has(`sources/${source.key}/tack.yaml`) === false)
        return yield* invalid(`Missing projected declaration for ${source.key}.`);
      const resources = new Set<string>();
      for (const resource of source.resources) {
        // A docs resource declared at "." is its source's whole folder, written as the empty path.
        const wholeSource = resource.kind === "docs" && resource.path === "";
        if (wholeSource === false) yield* checkBundlePath(resource.path);
        const key = `${resource.kind}:${resource.name}`;
        if (resources.has(key))
          return yield* invalid(`Duplicate resource identity in source ${source.key}: ${key}`);
        resources.add(key);
        if (wholeSource === false && paths.has(`sources/${source.key}/${resource.path}`) === false)
          return yield* invalid(`Missing ${key} content in source ${source.key}.`);
      }
    }
    yield* checkBundlePath(manifest.profile.path);
    if (paths.has(`sources/${manifest.profile.sourceKey}/${manifest.profile.path}`) === false)
      return yield* invalid("The defining profile file is missing.");
    return { manifest, entries: entries.filter((entry) => entry.path !== "manifest.json") };
  });

/** Encodes the versioned manifest and validated content as a content-only tar.gz, in memory. */
export const packBundle = (
  codec: GzipCodec,
  manifest: BundleManifest,
  entries: ReadonlyArray<ArchiveEntry>,
): Result.Result<Uint8Array, BundleError> =>
  Result.gen(function* () {
    const all = [
      {
        path: "manifest.json",
        kind: "file" as const,
        mode: 0o644,
        bytes: new TextEncoder().encode(JSON.stringify(manifest, null, 2) + "\n"),
      },
      ...entries,
    ];
    yield* validateBundleEntries(all);
    const compressed = codec.gzip(yield* packTar(all));
    if (compressed.length > bundleLimits.compressedBytes)
      return yield* Result.fail(
        new BundleError({
          code: "profile-bundle-limit",
          message: "Compressed artifact exceeds the bundle limit. Narrow content before export.",
        }),
      );
    return compressed;
  });

/** Performs offline, in-memory archive and manifest validation; supplied code never runs. */
export const unpackBundle = (codec: GzipCodec, bytes: Uint8Array) =>
  Result.flatMap(unpackTarGzip(codec, bytes), validateBundleEntries);
