import type { BuildOptions, Plugin } from "esbuild";
import { join } from "node:path";
import { checkout } from "../shared/checkout.ts";
import { readJson } from "../shared/json.ts";
import { nodeFloor } from "./manifest.ts";
import { packageOf } from "./metafile.ts";

/** What every bundle of a published package has in common. */
export const bundleOptions = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: `node${nodeFloor}`,
  logLevel: "warning",
  metafile: true,
  absWorkingDir: checkout,
} satisfies BuildOptions;

/** Inlines Tack's own workspace packages and the packages `inlined` names; keeps the rest external. */
export const externalPackages = (inlined: ReadonlyArray<string>): Plugin => ({
  name: "tack-external-packages",
  setup: (pluginBuild) => {
    pluginBuild.onResolve({ filter: /^[^./]/ }, (args) =>
      args.path.startsWith("@tackup/") || inlined.includes(packageOf(args.path))
        ? undefined
        : { path: args.path, external: true },
    );
  },
});

/** Gives a bundle this build's version: the CLI reads its own from the root manifest. */
export const stampVersion = (version: string): Plugin => ({
  name: "tack-stamp-version",
  setup: (pluginBuild) => {
    pluginBuild.onLoad({ filter: /[\\/]package\.json$/ }, ({ path }) =>
      path === join(checkout, "package.json")
        ? { contents: JSON.stringify({ ...readJson(path), version }), loader: "json" }
        : undefined,
    );
  },
});
