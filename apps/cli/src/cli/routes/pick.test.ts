import { skillText } from "#test/support/source-tree.ts";
import { writeUnder } from "#test/support/source-tree.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { initializeState, readState, type StateOptions } from "../../services/state-store.ts";
import { registerSource } from "../../features/sources/source.ts";
import { ChoiceChangePayloadSchema } from "../../features/choices/choice.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import { routes } from "#test/support/views.ts";
import { routeOutcome } from "./route.test-support.ts";

/**
 * Two sources: `tools` with a skill and a command named review and a skill lint, `more` with the
 * skills review and format.
 */
const scene = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "tack-pick-route-" }),
  );
  const write = writeUnder(root);
  yield* write(
    "tools/tack.yaml",
    "version: 1\nname: tools\nskills: [{path: skills}]\ncommands: [{path: review.md}]\n",
  );
  yield* write("tools/review.md", "Review the change");
  yield* write(
    "tools/skills/review/SKILL.md",
    skillText("review", { description: "Review", body: "" }),
  );
  yield* write("tools/skills/lint/SKILL.md", skillText("lint", { description: "Lint", body: "" }));
  yield* write("more/tack.yaml", "version: 1\nname: more\nskills: [{path: skills}]\n");
  yield* write(
    "more/skills/review/SKILL.md",
    skillText("review", { description: "Review", body: "" }),
  );
  yield* write(
    "more/skills/format/SKILL.md",
    skillText("format", { description: "Format", body: "" }),
  );
  const options = {
    stateDirectory: path.join(root, "state"),
    homeDirectory: path.join(root, "home"),
  } satisfies StateOptions;
  yield* initializeState(options);
  yield* registerSource(options, { sourcePath: path.join(root, "tools") });
  yield* registerSource(options, { sourcePath: path.join(root, "more") });
  return { options };
});

const user = { _tag: "user" } as const;

const userPicks = (options: StateOptions) =>
  readState(options).pipe(
    Effect.map((state) =>
      (state.data.userChoices ?? []).map(
        ({ address, decision }) => `${decision} ${address.kind} ${address.name}`,
      ),
    ),
  );

const include = (options: StateOptions, references: ReadonlyArray<string>) =>
  routeOutcome(
    routes["pick-include"].run({ _tag: "pick-include", references, namespace: user }, options),
  );

const remove = (options: StateOptions, references: ReadonlyArray<string>) =>
  routeOutcome(
    routes["pick-remove"].run({ _tag: "pick-remove", references, namespace: user }, options),
  );

/** An error diagnostic that names the reference it concerns, with the candidates it lists. */
const decodeReferenceFailure = Schema.decodeUnknownSync(
  Schema.Struct({
    code: Schema.String,
    message: Schema.String,
    severity: Schema.Literal("error"),
    details: Schema.Struct({
      candidates: Schema.Array(Schema.String),
      subject: Schema.Struct({ reference: Schema.String }),
    }),
  }),
);

/** The reference each error diagnostic of an outcome names, with its code. */
const failures = (outcome: PublicOutcome) =>
  outcome.diagnostics.map((diagnostic) => {
    const { code, details } = decodeReferenceFailure(diagnostic);
    return `${details.subject.reference} ${code}`;
  });

const decodeChanges = Schema.decodeUnknownSync(ChoiceChangePayloadSchema);

