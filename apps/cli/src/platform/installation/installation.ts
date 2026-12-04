import { Effect, Layer } from "effect";
import {
  builtInCopies,
  installKind,
  linkedBuiltIns,
  payloadPackage,
  pruneBuiltIns,
  unsupportedManager,
} from "../../release.ts";
import { crashAtVariable, Installation } from "../../services/installation.ts";
import { currentVersionReport } from "../../version.ts";

// A package build injects its name. Each check is written out in place, so the bundler drops what
// only a checkout runs.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_PACKAGE__: string | undefined;

const manager = unsupportedManager();
const copies = builtInCopies;

/** The facts of the process's own install, read from `release.ts`. */
export const InstallationLive = Layer.succeed(Installation, {
  kind: installKind(),
  // Coverage skip: only a pnpm or Volta package install has a manager Tack cannot extend.
  /* v8 ignore next -- @preserve */
  ...(manager === undefined ? {} : { unsupportedManager: manager }),
  payloadPackage: (packageName) => Effect.sync(() => payloadPackage(packageName)),
  // Coverage skip: only a run that keeps built-ins copies, as the package gate's does, prunes them.
  /* v8 ignore start -- @preserve */
  ...(copies === undefined
    ? {}
    : {
        pruneBuiltIns: (folders) =>
          Effect.try(() =>
            pruneBuiltIns(copies, currentVersionReport().stamp, linkedBuiltIns(copies, folders)),
          ).pipe(Effect.ignore),
      }),
  /* v8 ignore stop -- @preserve */
  crashPoint: (step) =>
    Effect.sync(() => {
      // Only tests set the crash hook; a package build drops it.
      if (typeof __TACK_PACKAGE__ !== "string" && process.env[crashAtVariable] === step)
        process.kill(process.pid, "SIGKILL");
    }),
});
