import { Effect, FileSystem } from "effect";
import type { ResourceRule } from "@tackup/definitions";
import { ReaderCorpus } from "../services/reader-corpus.ts";

/**
 * Reports what the reader would leave out of a docs entry, with the reader's reason: the whole entry
 * for its settings, or a document for an import, at the line of that import.
 */
export const resourceRule: ResourceRule<ReaderCorpus | FileSystem.FileSystem> = {
  name: "reader-resource",
  kind: "docs",
  inspect: Effect.fnUntraced(function* ({ file: declaration, field, ...entry }) {
    const { refusal, failedImports, importsChecked } = yield* (yield* ReaderCorpus).checkResource(
      entry,
    );
    if (refusal === undefined)
      return [
        ...failedImports.map(({ file, line, reason }) => ({
          code: "document-load",
          severity: "error" as const,
          file,
          line,
          message: reason,
        })),
        // Without the package, only a file the source does not hold is found.
        ...(importsChecked === true
          ? []
          : [
              {
                code: "document-imports-unchecked",
                severity: "warning" as const,
                file: declaration,
                field,
                message:
                  "The packages and modules these docs import were not checked: @tackup/docs is not installed.",
                remedy: "Run tack doctor for the command that installs it.",
                next: [["tack", "doctor"]],
              },
            ]),
      ];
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
