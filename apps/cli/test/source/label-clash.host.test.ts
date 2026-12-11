import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { bareSkillText, declare, seedSource, write } from "#test/support/source-tree.ts";
import { placeSource } from "#test/support/state-fixture.ts";
import {
  hostTack,
  humanTack,
  withTackWorld,
  worldGuidanceSkillName,
  type TackWorld,
} from "#test/support/tack-world.ts";
import { SourceRegistrationPayloadSchema } from "../../src/features/sources/source.ts";

/** The declaration of a source named `name`, with guidance and the skills folder `skills`. */
const guided = (name: string) =>
  declare(
    name,
    "guidance:",
    "  - when: Before you edit any skill of this source.",
    "    body: Ask first.",
    "skills:",
    "  - path: skills",
  );

/**
 * The world, linked for Claude Code, with a twin registered under its own name and placed after
 * the world's source in the state, which then takes the world source's name, `source`. Its skill
 * `notes` is opt-in, so nothing links it before it is placed.
 */
const withTwin = <A, E, R>(
  use: (
    fixture: TackWorld,
    twin: { readonly path: string; readonly id: string },
  ) => Effect.Effect<A, E, R>,
) =>
  withTackWorld((fixture) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
      const twin = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "twin"), {
        "tack.yaml": guided("twin"),
        "skills/notes/SKILL.md": bareSkillText("notes", { tack: ["activation: opt-in"] }),
      });
      const added = expectSuccess(yield* hostTack(fixture, ["source", "add", twin, "--apply"]));
      const { registration } = Schema.decodeUnknownSync(SourceRegistrationPayloadSchema)(
        added.applied,
      );
      const id = yield* placeSource(fixture.options, registration.id, "last");
      yield* write(`${twin}/tack.yaml`, guided("source"));
      return yield* use(fixture, { path: twin, id });
    }),
  );

