import { Effect, Path } from "effect";

/** POSIX path operations, which hold wherever the state directory lives. */
export const posixPath: Path.Path = Effect.runSync(
  Effect.gen(function* () {
    return yield* Path.Path;
  }).pipe(Effect.provide(Path.layer)),
);
