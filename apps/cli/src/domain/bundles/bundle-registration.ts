import { Result } from "effect";
import type { BundleManifest } from "./bundle-schema.ts";
import { BundleError } from "./bundle-error.ts";
import { bundleDigest } from "./bundle-codec.ts";
import type { SourceRegistration } from "../sources/source-schema.ts";

/** The folder in the state directory that holds the payload of each bundle revision, by its digest. */
export const bundlesFolder = "bundles";

/** A stable, distinct local reference for one verified artifact projection. */
export const bundleSourceLabel = (
  bundle: Pick<NonNullable<SourceRegistration["bundle"]>, "identity" | "sourceKey">,
) => `bundle-${BigInt(`0x${bundleDigest(`${bundle.identity}:${bundle.sourceKey}`)}`).toString(36)}`;

const identityRefusal = (message: string) =>
  Result.fail(new BundleError({ code: "profile-bundle-identity", message }));

/** Creates recipient-local identities and explicit source bindings; sender state is never consulted. */
export const bundleRegistrations = (
  manifest: BundleManifest,
  ids: ReadonlyMap<string, string>,
  pathForKey: (key: string) => string,
): Result.Result<ReadonlyArray<SourceRegistration>, BundleError> =>
  Result.all(
    manifest.sources.map((source) => {
      const id = ids.get(source.key);
      if (id === undefined) return identityRefusal(`Missing recipient identity for ${source.key}.`);
      const prefix = `sources/${source.key}/`;
      return Result.map(
        Result.all(
          Object.entries(source.bindings).map(([name, key]) => {
            const target = ids.get(key);
            return target === undefined
              ? identityRefusal(`Unknown source binding ${name} → ${key}.`)
              : Result.succeed([name, target] as const);
          }),
        ),
        (bindings): SourceRegistration => ({
          id,
          canonicalPath: pathForKey(source.key),
          bundle: {
            identity: manifest.identity,
            sourceKey: source.key,
            bindings: Object.fromEntries(bindings),
            sourceKeys: source.bindings,
            files: manifest.files
              .filter((file) => file.path.startsWith(prefix))
              .map((file) => ({ ...file, path: file.path.slice(prefix.length) })),
          },
        }),
      );
    }),
  );
