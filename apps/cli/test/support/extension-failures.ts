import type { ReaderEngineStartError } from "@tackup/definitions";
import { Effect } from "effect";
import type { DocsError } from "@tackup/extension-docs/docs-error";
import type { HistoryNotFoundError } from "@tackup/extension-scripts/execution";
import type { ExecutionError } from "@tackup/extension-scripts/services/execution-platform";
import type { ReaderSearchError } from "@tackup/extension-docs/services/reader-corpus";
import { asHostFailure, type HostFailure } from "../../src/cli/envelope/errors.ts";
import { withDocsFailures } from "@tackup/extension-docs/failure";
import { withScriptFailures } from "@tackup/extension-scripts/failure";

/** A failure a route can raise before the docs and scripts extensions word their own. */
type RouteFailure =
  | HostFailure
  | DocsError
  | ExecutionError
  | HistoryNotFoundError
  | ReaderEngineStartError
  | ReaderSearchError;

/** The failure the host maps: an extension's own failure worded by its extension, any other kept. */
export const hostFailureOf = (error: RouteFailure): HostFailure =>
  Effect.runSync(
    Effect.flip(
      withScriptFailures(withDocsFailures(Effect.fail(error))).pipe(Effect.mapError(asHostFailure)),
    ),
  );
