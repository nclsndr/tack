import { Effect, FileSystem, Path } from "effect";
import type { CheckFinding } from "../../domain/check/check-schema.ts";
import { docsWalkSkips, marksSourceEdge } from "@tackup/definitions/source-edges";
import { declarationFileName } from "../sources/declaration-file.ts";
import { topLevelSkillFolders } from "./top-level-skills.ts";
import { oneSkillMessage } from "../sources/source.ts";
import { declarationAdvice } from "../sources/source-scaffold.ts";

/**
 * One thing a check reads: a `source` and all it holds, the `profiles` a source declares, one
 * `profile` file with the folder of its `owner` source, or a `bundle` file. Two kinds only carry
 * their findings, as they hold nothing a check reads: an `undeclared` folder of skills, a source
 * that lacks its tack.yaml, and a `path` that names no such thing. The findings of any other kind
 * stand beside what the check reads in it.
 */
export type CheckInput = {
  readonly kind: "source" | "profiles" | "profile" | "bundle" | "undeclared" | "path";
  readonly path: string;
  readonly owner?: string;
  readonly findings: ReadonlyArray<CheckFinding>;
};

/** Finds the nearest explicit source declaration for a profile file, without registration. */
const sourceAbove = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  let directory = path.dirname(file);
  while (true) {
    if ((yield* fs.exists(path.join(directory, declarationFileName))) === true) return directory;
    const parent = path.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
});

/**
 * How a folder holds skills the way a source does: `one` with a `SKILL.md` at its root, `top`
 * with skill folders at its top, `skills` with them in its `skills` folder, or undefined. A folder
 * it cannot read holds none, so the docs check that follows reports why it cannot be read.
 */
const skillsLayout = (folder: string) =>
  skillsLayoutOrFails(folder).pipe(Effect.orElseSucceed(() => undefined));

const skillsLayoutOrFails = Effect.fnUntraced(function* (folder: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if ((yield* fs.exists(path.join(folder, "SKILL.md"))) === true) return "one" as const;
  if ((yield* topLevelSkillFolders(folder)).length > 0) return "top" as const;
  const skills = path.join(folder, "skills");
  return (yield* fs.exists(skills)) === true && (yield* topLevelSkillFolders(skills)).length > 0
    ? ("skills" as const)
    : undefined;
});

/**
 * What a folder of skills without `tack.yaml` needs, as a remedy and the commands it names: the
 * advice a bare `source add` on the same folder gives.
 */
const sourceAddRemedy = Effect.fnUntraced(function* (
  folder: string,
  layout: "one" | "top" | "skills",
) {
  if (layout === "one") return { remedy: oneSkillMessage(folder) } satisfies Partial<CheckFinding>;
  const { advice, next } = yield* declarationAdvice(folder);
  return { remedy: advice, next } satisfies Partial<CheckFinding>;
});

/** An input that names nothing a check reads, with the one finding that says why. */
const unreadable = (
  file: string,
  code: string,
  message: string,
  extra: Partial<CheckFinding> = {},
): CheckInput => ({
  kind: "path",
  path: file,
  findings: [{ code, severity: "error", file, line: 1, message, ...extra }],
});

/** A folder or file in no source: neither it nor a folder above it holds a tack.yaml. */
const inNoSource = (file: string) =>
  unreadable(
    file,
    "check-not-a-source",
    "No tack.yaml here or in a folder above: this is not in a Tack source.",
    {
      remedy:
        "Declare the source in a tack.yaml at its root; tack guide tack-yaml lists every key.",
    },
  );

/**
 * Reads one path the way `read` decides: by its real path and what it is, or as a `path` input
 * with the reason it cannot be read, so one unreadable target cannot stop the other checks.
 */
const readPath = Effect.fnUntraced(function* (
  input: string,
  read: (
    canonical: string,
    type: FileSystem.File.Type,
  ) => Effect.Effect<
    CheckInput,
    import("effect").PlatformError.PlatformError,
    FileSystem.FileSystem | Path.Path
  >,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolute = path.resolve(input);
  return yield* Effect.gen(function* () {
    const canonical = yield* fs.realPath(absolute);
    const info = yield* fs.stat(canonical);
    return yield* read(canonical, info.type);
  }).pipe(
    Effect.catch((error) =>
      Effect.succeed(unreadable(absolute, "check-path-unavailable", error.message)),
    ),
  );
});

