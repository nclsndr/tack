import { type ExtensionId, ExtensionIdSchema } from "@tackup/definitions";
import { Effect, FileSystem, Option, Path, Schema } from "effect";
import { operatorHome } from "../../domain/setup/operator-home.ts";
import { stateFileName } from "../../domain/state/state-format.ts";
import { readVersionRequest } from "../commands/version-request.ts";
import { HostEnvironment } from "./host-environment.ts";

/** The part of a state document that says which extensions are on, read leniently. */
const EnabledExtensionsDocument = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({ enabledExtensions: Schema.optionalKey(Schema.Array(Schema.String)) }),
  }),
);

const isExtensionId = Schema.is(ExtensionIdSchema);

/** The state directory `--state-dir` names before `--`, as `--state-dir DIR` or `--state-dir=DIR`. */
const stateDirectoryArgument = (arguments_: ReadonlyArray<string>) => {
  const terminator = arguments_.indexOf("--");
  const flags = terminator === -1 ? arguments_ : arguments_.slice(0, terminator);
  const index = flags.findIndex(
    (argument) => argument === "--state-dir" || argument.startsWith("--state-dir="),
  );
  const flag = flags[index];
  if (flag === undefined) return undefined;
  return flag === "--state-dir" ? flags[index + 1] : flag.slice("--state-dir=".length);
};

/**
 * The extensions the state names as enabled, read before parsing from the state `--state-dir`,
 * `TACK_STATE_DIR` or the home locates, without the writer lock. No state, an unreadable one or
 * `--version` means none: help and the version answer before `tack init`.
 */
export const readEnabledExtensions = Effect.fnUntraced(function* (
  arguments_: ReadonlyArray<string>,
) {
  if (readVersionRequest(arguments_) !== undefined) return new Set<ExtensionId>();
  const environment = yield* HostEnvironment;
  const path = yield* Path.Path;
  const home = operatorHome(environment);
  const directory =
    stateDirectoryArgument(arguments_) ??
    environment["TACK_STATE_DIR"] ??
    (home === undefined ? undefined : path.join(home, ".tack"));
  if (directory === undefined || directory.length === 0) return new Set<ExtensionId>();
  const text = yield* (yield* FileSystem.FileSystem)
    .readFileString(path.join(path.resolve(directory), stateFileName))
    .pipe(Effect.option);
  const enabled = Option.flatMap(text, Schema.decodeUnknownOption(EnabledExtensionsDocument)).pipe(
    Option.map(({ data }) => (data.enabledExtensions ?? []).filter(isExtensionId)),
    Option.getOrElse(() => []),
  );
  return new Set<ExtensionId>(enabled);
});
