import { Effect, FileSystem, Path } from "effect";
import { rootSourceWarning } from "../../domain/hints/setup-warnings.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { declarationFileName } from "../sources/declaration-file.ts";
import { Source } from "../sources/source.ts";

/**
 * One `root-source-unregistered` warning per project whose root holds a `tack.yaml` that no
 * registered source reads: no registration is at any of its roots, and no registered source
 * declares the same name, as another clone of the same source would. A `tack.yaml` that cannot be
 * read as a source still warns, since registering it names what to fix.
 *
 * @param projects - Each project with its roots, the first one the root to register.
 */
export const rootSourceWarnings = Effect.fnUntraced(function* (
  projects: ReadonlyArray<{ readonly name: string; readonly roots: ReadonlyArray<string> }>,
  sources: ReadonlyArray<DeclaredSourceInspection>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = yield* Source;
  const registered = new Set(sources.map(({ registration }) => registration.canonicalPath));
  const names = new Set(
    sources.flatMap((inspection) =>
      inspection.status === "healthy" ? [inspection.declaration.name] : [],
    ),
  );
  const warnings = yield* Effect.forEach(projects, ({ name, roots }) =>
    Effect.gen(function* () {
      const [root] = roots;
      if (root === undefined || roots.some((candidate) => registered.has(candidate))) return [];
      const declares = yield* fileSystem
        .exists(path.join(root, declarationFileName))
        .pipe(Effect.orElseSucceed(() => false));
      if (declares === false) return [];
      const declared = yield* source.validate(root).pipe(
        Effect.map(({ declaration }) => declaration.name),
        Effect.orElseSucceed(() => undefined),
      );
      return declared !== undefined && names.has(declared) ? [] : [rootSourceWarning(root, name)];
    }),
  );
  return warnings.flat();
});
