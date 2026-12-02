import type { ReaderEngineStartError } from "@tackup/definitions";
import { Context, type Effect, type Scope } from "effect";
import type { ReaderProjectInput } from "@tackup/reader/search-core";

/** One resolved worktree reader startup request. */
type ReaderOptions = {
  readonly input: ReaderProjectInput;
  /** The project's reader cache, which this session holds; without it the reader builds cold. */
  readonly cacheDirectory?: string;
  readonly port?: number;
  readonly open: boolean;
};

/**
 * A started reader: its URL, and an effect that fails once the engine stops on its own. Closing the
 * scope it was started in ends the engine.
 */
type ReaderSession = {
  readonly url: string;
  readonly closed: Effect.Effect<never, ReaderEngineStartError>;
};

/** Replaces the reader server lifecycle in host tests. */
export type ReaderService = {
  readonly start: (
    options: ReaderOptions,
  ) => Effect.Effect<ReaderSession, ReaderEngineStartError, Scope.Scope>;
};

/** Local document reader capability. */
export class Reader extends Context.Service<Reader, ReaderService>()(
  "tack/cli/services/reader/Reader",
) {}
