import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { fakeGit } from "#test/support/fake-git.ts";
import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { bareSkillText, writeUnder } from "#test/support/source-tree.ts";
import {
  guidanceBodiesLimit,
  guidanceBodyLimit,
  guidanceWhenLimit,
  guidanceWhensLimit,
  sourceDescriptionLimit,
} from "../../src/domain/sources/source-guidance.ts";

/** Guidance entries whose `when` lines, then bodies, have these sizes, in ASCII. */
const guidance = (whens: ReadonlyArray<number>, bodies: ReadonlyArray<number>) =>
  whens.map((when, index) => ({ when: "w".repeat(when), body: "b".repeat(bodies[index] ?? 1) }));

/**
 * Each limit, the declaration fields that sit at it (`extra` 0) or one past it (`extra` 1), the
 * field its error names, and the limit its message names.
 */
const limits = [
  {
    limit: "a description",
    field: "description",
    named: sourceDescriptionLimit,
    fields: (extra: number) => ({ description: "d".repeat(sourceDescriptionLimit + extra) }),
  },
  {
    limit: "a when line",
    field: "guidance[0].when",
    named: guidanceWhenLimit,
    fields: (extra: number) => ({ guidance: guidance([guidanceWhenLimit + extra], [1]) }),
  },
  {
    limit: "the when lines together",
    field: "guidance",
    named: guidanceWhensLimit,
    // The three "; " between the four lines take six characters of the limit.
    fields: (extra: number) => ({
      guidance: guidance([90, 90, 90, guidanceWhensLimit - 270 - 6 + extra], []),
    }),
  },
  {
    limit: "many short when lines together",
    field: "guidance",
    named: guidanceWhensLimit,
    // 44 lines of 6, a last one of 8 and the 44 "; " between them fill the limit.
    fields: (extra: number) => ({
      guidance: guidance([...Array.from({ length: 44 }, () => 6), 8 + extra], []),
    }),
  },
  {
    limit: "a body",
    field: "guidance[0].body",
    named: guidanceBodyLimit,
    fields: (extra: number) => ({ guidance: guidance([10], [guidanceBodyLimit + extra]) }),
  },
  {
    limit: "the bodies together",
    field: "guidance",
    named: guidanceBodiesLimit,
    fields: (extra: number) => ({
      guidance: guidance([10, 10, 10], [1024, 1023, guidanceBodiesLimit - 2047 + extra]),
    }),
  },
] as const;

it.layer(LiveTestLayer)("the limits of a source's description and guidance", (test) => {
  test.effect.each(limits)(
    "take $limit at its limit, and source check and source add refuse one past it at its field",
    ({ field, named, fields }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-limits-" }),
        );
        const write = writeUnder(root);
        const json = (arguments_: ReadonlyArray<string>) =>
          runHost({
            args: ["--state-dir", path.join(root, "state"), "--json", ...arguments_],
            git: fakeGit(root, [{ path: root }]),
            env: { HOME: root },
          }).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout)));
        yield* json(["state", "init"]);
        const declaration = (extra: number) => ({
          version: 1,
          name: "kit",
          ...fields(extra),
          skills: [{ path: "skills" }],
        });
        for (const [folder, extra] of [
          ["at", 0],
          ["past", 1],
        ] as const) {
          // JSON is YAML, so one text is both the tack.yaml and the --config.
          yield* write(`${folder}/tack.yaml`, JSON.stringify(declaration(extra)));
          yield* write(`${folder}/skills/review/SKILL.md`, bareSkillText("review"));
        }
        yield* write("bare/skills/review/SKILL.md", bareSkillText("review"));
        const [at, past, bare] = ["at", "past", "bare"].map((folder) => path.join(root, folder));

        expect((yield* json(["source", "check", at ?? ""])).classification).toBe("success");
        const checked = yield* json(["source", "check", past ?? ""]);
        expect(checked.classification).toBe("domain");
        expect(checked.result).toMatchObject({
          findings: [
            {
              code: "declaration-schema-invalid",
              severity: "error",
              field,
              message: expect.stringContaining(`over the ${named} `),
            },
          ],
        });

        // source add takes the declaration at the limit, and refuses the one past it, with or
        // without --config, before it writes anything.
        expect((yield* json(["source", "add", at ?? ""])).classification).toBe("success");
        const config = ["--config", JSON.stringify(declaration(1))];
        for (const operands of [
          [past ?? ""],
          [past ?? "", "--apply"],
          [bare ?? "", ...config],
          [bare ?? "", ...config, "--apply"],
        ]) {
          const refused = yield* json(["source", "add", ...operands]);
          expect(refused.classification, operands.join(" ")).not.toBe("success");
          expect(refused.diagnostics, operands.join(" ")).toEqual([
            expect.objectContaining({
              code: "declaration-schema-invalid",
              message: expect.stringContaining(`over the ${named} `),
            }),
          ]);
        }
        expect((yield* json(["source"])).result).toMatchObject({ sources: [] });
        expect(yield* fs.exists(path.join(bare ?? "", "tack.yaml"))).toBe(false);

        // A registered source that passes a limit later is unhealthy, as for any declaration
        // that does not decode.
        expect((yield* json(["source", "add", at ?? "", "--apply"])).classification).toBe(
          "success",
        );
        yield* write("at/tack.yaml", JSON.stringify(declaration(1)));
        const listed = yield* json(["source"]);
        expect(listed.classification).toBe("partial");
        expect(listed.result).toMatchObject({
          sources: [{ status: "unhealthy", issue: { code: "declaration-schema-invalid" } }],
        });
      }),
  );

  test.effect(
    "refuse sixty when lines of six characters, which pass the description limit once joined, with the limit's error",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-limits-" }),
        );
        const write = writeUnder(root);
        const json = (arguments_: ReadonlyArray<string>) =>
          runHost({
            args: ["--state-dir", path.join(root, "state"), "--json", ...arguments_],
            git: fakeGit(root, [{ path: root }]),
            env: { HOME: root },
          }).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout)));
        yield* json(["state", "init"]);
        // A 40-character label, twelve long skill names and the longest description: the 360
        // characters of the when lines are 478 once joined, past what the description can hold.
        const skills = Array.from({ length: 12 }, (_, index) => `${index}`.padEnd(60, "s"));
        yield* write(
          "kit/tack.yaml",
          JSON.stringify({
            version: 1,
            name: "k".repeat(40),
            description: "d".repeat(sourceDescriptionLimit),
            guidance: guidance(
              Array.from({ length: 60 }, () => 6),
              [],
            ),
            skills: [{ path: "skills" }],
          }),
        );
        for (const skill of skills)
          yield* write(`kit/skills/${skill}/SKILL.md`, bareSkillText(skill));
        const kit = path.join(root, "kit");
        const refusal = {
          code: "declaration-schema-invalid",
          message: expect.stringContaining("The when lines take 478 characters in all "),
        };

        const checked = yield* json(["source", "check", kit]);
        expect(checked.classification).toBe("domain");
        expect(checked.result).toMatchObject({
          findings: [{ ...refusal, field: "guidance", severity: "error" }],
        });
        for (const operands of [[kit], [kit, "--apply"]]) {
          const refused = yield* json(["source", "add", ...operands]);
          expect(refused.classification).toBe("invalid-configuration");
          expect(refused.diagnostics).toEqual([expect.objectContaining(refusal)]);
        }
        expect((yield* json(["source"])).result).toMatchObject({ sources: [] });
      }),
  );
});
