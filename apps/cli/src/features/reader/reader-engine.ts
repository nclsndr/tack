import { Effect } from "effect";
import { readerEngineRefusal } from "../../domain/self/reader-engine.ts";
import { Installation } from "../../services/installation.ts";
import { ReaderStartupError } from "../../services/reader.ts";
import { currentVersionReport } from "../../version.ts";

/**
 * Fails before `docs serve` holds a cache or starts anything when the docs reader engine is missing
 * or at another version than Tack, naming the command that installs the matching one.
 */
export const requireReaderEngine = Installation.use((installation) =>
  installation.readerEngine.pipe(
    Effect.flatMap((engine) => {
      const refusal = readerEngineRefusal(
        engine,
        installation.kind,
        currentVersionReport().version,
      );
      return refusal === undefined
        ? Effect.void
        : Effect.fail(
            new ReaderStartupError({
              kind: refusal.kind,
              message: refusal.message,
              command: refusal.command,
            }),
          );
    }),
  ),
);
