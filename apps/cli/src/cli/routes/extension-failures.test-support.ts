import type { ReaderEngineStartError } from "@tackup/definitions";
import { Effect } from "effect";
import type { DocsError } from "../../features/docs/docs-error.ts";
import type { HistoryNotFoundError } from "../../features/execution/execution.ts";
import type { ExecutionError } from "../../services/execution-platform.ts";
import type { ReaderSearchError } from "../../services/reader-corpus.ts";
import { asHostFailure, type HostFailure } from "../envelope/errors.ts";
import { withDocsFailures } from "./docs-failure.ts";
import { withScriptFailures } from "./script-failure.ts";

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
      withScriptFailures(withDocsFailures(Effect.fail(error)).pipe(Effect.mapError(asHostFailure))),
    ),
  );
