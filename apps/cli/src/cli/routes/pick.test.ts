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
  const tools = yield* registerSource(options, { sourcePath: path.join(root, "tools") });
  yield* registerSource(options, { sourcePath: path.join(root, "more") });
  return { options, toolsId: tools.registration.id };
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
  test.effect("includes and excludes the resource of the kind each reference names", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      expect(yield* include(options, ["tools:command:review"])).toMatchObject({
        classification: "success",
      });
      expect(
        yield* routeOutcome(
          routes["pick-exclude"].run(
            { _tag: "pick-exclude", references: ["more:skill:review"], namespace: user },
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
      expect(yield* include(options, ["tools:skill:lint", "more:skill:format"])).toMatchObject({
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
      expect(yield* include(options, ["more:skill:format", "tools:skill:lint"])).toMatchObject({
        applied: {
          changes: [
            { changed: false, choice: { address: { name: "format" } } },
            { changed: false, choice: { address: { name: "lint" } } },
          ],
        },
      });
    }),
  );

  test.effect("excludes the skills that share a name with a command, one per source", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      expect(
        yield* routeOutcome(
          routes["pick-exclude"].run(
            {
              _tag: "pick-exclude",
              references: ["tools:skill:review", "more:skill:review"],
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
      const outcome = yield* include(options, [
        "tools:skill:lint",
        "tools:skill:missing",
        "more:skill:format",
      ]);
      expect(outcome).toMatchObject({
        classification: "invalid-configuration",
        next: [["tack", "catalog"]],
      });
      expect(outcome).not.toHaveProperty("applied");
      expect(failures(outcome)).toEqual(["tools:skill:missing resource-not-found"]);
      expect(yield* userPicks(options)).toEqual([]);
    }),
  );

  test.effect("names every failing reference, in the order given", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      const outcome = yield* include(options, [
        "tools:skill:missing",
        "tools:skill:lint",
        "review",
      ]);
      expect(outcome).toMatchObject({ classification: "invalid-configuration" });
      expect(failures(outcome)).toEqual([
        "tools:skill:missing resource-not-found",
        "review resource-reference-invalid",
      ]);
      expect(yield* userPicks(options)).toEqual([]);
    }),
  );

  test.effect("changes a resource named twice once, and names a failure named twice once", () =>
    Effect.gen(function* () {
      const { options, toolsId } = yield* scene;
      expect(
        yield* include(options, ["tools:skill:lint", "tools:skill:lint", `${toolsId}:skill:lint`]),
      ).toMatchObject({
        applied: { changes: [{ changed: true, choice: { address: { name: "lint" } } }] },
      });
      expect(
        decodeChanges(
          (yield* include(options, ["tools:skill:lint", "tools:skill:lint", "more:skill:format"]))
            .applied,
        ).changes,
      ).toHaveLength(2);
      expect(failures(yield* include(options, ["review", "review"]))).toEqual([
        "review resource-reference-invalid",
      ]);
    }),
  );

  test.effect("removes several picks in one run, and none when one reference fails", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      yield* include(options, ["tools:skill:lint", "more:skill:format"]);
      const refused = yield* remove(options, ["tools:skill:lint", "tools:skill:unknown"]);
      expect(failures(refused)).toEqual(["tools:skill:unknown resource-not-found"]);
      expect(decodeReferenceFailure(refused.diagnostics[0]).message).toBe(
        "No stored pick matches tools:skill:unknown. Run tack pick to list picks.",
      );
      expect((yield* userPicks(options)).length).toBe(2);
      expect(
        yield* remove(options, ["tools:skill:lint", "more:skill:format", "tools:skill:lint"]),
      ).toMatchObject({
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

  test.effect("removes the stored pick of one kind and keeps the other kind of that name", () =>
    Effect.gen(function* () {
      const { options, toolsId } = yield* scene;
      yield* include(options, ["tools:command:review", "tools:skill:review"]);
      const refused = yield* remove(options, ["review", "tools:review"]);
      expect(failures(refused)).toEqual([
        "review resource-reference-invalid",
        "tools:review resource-reference-invalid",
      ]);
      expect((yield* userPicks(options)).length).toBe(2);

      expect(yield* remove(options, ["tools:command:review"])).toMatchObject({
        classification: "success",
      });
      expect(yield* userPicks(options)).toEqual(["include skill review"]);
      // The registration ID names the source as well as its label.
      expect(yield* remove(options, [`${toolsId}:skill:review`])).toMatchObject({
        classification: "success",
      });
      expect(yield* userPicks(options)).toEqual([]);
    }),
  );

  test.effect("reports a removal that matches neither a stored pick nor the catalog", () =>
    Effect.gen(function* () {
      const { options } = yield* scene;
      const refused = yield* remove(options, ["absent:skill:unknown"]);
      expect(refused).toMatchObject({
        classification: "invalid-configuration",
        diagnostics: [
          {
            code: "resource-not-found",
            details: { candidates: [], subject: { reference: "absent:skill:unknown" } },
            message: "No stored pick matches absent:skill:unknown. Run tack pick to list picks.",
          },
        ],
      });
    }),
  );
});
