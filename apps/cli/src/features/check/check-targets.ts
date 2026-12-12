import { everyTargetIsPath, parseSourceTarget } from "@tackup/definitions";
import { Effect, Path } from "effect";
import type { CheckFinding } from "../../domain/check/check-schema.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import type { SourceRegistration } from "../../domain/sources/source-schema.ts";
import { emptyState } from "../../domain/state/state-schema.ts";
import type { StateNotInitializedError, StateOptions } from "../../services/state-store.ts";
import { makeCommandSnapshot, readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { declarationFileName } from "../sources/declaration-file.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import {
  resolveSourceFolder,
  resolveSourceReference,
  type SourceReferenceError,
} from "../sources/source-reference.ts";
import { type CheckInput, profileCheckInput, sourceCheckInput } from "./path-discovery.ts";

/** A one-word target that named no registration, checked as the folder of that name instead. */
export type CheckFallback = { readonly target: string; readonly folder: string };

/** What a check's targets name: its inputs, the registrations read for them, and the fallbacks. */
export type CheckTargets = {
  readonly inputs: ReadonlyArray<CheckInput>;
  /** The registered sources, read only when a target is a registration ID or a label. */
  readonly registrations: ReadonlyArray<SourceRegistration>;
  /**
   * The sources of the state, built-in ones included, which a source check reads even for a path:
   * a checked skill must not take the name of a skill Tack generates for one of them.
   */
  readonly stateSources: ReadonlyArray<DeclaredSourceInspection>;
  readonly fallbacks: ReadonlyArray<CheckFallback>;
  /** Why a source check of paths could not read the state, and so read no registered source. */
  readonly stateUnreadable?: StateReadError;
};

/** Why the state that exists cannot be read. */
type StateReadError = Exclude<
  Effect.Error<ReturnType<typeof readInvocationSnapshot>>,
  StateNotInitializedError
>;

/** A target that names nothing the check reads, with the one finding that says why. */
const refused = Effect.fnUntraced(function* (
  spelling: string,
  code: string,
  message: string,
): Effect.fn.Return<CheckInput, never, Path.Path> {
  const file = (yield* Path.Path).resolve(spelling);
  const finding: CheckFinding = { code, severity: "error", file, line: 1, message };
  return { kind: "path", path: file, findings: [finding] };
});

const fromReferenceError = (spelling: string) => (error: SourceReferenceError) =>
  refused(spelling, error.code, error.message);

/** The profile `label:name` names, among those its registered source declares. */
const namedProfile = Effect.fnUntraced(function* (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  label: string,
  name: string,
) {
  const path = yield* Path.Path;
  const owner = yield* resolveSourceReference(inspections, label);
  const folder = owner.registration.canonicalPath;
  if (owner.status !== "healthy")
    return yield* refused(
      path.join(folder, declarationFileName),
      "check-profile-source",
      `Source ${label} is not healthy, so profile ${name} cannot be read: ${owner.issue.message}`,
    );
  const declared = profileDeclarations(folder, owner.declaration).declarations.find(
    (candidate) => candidate.name === name,
  );
  if (declared === undefined)
    return yield* refused(
      path.join(folder, declarationFileName),
      "profile-not-found",
      `Source ${label} declares no profile ${name}. tack profile lists the declared profiles.`,
    );
  return {
    kind: "profile",
    path: path.join(folder, declared.path),
    owner: folder,
    findings: [],
  } satisfies CheckInput;
});

/**
 * Resolves the targets of `source check` or `profile check` by the target grammar. A registration
 * ID or a label reads the registrations, read-only; a state that does not exist yet registers
 * nothing. A `profile check` of paths reads no state; a `source check` of paths reads the state's
 * sources alone, for the names of the skills Tack generates for them and the labels they hold,
 * and reads none when the state cannot be read. A one-word target that names no registration
 * falls back to the folder `./word`, and the result says so.
 */
export const resolveCheckTargets = Effect.fnUntraced(function* (
  verb: "source" | "profile",
  spellings: ReadonlyArray<string>,
  stateOptions: StateOptions,
) {
  const pathsOnly = everyTargetIsPath(spellings);
  const stateSnapshot = readInvocationSnapshot(stateOptions).pipe(
    Effect.catchTag("StateNotInitializedError", () => makeCommandSnapshot(emptyState())),
  );
  // A source check of paths reads the state only for the labels and generated names of its
  // sources: a state it cannot read leaves the built-in sources alone, and the result says why.
  const { snapshot, stateUnreadable } =
    pathsOnly === true && verb === "profile"
      ? { snapshot: undefined, stateUnreadable: undefined }
      : pathsOnly === true
        ? yield* stateSnapshot.pipe(
            Effect.map((found) => ({ snapshot: found, stateUnreadable: undefined })),
            Effect.catch((error) =>
              makeCommandSnapshot(emptyState()).pipe(
                Effect.map((empty) => ({ snapshot: empty, stateUnreadable: error })),
              ),
            ),
          )
        : { snapshot: yield* stateSnapshot, stateUnreadable: undefined };
  const inspections = snapshot === undefined ? [] : yield* snapshot.sourceInspections;
  const fallbacks: CheckFallback[] = [];
  const read = verb === "source" ? sourceCheckInput : profileCheckInput;
  const inputs = yield* Effect.forEach(spellings, (spelling) =>
    Effect.gen(function* () {
      const target = parseSourceTarget(spelling);
      if (target._tag === "reference" && target.name !== undefined)
        return verb === "profile"
          ? yield* namedProfile(inspections, target.label, target.name).pipe(
              Effect.catchTag("SourceReferenceError", fromReferenceError(spelling)),
            )
          : yield* refused(
              spelling,
              "check-target-not-a-source",
              `${spelling} names what a source holds. source check takes a source: its label, its registration ID or its folder; tack profile check ${spelling} checks a profile.`,
            );
      const resolved = yield* resolveSourceFolder(Effect.succeed(inspections), spelling).pipe(
        Effect.map((found) => ({ found })),
        Effect.catchTag("SourceReferenceError", (error) =>
          fromReferenceError(spelling)(error).pipe(Effect.map((input) => ({ input }))),
        ),
      );
      if ("input" in resolved) return resolved.input;
      if (resolved.found.fellBackTo !== undefined)
        fallbacks.push({ target: spelling, folder: resolved.found.fellBackTo });
      return yield* read(resolved.found.folder);
    }),
  );
  return {
    inputs,
    registrations: snapshot === undefined || pathsOnly === true ? [] : snapshot.state.data.sources,
    stateSources: inspections,
    fallbacks,
    ...(stateUnreadable === undefined ? {} : { stateUnreadable }),
  } satisfies CheckTargets;
});
