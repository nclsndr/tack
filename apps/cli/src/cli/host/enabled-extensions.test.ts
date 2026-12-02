import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { readEnabledExtensions } from "./enabled-extensions.ts";
import { HostEnvironment } from "./host-environment.ts";

/** A temporary root with a state document in `named` and the default `home/.tack`. */
const roots = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "tack-enabled-extensions-" });
  const writeState = (directory: string, text: string) =>
    fs
      .makeDirectory(directory, { recursive: true })
      .pipe(Effect.andThen(fs.writeFileString(path.join(directory, "state.json"), text)));
  const stateWith = (enabledExtensions: ReadonlyArray<string>) =>
    JSON.stringify({ format: 1, data: { enabledExtensions } });
  const named = path.join(root, "named");
  const home = path.join(root, "home");
  yield* writeState(named, stateWith(["docs"]));
  yield* writeState(path.join(home, ".tack"), stateWith(["scripts"]));
  const read = (arguments_: ReadonlyArray<string>, environment: Record<string, string> = {}) =>
    readEnabledExtensions(arguments_).pipe(
      Effect.map((enabled) => [...enabled].sort()),
      Effect.provideService(HostEnvironment, { HOME: home, ...environment }),
    );
  return { root, named, home, path, writeState, stateWith, read };
});

it.layer(LiveTestLayer)("the extensions read before parsing", (test) => {
  test.effect(
    "come from the state --state-dir, TACK_STATE_DIR or the home names, in that order",
    () =>
      Effect.gen(function* () {
        const { named, root, read } = yield* roots;
        expect(yield* read(["--state-dir", named, "docs"])).toEqual(["docs"]);
        expect(yield* read([`--state-dir=${named}`, "docs"])).toEqual(["docs"]);
        expect(yield* read(["docs"], { TACK_STATE_DIR: named })).toEqual(["docs"]);
        expect(yield* read(["docs"])).toEqual(["scripts"]);
        expect(
          yield* read(["--state-dir", named, "docs"], { TACK_STATE_DIR: `${root}/missing` }),
        ).toEqual(["docs"]);
      }),
  );

  test.effect("ignore a --state-dir after --, which belongs to a script", () =>
    Effect.gen(function* () {
      const { named, read } = yield* roots;
      expect(yield* read(["script", "run", "report", "--", "--state-dir", named])).toEqual([
        "scripts",
      ]);
    }),
  );

  describe.each([
    ["no state", undefined],
    ["a state that is not JSON", "{"],
    ["a state without the list", JSON.stringify({ format: 1, data: {} })],
  ])("are none for %s", (_, text) => {
    test.effect("so help works before init", () =>
      Effect.gen(function* () {
        const { root, path, writeState, read } = yield* roots;
        const directory = path.join(root, "other");
        if (text !== undefined) yield* writeState(directory, text);
        expect(yield* read(["--state-dir", directory, "--help"])).toEqual([]);
      }),
    );
  });

  test.effect("keep only the extensions this Tack knows", () =>
    Effect.gen(function* () {
      const { root, path, writeState, stateWith, read } = yield* roots;
      const directory = path.join(root, "newer");
      yield* writeState(directory, stateWith(["docs", "telemetry"]));
      expect(yield* read(["--state-dir", directory])).toEqual(["docs"]);
    }),
  );

  test.effect("are none for --version, which reads nothing", () =>
    Effect.gen(function* () {
      const { named, read } = yield* roots;
      expect(yield* read(["--state-dir", named, "--version"])).toEqual([]);
    }),
  );

  test.effect("are none without a home or a state directory", () =>
    Effect.gen(function* () {
      expect(
        yield* readEnabledExtensions(["docs"]).pipe(
          Effect.map((enabled) => [...enabled]),
          Effect.provideService(HostEnvironment, {}),
        ),
      ).toEqual([]);
    }),
  );
});
