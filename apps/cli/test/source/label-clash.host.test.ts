import { expect, it } from "@effect/vitest";
import { compareCodeUnits } from "@tackup/definitions";
import { Effect, FileSystem, Path, Schema } from "effect";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { bareSkillText, declare, seedSource, write } from "#test/support/source-tree.ts";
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

/** Registers the source folder `folder` and returns its registration. */
const added = (fixture: TackWorld, folder: string) =>
  hostTack(fixture, ["source", "add", folder, "--apply"]).pipe(
    Effect.map(
      (run) =>
        Schema.decodeUnknownSync(SourceRegistrationPayloadSchema)(expectSuccess(run).applied)
          .registration,
    ),
  );

/**
 * The world, linked for Claude Code, with a twin registered under its own name, whose skill `notes`
 * the project picks, and the world's skill picked for the user; then the twin takes the world
 * source's name, `source`. Gives both registrations, in the state's order.
 */
const withTwin = <A, E, R>(
  use: (
    fixture: TackWorld,
    sources: {
      readonly world: { readonly path: string; readonly id: string };
      readonly twin: { readonly path: string; readonly id: string };
    },
  ) => Effect.Effect<A, E, R>,
) =>
  withTackWorld((fixture) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
      const twinPath = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "twin"), {
        "tack.yaml": guided("twin"),
        "skills/notes/SKILL.md": bareSkillText("notes", { tack: ["activation: opt-in"] }),
      });
      const twin = { path: twinPath, id: (yield* added(fixture, twinPath)).id };
      const worldPath = yield* fs.realPath(fixture.sourceDirectory);
      const listed = decodeEnvelope((yield* hostTack(fixture, ["source"])).stdout).result;
      const { sources } = Schema.decodeUnknownSync(
        Schema.Struct({
          sources: Schema.Array(
            Schema.Struct({
              registration: Schema.Struct({ id: Schema.String, canonicalPath: Schema.String }),
            }),
          ),
        }),
      )(listed);
      const world = {
        path: worldPath,
        id:
          sources.find(({ registration }) => registration.canonicalPath === worldPath)?.registration
            .id ?? "",
      };
      expectSuccess(yield* hostTack(fixture, ["pick", "include", "source:skill:valid", "--user"]));
      expectSuccess(
        yield* hostTack(fixture, ["pick", "include", "twin:skill:notes", "--project", "workspace"]),
      );
      expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
      yield* write(`${twin.path}/tack.yaml`, guided("source"));
      return yield* use(fixture, { world, twin });
    }),
  );

/** A source in a clash message: its folder and its registration ID. */
const named = (source: { readonly path: string; readonly id: string }) =>
  `the source at ${source.path} (registration ${source.id})`;

