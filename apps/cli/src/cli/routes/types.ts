import { Effect, type FileSystem, type Path } from "effect";
import {
  ExtensionFailure,
  type ExtensionHost,
  implementFor,
  ScriptsHost,
  types,
  type TypesPlan,
  type ViewKit,
} from "@tackup/definitions";
import {
  TypesTargetError,
  typesStubName,
  writeTypes,
} from "../../features/execution/script-types.ts";
import { typesViews } from "../human/types-view.ts";

/** Pairs the `types` spec with its implementation, for the core as the scripts extension's host. */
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

/** `tack types`: editor types for a source's scripts, with its text view over the core's kit. */
export const typesCommand = (kit: ViewKit) => {
  const { typesView } = typesViews(kit);
  return implement(types, {
    stateless: true,
    view: typesView,
    run: ({ path, apply }, { outcome }) =>
      Effect.gen(function* () {
        const plan = yield* writeTypes(path ?? ".", (yield* ScriptsHost).scriptApi, apply);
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
                message: `${error.directory} has no tack.yaml. Run tack types in a source folder, or pass its path.`,
                details: { directory: error.directory },
              }),
            ),
        ),
      ),
  });
};
