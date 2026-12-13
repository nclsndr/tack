import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { fakeGit } from "#test/support/fake-git.ts";
import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { bareSkillText, declare, seedSource, writeUnder } from "#test/support/source-tree.ts";
import { hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";
import { enableAdapters } from "../../src/features/reconciliation/adapter.test-support.ts";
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
 * field its warning names, and the limit its message names.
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
    "take $limit at its limit, and source check and source add warn about one past it at its field, which registers",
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
        // A skill of its own: the source past the limit takes review.
        yield* write("bare/skills/audit/SKILL.md", bareSkillText("audit"));
        const [at, past, bare] = ["at", "past", "bare"].map((folder) => path.join(root, folder));
        const warning = {
          code: "source-guidance-long",
          severity: "warning",
          field,
          message: expect.stringContaining(`over the ${named} `),
        };

        const atLimit = yield* json(["source", "check", at ?? ""]);
        expect(atLimit.classification).toBe("success");
        expect(atLimit.result).toMatchObject({ findings: [] });
        // One past it is a warning, never an error: the check passes.
        const checked = yield* json(["source", "check", past ?? ""]);
        expect(checked.classification).toBe("success");
        expect(checked.result).toMatchObject({ findings: [warning] });

        // source add warns and registers, with or without --config.
        // Under a label of its own, as the source past the limit takes kit.
        const config = ["--config", JSON.stringify({ ...declaration(1), name: "bare" })];
        for (const operands of [[past ?? ""], [bare ?? "", ...config]]) {
          const previewed = yield* json(["source", "add", ...operands]);
          expect(previewed.classification, operands.join(" ")).not.toBe("invalid-configuration");
          expect(JSON.stringify(previewed), operands.join(" ")).toContain("source-guidance-long");
        }
        for (const operands of [
          [past ?? "", "--apply"],
          [bare ?? "", ...config, "--apply"],
        ])
          expect(
            (yield* json(["source", "add", ...operands])).classification,
            operands.join(" "),
          ).not.toBe("invalid-configuration");
        expect((yield* json(["source"])).result).toMatchObject({
          sources: [
            { status: "healthy", warnings: [{ code: "source-guidance-long", field }] },
            { status: "healthy", warnings: [{ code: "source-guidance-long", field }] },
          ],
        });
        expect(yield* fs.exists(path.join(bare ?? "", "tack.yaml"))).toBe(true);
      }),
  );

  test.effect(
    "warn in source check once per entry past its limit, when equal entries of a flow-style list share a line",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-limits-" }),
        );
        const entry = `{when: ${"w".repeat(guidanceWhenLimit + 1)}, body: b}`;
        yield* writeUnder(root)(
          "kit/tack.yaml",
          declare("kit", `guidance: [${entry}, ${entry}]`, "skills:", "  - path: skills"),
        );
        yield* writeUnder(root)("kit/skills/review/SKILL.md", bareSkillText("review"));
        const checked = yield* runHost({
          args: [
            "--state-dir",
            path.join(root, "state"),
            "--json",
            "source",
            "check",
            path.join(root, "kit"),
          ],
          git: fakeGit(root, [{ path: root }]),
          env: { HOME: root },
        }).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout)));
        expect(checked.classification).toBe("success");
        expect(checked.result).toMatchObject({
          findings: [0, 1].map((index) => ({
            code: "source-guidance-long",
            field: `guidance[${index}].when`,
          })),
        });
      }),
  );

  test.effect.each([
    { description: 319, shortened: false },
    { description: 700, shortened: true },
  ])(
    "say in source check that a description of $description beside a when line of 290 is shortened: $shortened, by the source's own skill names",
    ({ description, shortened }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "tack-limits-" }),
        );
        yield* writeUnder(root)(
          "kit/tack.yaml",
          declare(
            "kit",
            `description: ${"d".repeat(description)}`,
            "guidance:",
            `  - when: ${"w".repeat(290)}`,
            "    body: Branch first.",
            "skills:",
            "  - path: skills",
          ),
        );
        for (const name of ["alpha", "beta"])
          yield* writeUnder(root)(`kit/skills/${name}/SKILL.md`, bareSkillText(name));
        const checked = yield* runHost({
          args: [
            "--state-dir",
            path.join(root, "state"),
            "--json",
            "source",
            "check",
            path.join(root, "kit"),
          ],
          git: fakeGit(root, [{ path: root }]),
          env: { HOME: root },
        }).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout)));
        const codes = Schema.decodeUnknownSync(
          Schema.Struct({ findings: Schema.Array(Schema.Struct({ code: Schema.String })) }),
        )(checked.result).findings.map(({ code }) => code);
        expect(codes).toContain("source-guidance-long");
        expect(codes.includes("source-guidance-shortened")).toBe(shortened);
      }),
  );

  test.effect(
    "warn when source relocate points a source at a folder past them, in its JSON and its text, and move it",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const moved = yield* fs.realPath(
            yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "moved"), {
              "tack.yaml": declare(
                "source",
                `description: ${"d".repeat(sourceDescriptionLimit + 1)}`,
                "skills:",
                "  - path: skills",
              ),
              "skills/valid/SKILL.md": bareSkillText("valid"),
            }),
          );
          const relocated = yield* hostTack(fixture, ["source", "relocate", "source", moved]);
          expect(relocated.exitCode).toBe(0);
          expect(decodeEnvelope(relocated.stdout)).toMatchObject({
            applied: { registration: { canonicalPath: moved }, relocated: true },
            diagnostics: [
              {
                code: "source-guidance-long",
                severity: "warning",
                message: expect.stringContaining(
                  `The tack.yaml of the source at ${moved} (description): The description has ${sourceDescriptionLimit + 1} characters`,
                ),
                details: expect.objectContaining({ sourcePath: moved, field: "description" }),
              },
            ],
          });
          // Pointing it back and again gives the same warning in the text view.
          yield* hostTack(fixture, ["source", "relocate", "source", fixture.sourceDirectory]);
          const relocation = ["source", "relocate", "source", moved];
          const text = (yield* humanTack(fixture, relocation)).replaceAll(/\s+/gu, " ");
          expect(text).toContain(`${moved} (description): The description has`);
          expect(text).toContain("warning source-guidance-long");
        }),
      ),
  );

  test.effect(
    "leave a source past them healthy: a sync keeps all its links and its guidance skill, which says what it shortens, and status and doctor warn",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* enableAdapters(fixture.options, ["claude"]);
          const skills = path.join(fixture.primaryRoot, ".claude", "skills");
          const linked = ["source-guidance-tk", "valid"];
          const sync = ["sync", "--project", "workspace", "--apply"];
          expect((yield* hostTack(fixture, sync)).exitCode).toBe(0);
          for (const name of linked) expect(yield* fs.exists(path.join(skills, name))).toBe(true);
          // A later edit takes every text far past its limit: eight when lines one character past
          // theirs are more than the guidance skill's description holds.
          yield* fs.writeFileString(
            path.join(fixture.sourceDirectory, "tack.yaml"),
            declare(
              "source",
              `description: ${"d".repeat(sourceDescriptionLimit * 2)}`,
              "guidance:",
              ...Array.from({ length: 8 }, (_, index) => [
                `  - when: ${`when${`${index}`.padStart(2, "0")}`.padEnd(guidanceWhenLimit + 1, "w")}`,
                `    body: ${"b".repeat(guidanceBodyLimit + 1)}`,
              ]).flat(),
              "skills:",
              "  - path: skills",
            ),
          );
          // The preview warns as the sync that applies it does.
          for (const command of [sync.slice(0, -1), sync]) {
            const codes = decodeEnvelope(
              (yield* hostTack(fixture, command)).stdout,
            ).diagnostics.map(({ code }) => code);
            expect(codes, command.join(" ")).toContain("source-guidance-long");
            expect(codes, command.join(" ")).toContain("source-guidance-shortened");
          }
          const synced = decodeEnvelope((yield* hostTack(fixture, sync)).stdout);
          for (const name of linked) expect(yield* fs.exists(path.join(skills, name))).toBe(true);
          const generated = yield* fs.readFileString(
            path.join(skills, "source-guidance-tk", "SKILL.md"),
          );
          // Every body and the source description are in its body whole; its description cuts
          // the when lines and leaves out the source description, and the warning says so.
          expect(generated).toContain(`> ${"b".repeat(guidanceBodyLimit + 1)}`);
          expect(generated).toContain(`\n${"d".repeat(sourceDescriptionLimit * 2)}\n`);
          const description = generated.split("\n").find((line) => line.startsWith("description:"));
          expect(description).toMatch(/, and when00w+; when01w+; .+…\."$/u);
          expect(description).not.toContain("ddd");
          expect(
            synced.diagnostics.find(({ code }) => code === "source-guidance-shortened")?.message,
          ).toMatch(
            /: The description of the guidance skill cuts its when lines after \d+ characters and leaves out the source description, /u,
          );

          // Their text views say each warning by its message, which names the folder and the
          // field, under its severity and code alone: the details are for automation.
          for (const command of [["status"], sync.slice(0, -1)]) {
            const text = (yield* humanTack(fixture, command)).replaceAll(/\s+/gu, " ");
            expect(text, command.join(" ")).toContain(
              `${yield* fs.realPath(fixture.sourceDirectory)} (guidance[0].when): This when has `,
            );
            expect(text, command.join(" ")).toContain("warning source-guidance-long ");
            expect(text, command.join(" ")).not.toContain("source-guidance-long ·");
            expect(text, command.join(" ")).not.toContain("sourceRegistrationId");
          }
          const status = decodeEnvelope((yield* hostTack(fixture, ["status"])).stdout);
          expect(status.diagnostics.map(({ code }) => code)).toContain("source-guidance-long");
          expect(status.result).toMatchObject({
            sources: expect.arrayContaining([
              expect.objectContaining({
                status: "healthy",
                registration: expect.objectContaining({
                  canonicalPath: yield* fs.realPath(fixture.sourceDirectory),
                }),
              }),
            ]),
          });
          // Doctor sums the warnings up in one sentence, with each field, beside any other finding
          // of its sources check, such as a quarantined candidate.
          const sourcePath = yield* fs.realPath(fixture.sourceDirectory);
          const summary = `20 length warnings in 1 source, which tack source check details: ${sourcePath} (description too long, guidance[0].when too long, guidance[0].body too long, `;
          const sourcesCheck = Effect.gen(function* () {
            const doctor = decodeEnvelope((yield* hostTack(fixture, ["doctor"])).stdout);
            const { checks } = Schema.decodeUnknownSync(DoctorReportSchema)(doctor.result);
            return checks.find(({ id }) => id === "sources");
          });
          expect(yield* sourcesCheck).toMatchObject({
            outcome: "warning",
            message: expect.stringContaining(summary),
          });
          yield* writeUnder(fixture.sourceDirectory)("skills/broken/SKILL.md", "No frontmatter.\n");
          expect(yield* sourcesCheck).toMatchObject({
            outcome: "warning",
            message: expect.stringMatching(
              new RegExp(
                `^1 catalog candidate quarantined in 1 source: .+\\. ${summary.replaceAll(/[.()[\]]/gu, "\\$&")}.+ guidance shortened\\)\\.$`,
                "u",
              ),
            ),
          });
        }),
      ),
  );
});