it.layer(LiveTestLayer)("a label two sources declare", (test) => {
  test.effect(
    "is held by neither: each loses its references and its guidance skill, and every command reports both errors",
    () =>
      withTwin((fixture, { world, twin }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const [first, second] = [world, twin].toSorted((left, right) =>
            compareCodeUnits(left.id, right.id),
          );
          const message = `The label source is declared by ${named(first ?? world)} and ${named(second ?? twin)}, so none of them has it. Rename \`name\` in one of their tack.yaml files, or remove one of them with \`tack source remove <registration ID>\`.`;
          // The sync links what the picks select, and no guidance skill of either source.
          expect((yield* hostTack(fixture, ["sync", "--all", "--apply"])).exitCode).toBe(1);
          const projectSkills = path.join(fixture.primaryRoot, ".claude", "skills");
          const userSkills = path.join(fixture.homeDirectory, ".claude", "skills");
          expect(yield* fs.exists(path.join(projectSkills, "notes"))).toBe(true);
          expect(yield* fs.exists(path.join(userSkills, "valid"))).toBe(true);
          for (const skills of [projectSkills, userSkills])
            expect(yield* fs.exists(path.join(skills, worldGuidanceSkillName))).toBe(false);
          // Neither source answers to the label.
          const reference = yield* hostTack(fixture, [
            "pick",
            "include",
            "source:skill:valid",
            "--project",
            "workspace",
          ]);
          expect(reference.exitCode).not.toBe(0);

          // Each source's clash is an error that names both sources and the fix.
          const clashOf = (source: { readonly id: string }) =>
            expect.objectContaining({
              code: "source-label-clash",
              severity: "error",
              message,
              details: expect.objectContaining({ sourceRegistrationId: source.id }),
            });
          for (const command of [
            ["source"],
            ["status", "--all"],
            ["sync", "--all"],
            ["sync", "--all", "--apply"],
          ]) {
            const run = yield* hostTack(fixture, command);
            expect(run.exitCode, command.join(" ")).toBe(1);
            const diagnostics = decodeEnvelope(run.stdout).diagnostics;
            expect(diagnostics, command.join(" ")).toContainEqual(clashOf(world));
            expect(diagnostics, command.join(" ")).toContainEqual(clashOf(twin));
          }
          const catalog = yield* hostTack(fixture, ["catalog"]);
          expect(catalog.exitCode).toBe(1);
          expect(decodeEnvelope(catalog.stdout).result).toHaveProperty(
            "issues",
            expect.arrayContaining(
              [world, twin].map((source) =>
                expect.objectContaining({
                  code: "source-label-clash",
                  message,
                  subject: expect.objectContaining({ sourceRegistrationId: source.id }),
                }),
              ),
            ),
          );
          // A check of either folder reports the clash too.
          for (const source of [world, twin]) {
            const check = yield* hostTack(fixture, ["source", "check", source.path]);
            expect(check.exitCode).toBe(1);
            expect(decodeEnvelope(check.stdout).result).toMatchObject({
              findings: [{ code: "source-label-clash", message }],
            });
          }
          // So does a check of a folder not registered yet, which joins the sources declaring it.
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
                message: expect.stringContaining(`and the source at ${fresh}, so none of them`),
              },
            ],
          });
          // The text view lists each source's error once, among the problems.
          const text = yield* humanTack(fixture, ["source"]);
          expect(text.split("The label source is declared by")).toHaveLength(3);
          // No summary calls the sources healthy while the clash stands.
          const status = (yield* humanTack(fixture, ["status", "--all"])).replaceAll(/\s+/g, " ");
          for (const summary of [text.replaceAll(/\s+/g, " "), status]) {
            expect(summary).toContain("2 label clashes");
            expect(summary).not.toContain("all healthy");
          }
          const listed = decodeEnvelope((yield* hostTack(fixture, ["source"])).stdout).result;
          expect(listed).toMatchObject({
            sources: expect.arrayContaining(
              [world, twin].map((source) =>
                expect.objectContaining({
                  registration: expect.objectContaining({ id: source.id }),
                  labelOrigin: "clashing",
                }),
              ),
            ),
          });
          const doctor = yield* hostTack(fixture, ["doctor"]);
          expect(doctor.exitCode).toBe(1);
          expect(decodeEnvelope(doctor.stdout).diagnostics).toContainEqual(
            expect.objectContaining({
              code: "doctor-check-failed",
              details: { check: "sources" },
              message,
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
          const registered = expectSuccess(
            yield* hostTack(fixture, ["source", "add", first, "--apply"]),
          );
          expect(registered.applied).toMatchObject({ name: "bundle-y" });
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
});

it.layer(LiveTestLayer)("the label of a built-in source", (test) => {
  test.effect(
    "is held by it: source add refuses a source named tack, with or without state or --config",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const parent = path.dirname(fixture.sourceDirectory);
          const namedTack = yield* seedSource(path.join(parent, "named"), {
            "tack.yaml": declare("tack", "skills: [{path: skills}]"),
            "skills/notes/SKILL.md": bareSkillText("notes"),
          });
          const bare = yield* seedSource(path.join(parent, "bare"), {
            "skills/notes/SKILL.md": bareSkillText("notes"),
          });
          const scaffold = [
            bare,
            "--config",
            JSON.stringify({ version: 1, name: "tack", skills: [{ path: "skills" }] }),
          ];
          const stateless = {
            ...fixture,
            stateDirectory: path.join(path.dirname(fixture.stateDirectory), "no-state"),
          };
          for (const [world, operands] of [
            [fixture, [namedTack]],
            [fixture, [namedTack, "--apply"]],
            [fixture, scaffold],
            [fixture, [...scaffold, "--apply"]],
            [stateless, [namedTack]],
          ] as const) {
            const refused = yield* hostTack(world, ["source", "add", ...operands]);
            expect(refused.exitCode).toBe(2);
            expect(decodeEnvelope(refused.stdout).diagnostics).toMatchObject([
              {
                code: "source-name-taken",
                message: expect.stringMatching(
                  /^The built-in source at .+ already has the label tack, so this source would share it\./,
                ),
              },
            ]);
          }
          expect(yield* fs.exists(path.join(bare, "tack.yaml"))).toBe(false);
          // Its guidance skill's name is taken too, as that of any source present.
          const takesGuidance = yield* seedSource(path.join(parent, "guided"), {
            "tack.yaml": declare("guided", "skills: [{path: skills}]"),
            "skills/tack-guidance-tk/SKILL.md": bareSkillText("tack-guidance-tk"),
          });
          const taken = yield* hostTack(fixture, ["source", "add", takesGuidance]);
          expect(taken.exitCode).toBe(2);
          expect(decodeEnvelope(taken.stdout).diagnostics).toMatchObject([
            { code: "skill-name-reserved" },
          ]);
        }),
      ),
  );

  test.effect(
    "of an extension that is off is free: a source takes it, and switching the extension on is refused with nothing written",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
          expectSuccess(yield* hostTack(fixture, ["extension", "disable", "docs"]));
          const parent = path.dirname(fixture.sourceDirectory);
          const labelled = yield* seedSource(path.join(parent, "labelled"), {
            "tack.yaml": guided("tack-docs"),
            "skills/notes/SKILL.md": bareSkillText("notes"),
          });
          const registration = yield* added(fixture, labelled);
          expect(
            decodeEnvelope(
              (yield* hostTack(fixture, ["pick", "include", "tack-docs:skill:notes", "--user"]))
                .stdout,
            ).classification,
          ).toBe("success");
          const stateFile = path.join(fixture.stateDirectory, "state.json");
          const userSkills = path.join(fixture.homeDirectory, ".claude", "skills");
          const before = {
            state: yield* fs.readFileString(stateFile),
            links: yield* fs.readDirectory(userSkills),
          };
          const refused = yield* hostTack(fixture, ["extension", "enable", "docs"]);
          expect(refused.exitCode).toBe(2);
          expect(decodeEnvelope(refused.stdout)).toMatchObject({
            classification: "invalid-configuration",
            diagnostics: [
              {
                code: "source-name-taken",
                severity: "error",
                message: `The label tack-docs of the built-in source of the docs extension is declared by the source at ${registration.canonicalPath} (registration ${registration.id}) too, so switching docs on would leave none of them with it. Rename \`name\` in the tack.yaml of each, or remove each with \`tack source remove <registration ID>\`, then switch docs on again.`,
              },
            ],
            next: ["tack extension enable docs"],
          });
          expect(yield* fs.readFileString(stateFile)).toBe(before.state);
          expect(yield* fs.readDirectory(userSkills)).toEqual(before.links);
        }),
      ),
  );

  test.effect(
    "of an extension that is off frees its guidance skill's name: a skill takes it, and switching the extension on is refused with nothing written",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
          expectSuccess(yield* hostTack(fixture, ["extension", "disable", "docs"]));
          const vendor = yield* seedSource(
            path.join(path.dirname(fixture.sourceDirectory), "vendor"),
            {
              "tack.yaml": declare("vendor", "skills: [{path: skills}]"),
              "skills/tack-docs-guidance-tk/SKILL.md": bareSkillText("tack-docs-guidance-tk"),
            },
          );
          yield* added(fixture, vendor);
          const stateFile = path.join(fixture.stateDirectory, "state.json");
          const userSkills = path.join(fixture.homeDirectory, ".claude", "skills");
          const before = {
            state: yield* fs.readFileString(stateFile),
            links: yield* fs.readDirectory(userSkills),
          };
          const refused = yield* hostTack(fixture, ["extension", "enable", "docs"]);
          expect(refused.exitCode).toBe(2);
          expect(decodeEnvelope(refused.stdout)).toMatchObject({
            classification: "invalid-configuration",
            diagnostics: [
              {
                code: "skill-name-reserved",
                message: expect.stringContaining(
                  "The skill tack-docs-guidance-tk of the source vendor has the name of the skill Tack generates for the guidance of the source tack-docs",
                ),
              },
            ],
          });
          expect(yield* fs.readFileString(stateFile)).toBe(before.state);
          expect(yield* fs.readDirectory(userSkills)).toEqual(before.links);
        }),
      ),
  );
});
