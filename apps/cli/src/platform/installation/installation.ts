import { Effect, Layer } from "effect";
import {
  builtInsRoot,
  installKind,
  linkedBuiltIns,
  packageRun,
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

/** The facts of the process's own install, read from `release.ts`. */
export const InstallationLive = Layer.succeed(Installation, {
  kind: installKind(),
  // Coverage skip: only a pnpm or Volta package install has a manager Tack cannot extend.
  /* v8 ignore next -- @preserve */
  ...(manager === undefined ? {} : { unsupportedManager: manager }),
  payloadPackage: (packageName) => Effect.sync(() => payloadPackage(packageName)),
  // Coverage skip: only the packaged bundle, which the package gate runs, keeps built-ins copies.
  /* v8 ignore start -- @preserve */
  ...(packageRun === true
    ? {
        pruneBuiltIns: ({ home, folders }) =>
          Effect.sync(() => {
            // The request carries no TACK_BUILTINS_DIR, so the prune keeps to the copies under the home.
            const root = builtInsRoot({}, home);
            if (root === undefined) return;
            pruneBuiltIns(root, currentVersionReport().stamp, linkedBuiltIns(root, folders));
          }).pipe(Effect.ignore),
      }
    : {}),
  /* v8 ignore stop -- @preserve */
  crashPoint: (step) =>
    Effect.sync(() => {
      // Only tests set the crash hook; a package build drops it.
      if (typeof __TACK_PACKAGE__ !== "string" && process.env[crashAtVariable] === step)
        process.kill(process.pid, "SIGKILL");
    }),
});
