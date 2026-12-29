import { builtinSourceNames, compareCodeUnits } from "@tackup/definitions";
import { docsWalkSkips, marksSourceEdge } from "@tackup/definitions/source-edges";
import { Effect, FileSystem, Path, Predicate, Result } from "effect";
import { Yaml } from "../../domain/runtime-neutral.ts";
import type { CheckFinding } from "../../domain/check/check-schema.ts";
import { argvLine } from "../../domain/hints/next-commands.ts";
import { declarationFileName } from "../sources/declaration-file.ts";
import type { CheckInput } from "./path-discovery.ts";

/**
 * How many folders below a source's root the search for nested sources goes: deep enough for the
 * `personal/NAME` layout a team source keeps its members' sources in, shallow enough to stay quick
 * in a large repository.
 */
const nestedSourceDepth = 3;

/**
 * Whether the `tack.yaml` text declares a built-in source's name, as the folders of the sources
 * Tack ships do: Tack checks those itself, so the search does not name them as sources to check.
 */
const declaresBuiltinName = (text: string) => {
  // Text that is not YAML declares no name.
  const parsed = Result.getOrUndefined(Yaml.read(text));
  return (
    Predicate.hasProperty(parsed, "name") &&
    typeof parsed.name === "string" &&
    builtinSourceNames.includes(parsed.name)
  );
};

/**
 * The folders below `root` that hold their own `tack.yaml`, and so are other sources, apart from
 * a built-in source's own folder. The search passes over dot, underscore and `node_modules` names
 * as a docs walk does, and links; it stops at each source it finds and at each skill folder,
 * whose `tack.yaml` is the skill's content, and finds nothing in a file or a folder it cannot read.
 */
const nestedSourcesBelow = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const below = (folder: string, depth: number): Effect.Effect<ReadonlyArray<string>> =>
      Effect.gen(function* () {
        const names = yield* fs.readDirectory(folder);
        if (names.includes("SKILL.md") === true) return [];
        if (folder !== root && marksSourceEdge(names)) {
          const text = yield* fs.readFileString(path.join(folder, declarationFileName));
          return declaresBuiltinName(text) === true ? [] : [folder];
        }
        if (depth === nestedSourceDepth) return [];
        // A link is passed over: what it reaches may lie outside the source.
        const entries = yield* Effect.filter(
          names
            .filter((name) => docsWalkSkips(name) === false)
            .map((name) => path.join(folder, name)),
          (child) =>
            fs
              .readLink(child)
              .pipe(Effect.match({ onFailure: () => true, onSuccess: () => false })),
        );
        return (yield* Effect.forEach(entries, (child) => below(child, depth + 1))).flat();
      }).pipe(Effect.orElseSucceed(() => []));
    return yield* below(root, 0);
  });

/**
 * Adds a `nested-source-not-read` warning to each checked source for each source nested below its
 * root that the same run does not check: a `tack.yaml` there declares another source, which this
 * check skips. Each warning names the command that checks the source with its nested ones.
 */
export const withNestedSources = Effect.fnUntraced(function* (inputs: ReadonlyArray<CheckInput>) {
  const path = yield* Path.Path;
  const checked = new Set(
    inputs.flatMap(({ kind, path: folder }) => (kind === "source" ? [folder] : [])),
  );
  const shown = (folder: string) => {
    const relative = path.relative(path.resolve("."), folder);
    return relative === "" ? "." : relative;
  };
  return yield* Effect.forEach(inputs, (input) =>
    Effect.gen(function* () {
      if (input.kind !== "source" && input.kind !== "undeclared") return input;
      const nested = (yield* nestedSourcesBelow(input.path))
        .filter((folder) => checked.has(folder) === false)
        .toSorted(compareCodeUnits);
      const command = ["tack", "source", "check", shown(input.path), ...nested.map(shown)];
      const findings = nested.map((folder): CheckFinding => ({
        code: "nested-source-not-read",
        severity: "warning",
        file: path.join(folder, declarationFileName),
        line: 1,
        message: `${shown(folder)} holds its own tack.yaml, so it is another source, which this check does not read.`,
        remedy: `Check it with the source that holds it: ${argvLine(command)}.`,
        next: [command],
      }));
      return findings.length === 0
        ? input
        : { ...input, findings: [...input.findings, ...findings] };
    }),
  );
});
