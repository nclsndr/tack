import { parseSourceTarget, type SourceTarget } from "@tackup/definitions";
import { Effect, FileSystem, Option, Path, Schema } from "effect";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";

/** Reports an operand that names no single registered source. */
export class SourceReferenceError extends Schema.TaggedError<SourceReferenceError>()(
  "SourceReferenceError",
  {
    code: Schema.Literal("source-not-found"),
    message: Schema.String,
  },
) {}

/** The registered source an operand names, and the folder `./word` a one-word label fell back to. */
export type SourceFolder = {
  /** The folder the operand names; for a path, the path as written. */
  readonly folder: string;
  /** The registration that holds the folder, when the operand names a registered source. */
  readonly inspection?: DeclaredSourceInspection;
  /** Set when no label matched the word, and the folder of that name in the current folder did. */
  readonly fellBackTo?: string;
};

const notFound = (spelling: string) =>
  new SourceReferenceError({
    code: "source-not-found",
    message: `No registered source is named ${spelling}: give its label, its registration ID or the path of its folder, as \`tack source\` lists them. A source that is gone has no label: use its registration ID.`,
  });

/**
 * The registration a registration ID or a label names, or none. A label names one source alone: of
 * the sources that declare it, only the first in the state carries it.
 */
const registeredBy = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  target: Exclude<SourceTarget, { readonly _tag: "path" }>,
) =>
  inspections.find((inspection) =>
    target._tag === "registration"
      ? inspection.registration.id === target.id
      : inspection.label === target.label,
  );

/** The registrations that hold a folder: by its real path, or as written when it is gone. */
const registeredAt = Effect.fnUntraced(function* (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  folder: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolute = path.resolve(folder);
  const canonical = yield* fs.realPath(absolute).pipe(Effect.orElseSucceed(() => absolute));
  return inspections.find(
    ({ registration }) =>
      registration.canonicalPath === canonical || registration.canonicalPath === absolute,
  );
});

/** The folder `./word` when it exists: where a one-word label that names no source falls back. */
const folderNamed = Effect.fnUntraced(function* (word: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.resolve(word);
  const info = yield* fs.stat(folder).pipe(Effect.option);
  return Option.isSome(info) && info.value.type === "Directory" ? folder : undefined;
});

/**
 * The folder of a source an operand names, by the target grammar, for a command that also works on
 * a folder nobody registered, such as a check: a path is that folder, and reads no registration; a
 * registration ID or a label is the registered folder. A one-word label that no registration
 * carries falls back to the folder `./word` when it exists. Only an ID or a label runs
 * `inspections`, so a path needs no state.
 */
export const resolveSourceFolder = Effect.fnUntraced(function* <E, R>(
  inspections: Effect.Effect<ReadonlyArray<DeclaredSourceInspection>, E, R>,
  spelling: string,
): Effect.fn.Return<SourceFolder, SourceReferenceError | E, FileSystem.FileSystem | Path.Path | R> {
  const target = parseSourceTarget(spelling);
  if (target._tag === "path") return { folder: target.path };
  if (target._tag === "reference" && target.name !== undefined) return yield* notFound(spelling);
  const only = registeredBy(yield* inspections, target);
  if (only !== undefined) return { folder: only.registration.canonicalPath, inspection: only };
  const folder = target._tag === "reference" ? yield* folderNamed(target.label) : undefined;
  if (folder === undefined || target._tag !== "reference") return yield* notFound(spelling);
  return { folder, fellBackTo: `./${target.label}` };
});

/**
 * Resolves an operand to exactly one registered source by the target grammar: a path names the
 * registration of that folder, a registration ID that registration, and any other word a label. A
 * one-word label that no registration carries falls back to the registration of the folder
 * `./word`. A source that is gone has no label, so its ID or its old path names it.
 */
export const resolveSourceReference = Effect.fnUntraced(function* (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  spelling: string,
) {
  const target = parseSourceTarget(spelling);
  if (target._tag === "reference" && target.name !== undefined) return yield* notFound(spelling);
  const only =
    target._tag === "path"
      ? yield* registeredAt(inspections, target.path)
      : (registeredBy(inspections, target) ??
        (target._tag === "reference" ? yield* registeredAt(inspections, target.label) : undefined));
  return only ?? (yield* notFound(spelling));
});