it.layer(LiveTestLayer)("pick routes", (test) => {
  test.effect("includes and excludes the resource of the requested kind", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      expect(
        yield* routeOutcome(
          routes["pick-include"].run(
            {
              _tag: "pick-include",
              references: ["tools:review"],
              kind: "command",
              namespace: user,
            },
            options,
          ),
        ),
      ).toMatchObject({ classification: "success" });
      expect(
        yield* routeOutcome(
          routes["pick-exclude"].run(
            { _tag: "pick-exclude", references: ["more:review"], kind: "skill", namespace: user },
            options,
          ),
        ),
      ).toMatchObject({ classification: "success" });
      expect((yield* userPicks(options)).toSorted()).toEqual([
        "exclude skill review",
        "include command review",
      ]);
    }),
  );

  test.effect("includes references from several sources in one run, one change each", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      expect(yield* include(options, ["tools:lint", "more:format"])).toMatchObject({
        classification: "success",
        applied: {
          kind: "choice-change",
          changes: [
            { changed: true, choice: { address: { name: "lint" }, decision: "include" } },
            { changed: true, choice: { address: { name: "format" }, decision: "include" } },
          ],
        },
      });
      expect((yield* userPicks(options)).toSorted()).toEqual([
        "include skill format",
        "include skill lint",
      ]);
      expect(yield* include(options, ["format", "lint"])).toMatchObject({
        applied: {
          changes: [
            { changed: false, choice: { address: { name: "format" } } },
            { changed: false, choice: { address: { name: "lint" } } },
          ],
        },
      });
    }),
  );

  test.effect("applies --kind to every reference of an exclude", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      expect(
        yield* routeOutcome(
          routes["pick-exclude"].run(
            {
              _tag: "pick-exclude",
              references: ["tools:review", "more:review"],
              kind: "skill",
              namespace: user,
            },
            options,
          ),
        ),
      ).toMatchObject({
        classification: "success",
        applied: {
          kind: "choice-change",
          changes: [
            { choice: { address: { kind: "skill", name: "review" }, decision: "exclude" } },
            { choice: { address: { kind: "skill", name: "review" }, decision: "exclude" } },
          ],
        },
      });
      expect(yield* userPicks(options)).toEqual(["exclude skill review", "exclude skill review"]);
    }),
  );

  test.effect("writes nothing when one reference fails, and names that reference", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      const outcome = yield* include(options, ["lint", "missing", "format"]);
      expect(outcome).toMatchObject({
        classification: "invalid-configuration",
        next: [["tack", "catalog"]],
      });
      expect(outcome).not.toHaveProperty("applied");
      expect(failures(outcome)).toEqual(["missing resource-not-found"]);
      expect(yield* userPicks(options)).toEqual([]);
    }),
  );

  test.effect("names every failing reference, in the order given", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      const outcome = yield* include(options, ["missing", "lint", "review"]);
      expect(outcome).toMatchObject({ classification: "invalid-configuration" });
      expect(failures(outcome)).toEqual([
        "missing resource-not-found",
        "review resource-ambiguous",
      ]);
      expect(yield* userPicks(options)).toEqual([]);
    }),
  );

  test.effect("changes a resource named twice once, and names a failure named twice once", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      expect(yield* include(options, ["lint", "lint", "tools:lint"])).toMatchObject({
        applied: { changes: [{ changed: true, choice: { address: { name: "lint" } } }] },
      });
      expect(
        decodeChanges((yield* include(options, ["lint", "lint", "format"])).applied).changes,
      ).toHaveLength(2);
      expect(failures(yield* include(options, ["missing", "missing"]))).toEqual([
        "missing resource-not-found",
      ]);
    }),
  );

  test.effect("removes several picks in one run, and none when one reference fails", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      yield* include(options, ["tools:lint", "more:format"]);
      const refused = yield* remove(options, ["lint", "unknown"]);
      expect(failures(refused)).toEqual(["unknown resource-not-found"]);
      expect(decodeReferenceFailure(refused.diagnostics[0]).message).toBe(
        "No stored pick matches unknown. Run tack pick to list picks.",
      );
      expect((yield* userPicks(options)).length).toBe(2);
      expect(yield* remove(options, ["lint", "more:format", "lint"])).toMatchObject({
        classification: "success",
        applied: {
          kind: "choice-removal",
          removals: [
            { removed: true, address: { name: "lint" }, namespace: user },
            { removed: true, address: { name: "format" }, namespace: user },
          ],
        },
      });
      expect(yield* userPicks(options)).toEqual([]);
    }),
  );

  test.effect("names one remove command per stored pick an unqualified name matches", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      for (const [reference, kind] of [
        ["tools:review", "command"],
        ["more:review", "skill"],
      ] as const)
        yield* routeOutcome(
          routes["pick-include"].run(
            { _tag: "pick-include", references: [reference], kind, namespace: user },
            options,
          ),
        );
      const refused = yield* remove(options, ["review"]);
      const candidates = [
        "tack pick remove tools:review --kind command --user",
        "tack pick remove more:review --kind skill --user",
      ];
      expect(failures(refused)).toEqual(["review resource-ambiguous"]);
      const { details, message } = decodeReferenceFailure(refused.diagnostics[0]);
      // Stored picks keep registration order, and registration IDs are random.
      expect(details.candidates.toSorted()).toEqual(candidates.toSorted());
      expect(message).toBe(`review matches several picks. Use ${details.candidates.join(" or ")}.`);
      expect((yield* userPicks(options)).length).toBe(2);

      expect(
        yield* routeOutcome(
          routes["pick-remove"].run(
            { _tag: "pick-remove", references: ["review"], kind: "command", namespace: user },
            options,
          ),
        ),
      ).toMatchObject({ classification: "success" });
      expect(yield* userPicks(options)).toEqual(["include skill review"]);
    }),
  );

  test.effect("reports a removal that matches neither a stored pick nor the catalog", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      const refused = yield* remove(options, ["unknown"]);
      expect(refused).toMatchObject({
        classification: "invalid-configuration",
        diagnostics: [
          {
            code: "resource-not-found",
            details: { candidates: [], subject: { reference: "unknown" } },
            message: "No stored pick matches unknown. Run tack pick to list picks.",
          },
        ],
      });
    }),
  );
});