it.layer(LiveTestLayer)("a label two sources declare", (test) => {
  test.effect(
    "stays with the source first in the state; the later one is an error and gets no guidance skill",
    () =>
      withTwin((fixture, twin) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const world = yield* fs.realPath(fixture.sourceDirectory);
          // The world's source keeps its references; the twin is named by its registration ID.
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "source:skill:valid", "--user"]),
          );
          expectSuccess(
            yield* hostTack(fixture, [
              "pick",
              "include",
              `${twin.id}:skill:notes`,
              "--project",
              "workspace",
            ]),
          );
          // The sync links what it selects and reports the clash, as the commands below do.
          expect((yield* hostTack(fixture, ["sync", "--all", "--apply"])).exitCode).toBe(1);
          const skills = path.join(fixture.primaryRoot, ".claude", "skills");
          expect(yield* fs.exists(path.join(skills, "notes"))).toBe(true);
          // The user links the world's source, which keeps its guidance skill there. The project
          // links only the twin's skill, and the twin, without a label, gets no guidance skill.
          const guidance = yield* fs.readFileString(
            path.join(
              fixture.homeDirectory,
              ".claude",
              "skills",
              worldGuidanceSkillName,
              "SKILL.md",
            ),
          );
          expect(guidance).toContain(`\`${world}\``);
          expect(guidance).not.toContain(twin.path);
          expect(yield* fs.exists(path.join(skills, worldGuidanceSkillName))).toBe(false);

          // The twin's clash is an error that names the source holding the label and the fix.
          const clash = {
            code: "source-label-clash",
            severity: "error",
            message: expect.stringMatching(
              new RegExp(
                `belongs to the source at ${world} \\(registration [0-9a-f-]+\\), which comes first in Tack's state, so this source has no label\\. Rename \`name\` in this source's tack\\.yaml, or remove this source with \`tack source remove ${twin.id}\`\\.`,
              ),
            ),
          };
          for (const command of [
            ["source"],
            ["status", "--all"],
            ["sync", "--all"],
            ["sync", "--all", "--apply"],
          ]) {
            const run = yield* hostTack(fixture, command);
            expect(run.exitCode, command.join(" ")).toBe(1);
            expect(decodeEnvelope(run.stdout).diagnostics, command.join(" ")).toContainEqual(
              expect.objectContaining(clash),
            );
          }
          // A check of the twin's folder reports the clash too, against the registered source.
          const check = yield* hostTack(fixture, ["source", "check", twin.path]);
          expect(check.exitCode).toBe(1);
          expect(decodeEnvelope(check.stdout).result).toMatchObject({
            findings: [{ code: "source-label-clash", message: clash.message }],
          });
          // So does a check of a folder not registered yet, which can only be renamed.
          const fresh = yield* seedSource(path.join(path.dirname(twin.path), "fresh"), {
            "tack.yaml": guided("source"),
            "skills/notes/SKILL.md": bareSkillText("notes"),
          });
          const unregistered = yield* hostTack(fixture, ["source", "check", fresh]);
          expect(unregistered.exitCode).toBe(1);
          expect(decodeEnvelope(unregistered.stdout).result).toMatchObject({
            findings: [
              {
                code: "source-label-clash",
                message: expect.stringMatching(
                  /so this source has no label\. Rename `name` in this source's tack\.yaml\.$/,
                ),
              },
            ],
          });
          // The text view says it once, among the problems.
          const text = yield* humanTack(fixture, ["source"]);
          expect(text.split("belongs to the source at")).toHaveLength(2);
          // No summary calls the sources healthy while the clash stands.
          const status = (yield* humanTack(fixture, ["status", "--all"])).replaceAll(/\s+/g, " ");
          for (const summary of [text.replaceAll(/\s+/g, " "), status]) {
            expect(summary).toContain("1 label clash");
            expect(summary).not.toContain("all healthy");
          }
          const listed = decodeEnvelope((yield* hostTack(fixture, ["source"])).stdout).result;
          expect(listed).toMatchObject({
            sources: expect.arrayContaining([
              expect.objectContaining({
                registration: expect.objectContaining({ id: twin.id }),
                labelOrigin: "clashing",
              }),
            ]),
          });
          const doctor = yield* hostTack(fixture, ["doctor"]);
          expect(doctor.exitCode).toBe(1);
          expect(decodeEnvelope(doctor.stdout).diagnostics).toContainEqual(
            expect.objectContaining({
              code: "doctor-check-failed",
              details: { check: "sources" },
              message: clash.message,
            }),
          );
        }),
      ),
  );

  test.effect(
    "is taken by a source named bundle-y like any other: it gets its guidance skill, and a second is refused",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
          const parent = path.dirname(fixture.sourceDirectory);
          const first = yield* seedSource(path.join(parent, "first"), {
            "tack.yaml": guided("bundle-y"),
            "skills/notes/SKILL.md": bareSkillText("notes"),
          });
          const added = expectSuccess(
            yield* hostTack(fixture, ["source", "add", first, "--apply"]),
          );
          expect(added.applied).toMatchObject({ name: "bundle-y" });
          expect(
            yield* fs.exists(
              path.join(fixture.primaryRoot, ".claude", "skills", "bundle-y-guidance-tk"),
            ),
          ).toBe(true);
          const second = yield* seedSource(path.join(parent, "second"), {
            "tack.yaml": guided("bundle-y"),
            "skills/other/SKILL.md": bareSkillText("other"),
          });
          for (const apply of [[], ["--apply"]]) {
            const refused = yield* hostTack(fixture, ["source", "add", second, ...apply]);
            expect(refused.exitCode).toBe(2);
            expect(decodeEnvelope(refused.stdout).diagnostics).toMatchObject([
              { code: "source-name-taken" },
            ]);
          }
        }),
      ),
  );

  test.effect("keeps the name of the first source's guidance skill reserved", () =>
    withTwin((fixture) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const third = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "third"), {
          "tack.yaml": declare("third", "skills: [{path: skills}]"),
          [`skills/${worldGuidanceSkillName}/SKILL.md`]: bareSkillText(worldGuidanceSkillName),
        });
        const refused = yield* hostTack(fixture, ["source", "add", third]);
        expect(refused.exitCode).toBe(2);
        expect(decodeEnvelope(refused.stdout).diagnostics).toMatchObject([
          {
            code: "skill-name-reserved",
            message: expect.stringContaining(
              `The skill ${worldGuidanceSkillName} of the source third has the name of the skill Tack generates for the guidance of the source source`,
            ),
          },
        ]);
      }),
    ),
  );
});
