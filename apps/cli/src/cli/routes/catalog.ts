import { Effect } from "effect";
import { extensionNeeds } from "../../domain/extensions/extension-need.ts";
import { catalogReport } from "../../domain/sources/catalog-report.ts";
import { enabledExtensionsOrNone } from "../../features/extensions/extensions.ts";
import { resolveCatalogWithImports } from "../../features/imports/import-display.ts";
import { catalog } from "../commands/catalog.ts";
import { catalogOutcome, withExtensionNeeds } from "../envelope/outcomes.ts";
import { renderCatalog } from "../human/catalog.ts";
import { withSourceErrors } from "../envelope/source-errors.ts";
import { implement } from "./route.ts";

/** `tack catalog`: the resolved catalog, with an info line for each extension it needs. */
export const catalogCommand = implement(catalog, {
  view: renderCatalog,
  run: (input, { stateOptions }) =>
    Effect.gen(function* () {
      const { catalog: resolved, display } = yield* resolveCatalogWithImports(stateOptions);
      return withSourceErrors(
        withExtensionNeeds(
          catalogOutcome(
            catalogReport(resolved, {
              details: input.details,
              imported: display.byDirectory,
              ...(input.kind === undefined ? {} : { scope: input.kind }),
            }),
          ),
          extensionNeeds(resolved, yield* enabledExtensionsOrNone(stateOptions)),
          "info",
        ),
        resolved,
      );
    }),
});