/**
 * What `source check` reads for a path: the source of a folder that holds a `tack.yaml`, of that
 * `tack.yaml`, or of the nearest folder above that holds one, so a document or a profile checks its
 * whole source. A folder of skills without a declaration is a source that lacks one.
 */
export const sourceCheckInput = (input: string) =>
  readPath(input, (canonical, type) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      if (type === "Directory" && (yield* fs.exists(path.join(canonical, declarationFileName))))
        return { kind: "source", path: canonical, findings: [] } satisfies CheckInput;
      if (type === "File" && path.basename(canonical) === declarationFileName)
        return { kind: "source", path: path.dirname(canonical), findings: [] } satisfies CheckInput;
      if (type !== "Directory" && type !== "File")
        return unreadable(
          canonical,
          "check-path-unsupported",
          "source check reads a source folder or a file in one.",
        );
      const owner = yield* sourceAbove(canonical);
      if (owner !== undefined)
        return { kind: "source", path: owner, findings: [] } satisfies CheckInput;
      const layout = type === "Directory" ? yield* skillsLayout(canonical) : undefined;
      if (layout === undefined) return inNoSource(canonical);
      return {
        kind: "undeclared",
        path: canonical,
        findings: [
          {
            code: "check-not-a-source",
            severity: "warning",
            file: canonical,
            line: 1,
            message: "No tack.yaml: this folder is not a Tack source yet.",
            ...(yield* sourceAddRemedy(canonical, layout)),
          },
        ],
      } satisfies CheckInput;
    }),
  );

/**
 * What `profile check` reads for a path: one profile YAML file with the source above it, or every
 * profile of a source folder, its `tack.yaml`, or the source above a folder.
 */
export const profileCheckInput = (input: string) =>
  readPath(input, (canonical, type) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      if (type === "Directory" && (yield* fs.exists(path.join(canonical, declarationFileName))))
        return { kind: "profiles", path: canonical, findings: [] } satisfies CheckInput;
      if (type === "File" && path.basename(canonical) === declarationFileName)
        return {
          kind: "profiles",
          path: path.dirname(canonical),
          findings: [],
        } satisfies CheckInput;
      const yamlFile = type === "File" && /\.ya?ml$/.test(canonical) === true;
      if (type !== "Directory" && yamlFile === false)
        return unreadable(
          canonical,
          "check-path-unsupported",
          "profile check reads a profile YAML file, or a source folder for each of its profiles.",
        );
      const owner = yield* sourceAbove(canonical);
      if (type === "File")
        return {
          kind: "profile",
          path: canonical,
          ...(owner === undefined ? {} : { owner }),
          findings: [],
        } satisfies CheckInput;
      return owner === undefined
        ? inNoSource(canonical)
        : ({ kind: "profiles", path: owner, findings: [] } satisfies CheckInput);
    }),
  );

/** What `bundle check` reads: one content bundle file. */
export const bundleCheckInput = (input: string) =>
  readPath(input, (canonical, type) =>
    Effect.succeed(
      type === "File"
        ? ({ kind: "bundle", path: canonical, findings: [] } satisfies CheckInput)
        : unreadable(
            canonical,
            "check-path-unsupported",
            "bundle check reads a content bundle file.",
          ),
    ),
  );

/**
 * Enumerates docs once, avoiding the entries the reader's docs walk skips, the folders of another
 * source below the input, and symbolic directory cycles.
 */
export const documentationFiles = Effect.fnUntraced(function* (input: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const visited = new Set<string>();
  const walk = Effect.fnUntraced(function* (
    file: string,
  ): Effect.fn.Return<
    ReadonlyArray<string>,
    import("effect").PlatformError.PlatformError,
    FileSystem.FileSystem
  > {
    const canonical = yield* fs.realPath(file);
    if (visited.has(canonical) === true) return [];
    const top = visited.size === 0;
    visited.add(canonical);
    const info = yield* fs.stat(canonical);
    if (info.type === "File") return /\.mdx?$/.test(canonical) === true ? [canonical] : [];
    if (info.type !== "Directory") return [];
    const entries = yield* fs.readDirectory(canonical);
    if (top === false && marksSourceEdge(entries) === true) return [];
    const names = entries.filter((name) => docsWalkSkips(name) === false).sort();
    return (yield* Effect.forEach(names, (name) => walk(path.join(canonical, name)))).flat();
  });
  return yield* walk(input);
});
