import type { ReaderEngineStartError } from "@tackup/definitions";
import type { ReaderOptions as ReaderRequest, ReaderSession } from "@tackup/docs/server";
import { Context, type Effect, type Scope } from "effect";

/**
 * One project's reader request, as a command makes it: a command always says whether to open the
 * browser, and the live layer adds the release stamp and where the engine's logs go.
 */
type ReaderOptions = Omit<ReaderRequest, "version" | "diagnostic"> &
  Required<Pick<ReaderRequest, "open">>;

/** Replaces the reader server lifecycle in host tests. */
export type ReaderService = {
  readonly start: (
    options: ReaderOptions,
  ) => Effect.Effect<ReaderSession, ReaderEngineStartError, Scope.Scope>;
};

/** Local document reader capability. */
export class Reader extends Context.Service<Reader, ReaderService>()(
  "tack/extension-docs/services/reader/Reader",
) {}
