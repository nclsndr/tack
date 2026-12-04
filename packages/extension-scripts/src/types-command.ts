import { Effect, type FileSystem, type Path } from "effect";
import {
  ExtensionFailure,
  type ExtensionHost,
  implementFor,
  ScriptsHost,
  isPathSpelling,
  scriptTypes,
  type TypesPlan,
  type ViewKit,
} from "@tackup/definitions";
import { TypesTargetError, typesStubName, writeTypes } from "./script-types.ts";
import { typesViews } from "./views/types-view.ts";

/** Pairs the `script types` spec with its implementation, for the core as the scripts extension's host. */
const implement = implementFor<ExtensionHost<ScriptsHost | FileSystem.FileSystem | Path.Path>>();

/** A warning when the source's own `tsconfig.json` may leave the stub out of the editor's project. */
const scopeWarnings = (plan: TypesPlan) =>
  plan.inScope === true
    ? []
    : [
        {
          code: "types-stub-out-of-scope",
          message:
            plan.inScope === false
              ? `tsconfig.json does not include ${typesStubName}. Add "${typesStubName}" to its "include" list, or the editor will not know the "@tackup/cli" import.`
              : `Tack could not read tsconfig.json. Check that it includes ${typesStubName}, or the editor will not know the "@tackup/cli" import.`,
          details: { path: plan.files[1]?.path ?? null },
        },
      ];

/** `tack script types`: editor types for a source's scripts, with its text view over the core's kit. */
export const typesCommand = (kit: ViewKit) => {
  const { typesView } = typesViews(kit);
  return implement(scriptTypes, {
    // A target spelled as a path reads no state; a label or an ID reads it, read-only.
    stateless: ({ target }) => target === undefined || isPathSpelling(target),
    view: typesView,
    run: ({ target, apply }, { stateOptions, outcome }) =>
      Effect.gen(function* () {
        const host = yield* ScriptsHost;
        const folder = target === undefined ? "." : yield* host.sourceFolder(stateOptions, target);
        const plan = yield* writeTypes(folder, host.scriptApi, apply);
        return outcome.report(apply ? { plan, applied: plan } : { plan }, {
          warnings: scopeWarnings(plan),
        });
      }).pipe(
        Effect.catchIf(
          (error): error is TypesTargetError => error instanceof TypesTargetError,
          (error) =>
            Effect.fail(
              new ExtensionFailure({
                classification: "invalid-configuration",
                code: "types-not-a-source",
                message: `${error.directory} has no tack.yaml. Run tack script types in a source folder, or name the source.`,
                details: { directory: error.directory },
              }),
            ),
        ),
      ),
  });
};
