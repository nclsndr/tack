import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { compareCodeUnits } from "@tackup/definitions";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { seedSource, skillText } from "#test/support/source-tree.ts";
import { hostTack, withTackWorld, type TackWorld } from "#test/support/tack-world.ts";

const decodeChoices = Schema.decodeUnknownSync(
  Schema.Struct({
    choices: Schema.Array(
      Schema.Struct({ address: Schema.Struct({ kind: Schema.String, name: Schema.String }) }),
    ),
  }),
);

/**
 * Registers two more sources in the world: `tools` declares a skill and a command that are both
 * named `review`, `more` declares another `review` skill. Returns the folder of `more`.
 */
const twoSources = Effect.fnUntraced(function* (world: TackWorld) {
  const path = yield* Path.Path;
  const root = path.dirname(world.sourceDirectory);
  const review = (label: string) => skillText("review", { description: `The ${label} review.` });
  const tools = yield* seedSource(path.join(root, "tools"), {
    "tack.yaml":
      "version: 1\nname: tools\nskills: [{path: skills}]\ncommands: [{path: review.md}]\n",
    "review.md": "Review the change\n",
    "skills/review/SKILL.md": review("tools"),
  });
  const more = yield* seedSource(path.join(root, "more"), {
    "tack.yaml": "version: 1\nname: more\nskills: [{path: skills}]\n",
    "skills/review/SKILL.md": review("more"),
  });
  for (const folder of [tools, more])
    expectSuccess(yield* hostTack(world, ["source", "add", folder, "--apply"]));
  return more;
});

/** Runs Tack in process for its human output. */
const human = (world: TackWorld, args: ReadonlyArray<string>) =>
  runTackInProcess(args, {
    cwd: world.primaryRoot,
    home: world.homeDirectory,
    state: world.stateDirectory,
  }).pipe(Effect.map(({ stdout }) => stdout));

/** The reference of each row `tack pick` prints. */
const listedPicks = (output: string) =>
  [...output.matchAll(/^ {2}[+−] (?:include|exclude) +(\S+)$/gmu)].map(([, ref]) => ref ?? "");

/** The user's picks, as `kind name`. */
const userPicks = (world: TackWorld) =>
  hostTack(world, ["pick", "--user"]).pipe(
    Effect.map((run) =>
      decodeChoices(expectSuccess(run).result).choices.map(
        ({ address }) => `${address.kind} ${address.name}`,
      ),
    ),
  );

it.layer(LiveTestLayer)("kind-qualified picks", (picksIt) => {
  picksIt.effect("picks every reference the catalog prints, and removes every pick listed", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        yield* twoSources(world);
        const catalog = yield* human(world, ["catalog"]);
        const references = [
          ...catalog.matchAll(/^ {2}((?:tools|more):(?:skill|command):\S+) /gmu),
        ].map(([, reference]) => reference ?? "");
        expect(references.toSorted(compareCodeUnits)).toEqual([
          "more:skill:review",
          "tools:command:review",
          "tools:skill:review",
        ]);
        // The catalog prints a built-in skill's reference too, and the skill stays locked.
        expect(catalog).toMatch(/^ {2}tack:skill:use-tack /mu);
        const locked = yield* hostTack(world, ["pick", "exclude", "tack:skill:use-tack", "--user"]);
        expect(decodeEnvelope(locked.stdout).diagnostics).toMatchObject([
          { code: "builtin-skill-locked" },
        ]);

        for (const reference of references)
          expectSuccess(yield* hostTack(world, ["pick", "include", reference, "--user"]));
        const listed = listedPicks(yield* human(world, ["pick", "--user"]));
        expect(listed.toSorted(compareCodeUnits)).toEqual(references.toSorted(compareCodeUnits));
        for (const reference of listed)
          expectSuccess(yield* hostTack(world, ["pick", "remove", reference, "--user"]));
        expect(yield* userPicks(world)).toEqual([]);
      }),
    ),
  );

  picksIt.effect(
    "refuses a reference without its kind, names the ones it meant, writes nothing",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          yield* twoSources(world);
          for (const [reference, meant] of [
            ["review", ["tools:skill:review", "tools:command:review", "more:skill:review"]],
            ["tools:review", ["tools:skill:review", "tools:command:review"]],
            ["skill:review", []],
          ] as const) {
            const run = yield* hostTack(world, ["pick", "include", reference, "--user"]);
            expect(run.exitCode).not.toBe(0);
            const [diagnostic] = decodeEnvelope(run.stdout).diagnostics;
            expect(diagnostic).toMatchObject({ code: "resource-reference-invalid" });
            expect(
              Schema.decodeUnknownSync(Schema.Struct({ candidates: Schema.Array(Schema.String) }))(
                diagnostic?.details,
              ).candidates.toSorted(compareCodeUnits),
            ).toEqual(meant.toSorted(compareCodeUnits));
          }
          expect(yield* userPicks(world)).toEqual([]);
        }),
      ),
  );

  picksIt.effect("removes the pick of an unhealthy source by the name tack pick shows", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const more = yield* twoSources(world);
        for (const reference of ["tools:skill:review", "more:skill:review"])
          expectSuccess(yield* hostTack(world, ["pick", "include", reference, "--user"]));
        yield* fileSystem.remove(more, { recursive: true });
        const listed = listedPicks(yield* human(world, ["pick", "--user"]));
        expect(listed.toSorted(compareCodeUnits)).toEqual([
          "more:skill:review",
          "tools:skill:review",
        ]);
        expectSuccess(yield* hostTack(world, ["pick", "remove", "more:skill:review", "--user"]));
        expect(yield* userPicks(world)).toEqual(["skill review"]);
      }),
    ),
  );

  picksIt.effect("teaches the reference in the help of pick, which has no --kind flag", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const help = yield* human(world, ["pick", "include", "--help"]);
        expect(help).not.toContain("--kind");
        expect(help).toContain("source:kind:name");
      }),
    ),
  );
});
