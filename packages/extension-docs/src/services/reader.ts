import type { ReaderEngineStartError, ReviewSaved } from "@tackup/definitions";
import { Context, type Effect, type Scope, type Stream } from "effect";
import type { ReaderProjectInput } from "@tackup/docs/search-core";

/** One resolved worktree reader startup request. */
type ReaderOptions = {
  readonly input: ReaderProjectInput;
  /** The project's reader cache, which this session holds; without it the reader builds cold. */
  readonly cacheDirectory?: string;
  /** The project's review folder, where the reader saves the reviews it is sent. */
  readonly reviewDirectory?: string;
  readonly port?: number;
  readonly open: boolean;
  /** The path of the page to open instead of the index, such as `/docs/SOURCE-ID/NAME/PAGE`. */
  readonly openPath?: string;
};

/**
 * A started reader: its URL, and an effect that fails once the engine stops on its own. Closing the
 * scope it was started in ends the engine.
 */
type ReaderSession = {
  readonly url: string;
  readonly closed: Effect.Effect<never, ReaderEngineStartError>;
  /** Each review the reader saved, from the session's start on. */
  readonly reviews: Stream.Stream<ReviewSaved>;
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
