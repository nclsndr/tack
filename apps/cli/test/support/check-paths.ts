import { Effect } from "effect";
import { runChecks } from "../../src/features/check/check-paths.ts";
import {
  bundleCheckInput,
  profileCheckInput,
  sourceCheckInput,
} from "../../src/features/check/path-discovery.ts";

/**
 * Checks paths without state, each as the verb that takes it reads it: a `.tar.gz` file as
 * `bundle check`, a profile YAML file as `profile check`, and anything else as `source check`. The
 * folders of the sources among them resolve each other's profiles and dependency edges.
 */
export const checkPaths = (
  paths: ReadonlyArray<string>,
  options: Parameters<typeof runChecks>[1] = {},
) =>
  Effect.forEach(paths, (path) =>
    path.endsWith(".tar.gz")
      ? bundleCheckInput(path)
      : /\.ya?ml$/.test(path) && path.endsWith("tack.yaml") === false
        ? profileCheckInput(path)
        : sourceCheckInput(path),
  ).pipe(Effect.flatMap((inputs) => runChecks(inputs, options)));
