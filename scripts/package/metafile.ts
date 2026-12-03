import { builtinModules } from "node:module";
import type { Metafile } from "esbuild";

/* What esbuild's metafiles prove about the files a build wrote. */

/** The npm package an import names, such as `@rspack/core` for `@rspack/core/dist/x.js`. */
export const packageOf = (specifier: string): string =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

/** The npm packages the outputs of one build import and leave external, without Node's own modules. */
export const externalPackagesOf = (metafile: {
  readonly outputs: Readonly<Record<string, Pick<Metafile["outputs"][string], "imports">>>;
}): ReadonlyArray<string> =>
  Object.values(metafile.outputs).flatMap(({ imports }) =>
    imports.flatMap(({ path, external }) =>
      external === true &&
      path.startsWith("node:") === false &&
      builtinModules.includes(path) === false
        ? [packageOf(path)]
        : [],
    ),
  );

/** The part of an esbuild metafile that says which modules each output file holds. */
type BundledOutputs = {
  readonly outputs: Readonly<
    Record<
      string,
      { readonly inputs: Readonly<Record<string, { readonly bytesInOutput: number }>> }
    >
  >;
};

/** Each npm module the builds keep: its package's directory, its path and the output that holds it. */
const npmModules = (builds: ReadonlyArray<BundledOutputs>) =>
  builds.flatMap(({ outputs }) =>
    Object.entries(outputs).flatMap(([output, { inputs }]) =>
      Object.entries(inputs).flatMap(([input, { bytesInOutput }]) => {
        const directory = /^.*node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(input)?.[0];
        return directory === undefined || bytesInOutput === 0 ? [] : [{ directory, input, output }];
      }),
    ),
  );

/** The directory of every npm package the builds inline, sorted. */
export const inlinedPackages = (builds: ReadonlyArray<BundledOutputs>): ReadonlyArray<string> =>
  [...new Set(npmModules(builds).map(({ directory }) => directory))].sort();

/**
 * Why a process that loads these builds' outputs could run more than one Effect: two copies of the
 * package are inlined, or two output files hold the same module. Builds without Effect prove
 * nothing, so they are a fault too.
 */
export const effectFaults = (builds: ReadonlyArray<BundledOutputs>): ReadonlyArray<string> => {
  const modules = npmModules(builds).filter(({ directory }) =>
    directory.endsWith("node_modules/effect"),
  );
  const [first, second] = [...new Set(modules.map(({ directory }) => directory))].sort();
  if (first === undefined) return ["No build inlines effect."];
  if (second !== undefined) return [`Two copies of effect are inlined: ${first} and ${second}.`];
  const outputsOf = Map.groupBy(modules, ({ input }) => input);
  return [...outputsOf].flatMap(([input, held]) =>
    held.length === 1 ? [] : [`${input} is in ${held.map(({ output }) => output).join(" and ")}.`],
  );
};
