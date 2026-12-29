import { Effect, FileSystem } from "effect";
import type { ResourceRule } from "@tackup/definitions";
import { ReaderCorpus } from "../services/reader-corpus.ts";

/** Refuses the reader settings of a docs entry the reader refuses, with the reader's reason. */
export const settingsRule: ResourceRule<ReaderCorpus | FileSystem.FileSystem> = {
  name: "reader-settings",
  kind: "docs",
  inspect: Effect.fnUntraced(function* ({ file: declaration, field, ...entry }) {
    const refusal = yield* (yield* ReaderCorpus).checkSettings(entry);
    if (refusal === undefined) return [];
    const { file, keys } = refusal.invalidSettings ?? { file: declaration, keys: [] };
    const [key = "reader"] = keys;
    // The reader names the declaration by its real path. Any other file holds linked settings.
    const fileSystem = yield* FileSystem.FileSystem;
    const real = yield* fileSystem.realPath(declaration).pipe(Effect.option);
    const inline = file === declaration || (real._tag === "Some" && file === real.value);
    return [
      {
        code: "reader-settings-invalid",
        severity: "error",
        file: inline ? declaration : file,
        field: inline ? `${field}.${key}` : key,
        message: refusal.message,
      },
    ];
  }),
};
