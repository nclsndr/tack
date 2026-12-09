import { Effect, Option, Path } from "effect";
import { rootSourceWarning } from "../../domain/hints/setup-warnings.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { readDeclarationText } from "../sources/declaration-file.ts";
import { Source } from "../sources/source.ts";

/**
 * One `root-source-unregistered` warning per project whose root holds a `tack.yaml` that no
 * registered source reads: no registration is at any of its roots, and no registered source
 * declares the same name, as another clone of the same source would. A `tack.yaml` that cannot be
 * read as a source still warns, since registering it names what to fix.
 *
 * The warning names the main clone, the root beside the shared Git folder: every worktree holds
 * the same `tack.yaml`, and a source registered at a worktree breaks when that worktree goes. A
 * project whose Git folder sits apart from its roots names its first root.
 *
 * @param projects - Each project with its Git folder and roots.
 */
export const rootSourceWarnings = Effect.fnUntraced(function* (
  projects: ReadonlyArray<{
    readonly gitCommonDirectory: string;
    readonly name: string;
    readonly roots: ReadonlyArray<string>;
  }>,
  sources: ReadonlyArray<DeclaredSourceInspection>,
) {
  const path = yield* Path.Path;
  const source = yield* Source;
  const registered = new Set(sources.map(({ registration }) => registration.canonicalPath));
  const names = new Set(
    sources.flatMap((inspection) =>
      inspection.status === "healthy" ? [inspection.declaration.name] : [],
    ),
  );
  // A project with a registered root is read; otherwise its main clone is the one to register.
  const unread = projects.flatMap(({ gitCommonDirectory, name, roots }) => {
    if (roots.some((candidate) => registered.has(candidate))) return [];
    const mainClone = path.dirname(gitCommonDirectory);
    const root = roots.includes(mainClone) ? [mainClone] : roots.slice(0, 1);
    return root.map((first) => ({ name, root: first }));
  });
  const warnings = yield* Effect.forEach(unread, ({ name, root }) =>
    Effect.gen(function* () {
      // A root whose tack.yaml cannot be read holds none.
      if (Option.isNone(yield* Effect.option(readDeclarationText(root)))) return [];
      const validated = yield* Effect.option(source.validate(root));
      return Option.isSome(validated) && names.has(validated.value.declaration.name)
        ? []
        : [rootSourceWarning(root, name)];
    }),
  );
  return warnings.flat();
});
