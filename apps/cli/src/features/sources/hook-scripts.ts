import { Effect, FileSystem, Path } from "effect";
import {
  hookFolderPaths,
  hookFolderPlaceholder,
  namesHookFolder,
  unfilledPlaceholders,
  type HookFolderPath,
} from "../../domain/settings-entries/hook-folder.ts";
import type { HookCatalogEntry } from "../../domain/sources/catalog-schema.ts";
import type { SourceFinding } from "../../domain/sources/source-check.ts";

/** The absolute path of a path a hook names in its hook folder. */
const hookFolderFile = (hook: HookCatalogEntry, { rest }: HookFolderPath, path: Path.Path) =>
  path.normalize(`${hook.directoryPath}${rest}`);

/**
 * What a hook needs beside its file: whether it names its hook folder, so its own file does not show
 * everything it runs, and each path it names there, relative to its source.
 */
export const hookBundleNeeds = (hook: HookCatalogEntry, path: Path.Path) => ({
  namesFolder: namesHookFolder(hook.hooks),
  files: hookFolderPaths(hook.hooks).map((named) =>
    path.relative(hook.sourcePath, hookFolderFile(hook, named, path)),
  ),
});

/**
 * What `tack source check` finds about the scripts a hook runs from its hook folder: one that does
 * not exist, an error when a command starts it and a warning when a command only reads it, as the
 * hook may make it; one a command starts that nobody may execute; and a `TACK_` placeholder that
 * Tack does not fill in, a warning as the harness may run the hook with such a variable.
 *
 * @param field - The field of the `tack.yaml` that declares the hook.
 */
export const hookScriptFindings = Effect.fnUntraced(function* (
  hook: HookCatalogEntry,
  field: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { name } = hook.address;
  const at = { field, file: hook.filePath };
  const scripts = yield* Effect.forEach(
    hookFolderPaths(hook.hooks),
    Effect.fnUntraced(function* (named): Effect.fn.Return<ReadonlyArray<SourceFinding>> {
      const candidatePath = hookFolderFile(hook, named, path);
      const info = yield* fs.stat(candidatePath).pipe(Effect.option);
      if (info._tag === "None")
        return [
          {
            ...at,
            code: "hook-script-missing",
            message: `The hook ${name} ${named.starts ? "starts" : "names"} ${hookFolderPlaceholder}${named.rest}, which does not exist. Add the file, or correct the path.`,
            severity: named.starts ? "error" : "warning",
            candidatePath,
          },
        ];
      // PowerShell runs a `.ps1` file itself, so the file needs no executable bit.
      const executable =
        info.value.type === "File" &&
        ((info.value.mode & 0o111) !== 0 || path.extname(candidatePath) === ".ps1");
      return named.starts && executable === false
        ? [
            {
              ...at,
              code: "hook-script-not-executable",
              message: `The hook ${name} starts ${hookFolderPlaceholder}${named.rest}, which is not an executable file. Run chmod +x on it, or start it with its interpreter, such as bash.`,
              severity: "error",
              candidatePath,
            },
          ]
        : [];
    }),
  );
  return [
    ...scripts.flat(),
    ...unfilledPlaceholders(hook.hooks).map((placeholder): SourceFinding => ({
      ...at,
      code: "hook-placeholder-unknown",
      message: `The hook ${name} holds ${placeholder}, which Tack does not fill in. It fills in only ${hookFolderPlaceholder}, in the command and args of a command handler, outside a comment or a heredoc.`,
      severity: "warning",
    })),
  ];
});
