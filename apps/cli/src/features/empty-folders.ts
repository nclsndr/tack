import { Effect, FileSystem } from "effect";

/**
 * Removes each folder under `root`, deepest first, only while it is empty, as `rmdir` does;
 * failures are ignored. `folders` are relative to `root`, outermost first.
 */
export const removeEmptyFolders = Effect.fnUntraced(function* (
  root: string,
  folders: ReadonlyArray<string>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* Effect.forEach(
    [...folders].reverse(),
    (folder) =>
      fileSystem.readDirectory(`${root}/${folder}`).pipe(
        Effect.flatMap((entries) =>
          entries.length === 0
            ? fileSystem.remove(`${root}/${folder}`, { recursive: true })
            : Effect.void,
        ),
        Effect.ignore,
      ),
    { discard: true },
  );
});
