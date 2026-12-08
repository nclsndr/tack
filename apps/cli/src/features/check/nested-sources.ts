import { compareCodeUnits } from "@tackup/definitions";
import { docsWalkSkips, marksSourceEdge } from "@tackup/definitions/source-edges";
import { Effect, FileSystem, Option, Path } from "effect";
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
 * The folders below `root` that hold their own `tack.yaml`, and so are other sources. The search
 * passes over dot, underscore and `node_modules` names as a docs walk does, and links, stops at each source
 * it finds, and skips a folder it cannot read.
 */
const nestedSourcesBelow = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const below = (folder: string, depth: number): Effect.Effect<ReadonlyArray<string>> =>
      Effect.gen(function* () {
        const names = yield* fs.readDirectory(folder);
        if (folder !== root && marksSourceEdge(names)) return [folder];
        if (depth === nestedSourceDepth) return [];
        const folders = yield* Effect.filter(
          names
            .filter((name) => docsWalkSkips(name) === false)
            .map((name) => path.join(folder, name)),
          // A link is passed over: what it reaches may lie outside the source.
          (child) =>
            fs.readLink(child).pipe(
              Effect.option,
              Effect.flatMap((link) =>
                Option.isSome(link)
                  ? Effect.succeed(false)
                  : fs.stat(child).pipe(Effect.map(({ type }) => type === "Directory")),
              ),
              Effect.orElseSucceed(() => false),
            ),
        );
        return (yield* Effect.forEach(folders, (child) => below(child, depth + 1))).flat();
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
      if (input.kind !== "source") return input;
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
