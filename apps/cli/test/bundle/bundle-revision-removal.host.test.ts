import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { bundleSourceLabel } from "../../src/domain/bundles/bundle-registration.ts";
import { decodeState } from "../../src/domain/state/state-codec.ts";
import { resetTack } from "../../src/features/removal/selected-removal.ts";
import { decodeEnvelope, expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { faultyFileSystem, platformTestError } from "#test/support/faults.ts";
import { LiveTestLayer, provideTestFileSystem } from "#test/support/live-test-layer.ts";
import { declare, hookText, seedSource, skillText, write } from "#test/support/source-tree.ts";
import {
  flat,
  hostTack,
  humanTack,
  withTackWorld,
  type TackWorld,
} from "#test/support/tack-world.ts";

/** The target of every fixed application here: the whole project `workspace`. */
const target = (world: TackWorld) => [
  "--project",
  "workspace",
  "--target-root",
  world.primaryRoot,
  "--force",
];

/**
 * Exports the profile `ci` of a source labelled `tools` as the bundle `name`.tar.gz beside the
 * world, with the named skills, and a hook when `hook` is true. The source is then forgotten, as on
 * a machine the bundle travels to.
 */
const exportRevision = Effect.fnUntraced(function* (
  world: TackWorld,
  name: string,
  skills: ReadonlyArray<string>,
  hook = false,
) {
  const path = yield* Path.Path;
  const beside = path.dirname(world.sourceDirectory);
  const source = yield* seedSource(path.join(beside, name), {
    "tack.yaml": declare(
      "tools",
      "skills: [{path: skills}]",
      ...(hook ? ["hooks: [{path: hooks}]"] : []),
      "profiles: [{name: ci, path: ci.yaml}]",
    ),
    "ci.yaml": `version: 1\nname: ci\nmembers: [${[
      ...skills.map((skill) => `tools:skill:${skill}`),
      ...(hook ? ["tools:hook:review-batches"] : []),
    ].join(", ")}]\n`,
    ...Object.fromEntries(
      skills.map((skill) => [
        `skills/${skill}/SKILL.md`,
        skillText(skill, { tack: ["activation: opt-in"] }),
      ]),
    ),
    ...(hook ? { "hooks/review-batches.json": hookText("tack-review") } : {}),
  });
  const file = path.join(beside, `${name}.tar.gz`);
  expectSuccess(yield* hostTack(world, ["source", "add", source, "--apply"]));
  expectSuccess(yield* hostTack(world, ["bundle", "export", "tools:ci", file, "--apply"]));
  expectSuccess(yield* hostTack(world, ["source", "remove", "tools", "--apply"]));
  return file;
});

const readDocument = Effect.fnUntraced(function* (world: TackWorld) {
  const fs = yield* FileSystem.FileSystem;
  return yield* decodeState(
    JSON.parse(yield* fs.readFileString(`${world.stateDirectory}/state.json`)),
  );
});

/** What Tack keeps of each bundle revision: the payload folders, and the revisions registered. */
const revisionsKept = Effect.fnUntraced(function* (world: TackWorld) {
  const fs = yield* FileSystem.FileSystem;
  const bundles = `${world.stateDirectory}/bundles`;
  const { data } = yield* readDocument(world);
  return {
    payloads: (yield* fs.exists(bundles)) ? (yield* fs.readDirectory(bundles)).toSorted() : [],
    registered: data.sources.flatMap(({ bundle }) =>
      bundle === undefined ? [] : [bundle.identity],
    ),
  };
});

/** The registration ID and the label of the one source of the bundle revision registered first. */
const bundleSource = Effect.fnUntraced(function* (world: TackWorld) {
  const { data } = yield* readDocument(world);
  const [source] = data.sources.flatMap(({ id, bundle }) =>
    bundle === undefined ? [] : [{ id, label: bundleSourceLabel(bundle) }],
  );
  return source ?? { id: "", label: "" };
});

/** Applies a bundle to the project and returns the digest that identifies its revision. */
const applyBundle = Effect.fnUntraced(function* (world: TackWorld, file: string) {
  expectSuccess(yield* hostTack(world, ["bundle", "apply", file, ...target(world), "--apply"]));
  const { data } = yield* readDocument(world);
  const [application] = data.profileApplications ?? [];
  const source = data.sources.find(({ id }) => id === application?.sourceRegistrationId);
  return source?.bundle?.identity ?? "";
});

/** The world with Claude Code on, and two bundles of `tools:ci`: the second dropped a skill. */
const withRevisions = <A, E, R>(
  use: (
    world: TackWorld,
    files: { readonly first: string; readonly second: string },
  ) => Effect.Effect<A, E, R>,
  hook = false,
) =>
  withTackWorld((world) =>
    Effect.gen(function* () {
      expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
      const first = yield* exportRevision(world, "first", ["keep", "target"], hook);
      const second = yield* exportRevision(world, "second", ["keep"]);
      return yield* use(world, { first, second });
    }),
  );

const payloadOf = (world: TackWorld, identity: string) =>
  `${world.stateDirectory}/bundles/${identity}`;

/** Replaces the project's bundle by a profile of the world's own source, which removes nothing. */
const supersedeByProfile = Effect.fnUntraced(function* (world: TackWorld) {
  yield* write(
    `${world.sourceDirectory}/tack.yaml`,
    declare("source", "skills: [{path: skills}]", "profiles: [{name: own, path: own.yaml}]"),
  );
  yield* write(
    `${world.sourceDirectory}/own.yaml`,
    "version: 1\nname: own\nmembers: [source:skill:valid]\n",
  );
  expectSuccess(
    yield* hostTack(world, ["profile", "apply", "source:own", ...target(world), "--apply"]),
  );
});

it.layer(LiveTestLayer)("a bundle revision nothing refers to", (test) => {
  test.effect("goes with the bundle apply that supersedes it, after the preview names it", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const superseded = yield* applyBundle(world, first);
        const command = ["bundle", "apply", second, ...target(world)];
        const preview = expectSuccess(yield* hostTack(world, command));
        const removed = {
          identity: superseded,
          path: payloadOf(world, superseded),
          sources: [{ label: expect.stringMatching(/^bundle-[0-9a-z]+$/u) }],
          excludes: [],
        };
        expect(preview.plan).toMatchObject({ bundleRevisions: { removed: [removed], kept: [] } });
        expect((yield* revisionsKept(world)).payloads).toEqual([superseded]);
        const text = flat(yield* humanTack(world, command));
        expect(text).toContain("Bundle revisions − remove");
        expect(text).toContain("nothing refers to it any more frees the label bundle-");

        const run = expectSuccess(yield* hostTack(world, [...command, "--apply"]));
        expect(run.applied).toMatchObject({
          bundleRevisions: [{ _tag: "removed", identity: superseded }],
        });
        const kept = yield* revisionsKept(world);
        expect(kept.payloads).toHaveLength(1);
        expect(kept.payloads).not.toContain(superseded);
        expect(kept.registered).toEqual(kept.payloads);
        for (const check of [["status", "--all"], ["doctor"], ["source"]])
          expectSuccess(yield* hostTack(world, check));
        // The label is free, and the name the superseded revision alone held is too.
        const other = yield* seedSource(`${world.sourceDirectory}-other`, {
          "tack.yaml": declare("other", "skills: [{path: skills}]"),
          "skills/target/SKILL.md": skillText("target"),
        });
        expectSuccess(yield* hostTack(world, ["source", "add", other, "--apply"]));
      }),
    ),
  );

  test.effect("goes with a state reset, so the same bundle applies again", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        const preview = expectSuccess(yield* hostTack(world, ["state", "reset"]));
        expect(preview.plan).toMatchObject({
          bundleRevisions: { removed: [{ identity, path: payloadOf(world, identity) }] },
        });
        expect(flat(yield* humanTack(world, ["state", "reset"]))).toContain(
          "1 bundle revision to remove",
        );
        expectSuccess(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(yield* fs.exists(`${world.stateDirectory}/bundles`)).toBe(false);
        expect(yield* fs.exists(`${world.stateDirectory}/state.json`)).toBe(false);

        expectSuccess(yield* hostTack(world, ["state", "init"]));
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
        expectSuccess(
          yield* hostTack(world, [
            "project",
            "add",
            "workspace",
            "--repository-cwd",
            world.primaryRoot,
            "--apply",
          ]),
        );
        expect(yield* applyBundle(world, first)).toBe(identity);
      }),
    ),
  );

  test.effect("goes with a project remove", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const identity = yield* applyBundle(world, first);
        const command = ["project", "remove", "workspace"];
        expect(expectSuccess(yield* hostTack(world, command)).plan).toMatchObject({
          removal: { bundleRevisions: { removed: [{ identity }], kept: [] } },
        });
        expect(flat(yield* humanTack(world, command))).toContain("1 bundle revision to remove");
        const run = expectSuccess(yield* hostTack(world, [...command, "--apply"]));
        expect(run.applied).toMatchObject({
          removal: { bundleRevisions: [{ _tag: "removed", identity }] },
        });
        expect(yield* revisionsKept(world)).toEqual({ payloads: [], registered: [] });
      }),
    ),
  );

  test.effect("goes when its files are damaged, which ends the failure of other commands", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const damaged = yield* applyBundle(world, first);
        yield* supersedeByProfile(world);
        expect((yield* revisionsKept(world)).registered).toEqual([damaged]);
        yield* fs.remove(payloadOf(world, damaged), { recursive: true });
        expect((yield* hostTack(world, ["status", "--all"])).exitCode).toBe(1);

        yield* applyBundle(world, second);
        expect((yield* revisionsKept(world)).registered).not.toContain(damaged);
        for (const check of [["status", "--all"], ["doctor"], ["sync", "--all"]])
          expectSuccess(yield* hostTack(world, check));
      }),
    ),
  );

  test.effect("goes though the later revision writes the same hook entry", () =>
    withRevisions(
      (world, { first }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const hooked = yield* exportRevision(world, "hooked", ["keep"], true);
          const superseded = yield* applyBundle(world, first);
          const later = yield* applyBundle(world, hooked);
          expect((yield* revisionsKept(world)).payloads).toEqual([later]);
          expect(later).not.toBe(superseded);
          const settings = JSON.parse(
            yield* fs.readFileString(`${world.primaryRoot}/.claude/settings.local.json`),
          ) as unknown;
          expect(settings).toEqual({
            hooks: {
              UserPromptSubmit: [{ hooks: [{ type: "command", command: "tack-review" }] }],
            },
          });
        }),
      true,
    ),
  );

  test.effect("takes its excludes with it and names them in the preview", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        yield* applyBundle(world, first);
        const { id } = yield* bundleSource(world);
        expectSuccess(yield* hostTack(world, ["pick", "exclude", `${id}:skill:target`, "--user"]));
        const command = ["bundle", "apply", second, ...target(world)];
        expect(expectSuccess(yield* hostTack(world, command)).plan).toMatchObject({
          bundleRevisions: {
            removed: [{ excludes: [{ address: { name: "target" }, namespace: { _tag: "user" } }] }],
          },
        });
        expect(flat(yield* humanTack(world, command))).toContain(
          "its exclude goes too: skill target in the user namespace",
        );
        expectSuccess(yield* hostTack(world, [...command, "--apply"]));
        expect((yield* readDocument(world)).data.userChoices).toEqual([]);
      }),
    ),
  );

  test.effect("goes whole when its folders are read-only", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const superseded = yield* applyBundle(world, first);
        yield* supersedeByProfile(world);
        const folder = `${payloadOf(world, superseded)}/sources/source-0/skills`;
        yield* fs.chmod(folder, 0o555);
        yield* applyBundle(world, second);
        expect((yield* revisionsKept(world)).payloads).not.toContain(superseded);
      }),
    ),
  );
});

it.layer(LiveTestLayer)("a superseded bundle revision that something refers to", (test) => {
  test.effect("stays for the link of a destination Tack could not change, until it settles", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const superseded = yield* applyBundle(world, first);
        const link = `${world.primaryRoot}/.claude/skills/target`;
        yield* fs.remove(link);
        yield* write(`${link}/SKILL.md`, skillText("target"));
        const remove = ["project", "remove", "workspace"];
        const preview = expectPartial(yield* hostTack(world, remove));
        expect(preview.plan).toMatchObject({
          removal: {
            bundleRevisions: {
              removed: [],
              kept: [
                {
                  identity: superseded,
                  uses: expect.arrayContaining([
                    { _tag: "pending-removal", destinationPath: link },
                  ]),
                },
              ],
            },
          },
        });
        expect(flat(yield* humanTack(world, remove))).toContain(
          "stays for the removal Tack still owes at",
        );
        expectPartial(yield* hostTack(world, [...remove, "--apply"]));
        expect((yield* revisionsKept(world)).payloads).toEqual([superseded]);

        // The retry that finishes the project's removal finishes this one too.
        yield* fs.remove(link, { recursive: true });
        expectSuccess(
          yield* hostTack(world, [
            "state",
            "clean",
            "--pending",
            "--project",
            "workspace",
            "--apply",
          ]),
        );
        expect(yield* revisionsKept(world)).toEqual({ payloads: [], registered: [] });
        yield* applyOnNewProject(world, second);
      }),
    ),
  );

  test.effect("outlives a reset that still owes the removal of its link, until a retry", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        const link = `${world.primaryRoot}/.claude/skills/target`;
        yield* fs.remove(link);
        yield* write(`${link}/SKILL.md`, skillText("target"));
        const run = expectPartial(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(run.plan).toMatchObject({
          bundleRevisions: {
            removed: [],
            kept: [{ identity, uses: [{ _tag: "pending-removal", destinationPath: link }] }],
          },
        });
        const { data } = yield* readDocument(world);
        expect(data.projects).toEqual([]);
        expect(yield* revisionsKept(world)).toEqual({
          payloads: [identity],
          registered: [identity],
        });

        yield* fs.remove(link, { recursive: true });
        const retry = expectSuccess(
          yield* hostTack(world, ["state", "clean", "--pending", "--all", "--apply"]),
        );
        expect(retry.applied).toMatchObject({ bundleRevisions: [{ _tag: "removed", identity }] });
        expect(yield* fs.exists(payloadOf(world, identity))).toBe(false);
      }),
    ),
  );

  test.effect("stays for the hook entries a removed project leaves running", () =>
    withRevisions(
      (world, { first }) =>
        Effect.gen(function* () {
          const identity = yield* applyBundle(world, first);
          const remove = ["project", "remove", "workspace"];
          const preview = expectSuccess(yield* hostTack(world, remove));
          const settingsPath = `${world.primaryRoot}/.claude/settings.local.json`;
          expect(preview.plan).toMatchObject({
            removal: {
              bundleRevisions: {
                removed: [],
                kept: [
                  {
                    identity,
                    uses: [{ _tag: "hook-entry", hook: "review-batches", settingsPath }],
                  },
                ],
              },
            },
          });
          expect(flat(yield* humanTack(world, remove))).toContain(
            "stays for the entry of the hook review-batches in",
          );
          expectSuccess(yield* hostTack(world, [...remove, "--apply"]));
          expect((yield* revisionsKept(world)).payloads).toEqual([identity]);
          // The reset takes the entries out first, and then the revision.
          expectSuccess(yield* hostTack(world, ["state", "reset", "--apply"]));
          const fs = yield* FileSystem.FileSystem;
          expect(yield* fs.exists(payloadOf(world, identity))).toBe(false);
        }),
      true,
    ),
  );

  test.effect("stays for a pick of another target, and the preview names the pick", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const superseded = yield* applyBundle(world, first);
        const { id } = yield* bundleSource(world);
        expectSuccess(yield* hostTack(world, ["pick", "include", `${id}:skill:target`, "--user"]));
        const command = ["bundle", "apply", second, ...target(world)];
        expect(expectSuccess(yield* hostTack(world, command)).plan).toMatchObject({
          bundleRevisions: {
            removed: [],
            kept: [
              {
                identity: superseded,
                uses: [
                  { _tag: "include", kind: "skill", name: "target", namespace: { _tag: "user" } },
                ],
              },
            ],
          },
        });
        expect(flat(yield* humanTack(world, command))).toContain(
          "stays for the pick of skill target in the user namespace",
        );
        expectSuccess(yield* hostTack(world, [...command, "--apply"]));
        expect((yield* revisionsKept(world)).payloads).toContain(superseded);
      }),
    ),
  );

  test.effect("stays registered when its payload is behind a link, and the run is partial", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const superseded = yield* applyBundle(world, first);
        yield* supersedeByProfile(world);
        const elsewhere = `${world.stateDirectory}-elsewhere`;
        yield* fs.rename(payloadOf(world, superseded), elsewhere);
        yield* fs.symlink(elsewhere, payloadOf(world, superseded));
        const command = ["bundle", "apply", second, ...target(world), "--apply"];
        const run = expectPartial(yield* hostTack(world, command));
        expect(run.diagnostics).toEqual([
          expect.objectContaining({
            code: "bundle-revision-left",
            message: expect.stringContaining(payloadOf(world, superseded)),
          }),
        ]);
        expect(yield* fs.exists(`${elsewhere}/manifest.json`)).toBe(true);
        expect((yield* revisionsKept(world)).registered).toContain(superseded);

        const reset = expectPartial(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(reset.diagnostics).toMatchObject([{ code: "bundle-revision-left" }]);
        expect((yield* revisionsKept(world)).registered).toEqual([superseded]);
        yield* fs.remove(payloadOf(world, superseded));
        expect(flat(yield* humanTack(world, ["state", "reset", "--apply"]))).toContain(
          "Tack state deleted",
        );
      }),
    ),
  );
});

const decodeRevisions = Schema.decodeUnknownSync(
  Schema.Struct({
    bundleRevisions: Schema.optionalKey(Schema.Unknown),
    removal: Schema.optionalKey(Schema.Struct({ bundleRevisions: Schema.Unknown })),
  }),
);

/** What a plan or an application says of the bundle revisions, at its top or in its removal. */
const revisionsIn = (payload: unknown) => {
  const { bundleRevisions, removal } = decodeRevisions(payload);
  return bundleRevisions ?? removal?.bundleRevisions;
};

it.layer(LiveTestLayer)("what a preview says of the bundle revisions", (test) => {
  test.effect.each([
    [
      "bundle apply",
      (world: TackWorld, file: string) => ["bundle", "apply", file, ...target(world)],
    ],
    ["project remove", () => ["project", "remove", "workspace"]],
    ["state reset", () => ["state", "reset"]],
    ["state clean --pending", () => ["state", "clean", "--pending", "--all"]],
  ] as const)("is what %s does", ([, commandOf]) =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const unused = yield* applyBundle(world, first);
        yield* supersedeByProfile(world);
        const command = commandOf(world, second);
        const preview = expectSuccess(yield* hostTack(world, command));
        const run = expectSuccess(yield* hostTack(world, [...command, "--apply"]));
        const path = payloadOf(world, unused);
        expect(revisionsIn(preview.plan)).toMatchObject({ removed: [{ identity: unused, path }] });
        expect(revisionsIn(run.plan)).toEqual(revisionsIn(preview.plan));
        expect(revisionsIn(run.applied)).toEqual([{ _tag: "removed", identity: unused, path }]);
      }),
    ),
  );
});

it.layer(LiveTestLayer)("a removal that stopped between a payload and its record", (test) => {
  test.effect("lets the same bundle apply again, under the same registrations", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        const { id } = yield* bundleSource(world);
        yield* supersedeByProfile(world);
        yield* fs.remove(payloadOf(world, identity), { recursive: true });
        expect(yield* applyBundle(world, first)).toBe(identity);
        expect((yield* bundleSource(world)).id).toBe(id);
        expect(yield* fs.exists(`${payloadOf(world, identity)}/manifest.json`)).toBe(true);
        expectSuccess(yield* hostTack(world, ["status", "--all"]));
      }),
    ),
  );

  test.effect.each([
    ["a skill file", "sources/source-0/skills/keep/SKILL.md"],
    ["the manifest", "manifest.json"],
    ["every source", "sources"],
  ] as const)("writes a partly deleted payload again, without %s", ([, lost]) =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        const { id } = yield* bundleSource(world);
        yield* supersedeByProfile(world);
        const payload = payloadOf(world, identity);
        yield* fs.remove(`${payload}/${lost}`, { recursive: true });
        const command = ["bundle", "apply", first, ...target(world)];
        expect(flat(yield* humanTack(world, command))).toContain(
          "are damaged and nothing refers to them: Tack removes that folder and writes it again from the archive.",
        );
        expect(yield* fs.exists(`${payload}/${lost}`)).toBe(false);
        expect(yield* applyBundle(world, first)).toBe(identity);
        expect((yield* bundleSource(world)).id).toBe(id);
        expect(yield* fs.exists(`${payload}/${lost}`)).toBe(true);
        for (const check of [["status", "--all"], ["sync", "--all"], ["doctor"]])
          expectSuccess(yield* hostTack(world, check));
      }),
    ),
  );

  test.effect("goes back to the bundle whose removal a read-only folder stopped", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        const bundles = `${world.stateDirectory}/bundles`;
        yield* fs.chmod(bundles, 0o555);
        expectPartial(yield* hostTack(world, ["project", "remove", "workspace", "--apply"]));
        yield* fs.chmod(bundles, 0o755);
        // How much a stopped removal deletes first depends on the platform; here, the sources.
        yield* fs.remove(`${payloadOf(world, identity)}/sources`, { recursive: true, force: true });
        yield* hostTack(world, [
          "project",
          "add",
          "workspace",
          "--repository-cwd",
          world.primaryRoot,
          "--apply",
        ]);
        expect(yield* applyBundle(world, first)).toBe(identity);
        expectSuccess(yield* hostTack(world, ["status", "--all"]));
      }),
    ),
  );

  test.effect("is refused while something still refers to a partly deleted payload", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const payload = payloadOf(world, yield* applyBundle(world, first));
        const lost = `${payload}/sources/source-0/skills/keep/SKILL.md`;
        yield* fs.remove(lost);
        const run = yield* hostTack(world, ["bundle", "apply", first, ...target(world), "--apply"]);
        expect(run.exitCode).toBe(1);
        expect(yield* fs.exists(lost)).toBe(false);
      }),
    ),
  );

  test.effect("names the archive when a profile of a removed revision is applied", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        yield* applyBundle(world, first);
        const { label } = yield* bundleSource(world);
        yield* applyBundle(world, second);
        const run = yield* humanTack(world, ["profile", "apply", `${label}:ci`, ...target(world)]);
        expect(flat(run)).toContain("apply its archive with `tack bundle apply FILE --force`");
      }),
    ),
  );

  test.effect("is refused while something still refers to the lost payload", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        yield* fs.remove(payloadOf(world, identity), { recursive: true });
        const run = yield* hostTack(world, ["bundle", "apply", first, ...target(world), "--apply"]);
        expect(run.exitCode).toBe(1);
        expect(yield* fs.exists(payloadOf(world, identity))).toBe(false);
      }),
    ),
  );
});

it.layer(LiveTestLayer)("a payload no registration names", (test) => {
  test.effect("is refused by its bundle, which names both ways out", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        const payload = payloadOf(world, identity);
        const moved = `${world.stateDirectory}-payload`;
        yield* fs.rename(payload, moved);
        expectSuccess(yield* hostTack(world, ["project", "remove", "workspace", "--apply"]));
        yield* fs.makeDirectory(`${world.stateDirectory}/bundles`, { recursive: true });
        yield* fs.rename(moved, payload);
        expectSuccess(
          yield* hostTack(world, [
            "project",
            "add",
            "workspace",
            "--repository-cwd",
            world.primaryRoot,
            "--apply",
          ]),
        );
        const text = flat(yield* humanTack(world, ["bundle", "apply", first, ...target(world)]));
        expect(text).toContain("Delete that folder, or run `tack state reset --apply`");
        yield* fs.remove(payload, { recursive: true });
        expect(yield* applyBundle(world, first)).toBe(identity);
      }),
    ),
  );

  test.effect("goes with a reset, read-only folders included", () =>
    withRevisions((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // An interrupted apply, or the reset of an earlier release, leaves such a payload.
        const orphan = `${world.stateDirectory}/bundles/${"0".repeat(64)}`;
        yield* write(`${orphan}/sources/source-0/skills/keep/SKILL.md`, skillText("keep"));
        yield* fs.chmod(`${orphan}/sources/source-0/skills/keep`, 0o555);
        yield* fs.symlink(world.sourceDirectory, `${orphan}/link`);
        expectSuccess(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(yield* fs.exists(`${world.stateDirectory}/bundles`)).toBe(false);
        expect(yield* fs.exists(`${world.stateDirectory}/state.json`)).toBe(false);
        // What a link in it leads to is not Tack's.
        expect(yield* fs.exists(`${world.sourceDirectory}/tack.yaml`)).toBe(true);
      }),
    ),
  );

  test.effect("stops the reset that cannot remove it, which keeps the state", () =>
    withRevisions((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const bundles = `${world.stateDirectory}/bundles`;
        yield* write(`${bundles}/${"0".repeat(64)}/manifest.json`, "{}");
        const stopped = yield* provideTestFileSystem(
          Effect.flip(resetTack(world.options, { apply: true })),
          yield* faultyFileSystem({
            remove: (path) => (path === bundles ? platformTestError("remove") : undefined),
          }),
        );
        expect(stopped).toMatchObject({
          _tag: "StateStorageError",
          message: expect.stringContaining("Tack could not remove its bundle payloads at"),
          operation: "delete bundle payloads",
        });
        expect(yield* fs.exists(`${world.stateDirectory}/state.json`)).toBe(true);
      }),
    ),
  );

  test.effect("is left when a link stands in place of the payloads folder", () =>
    withRevisions((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const elsewhere = `${world.stateDirectory}-elsewhere`;
        yield* write(`${elsewhere}/kept.txt`, "theirs");
        yield* fs.symlink(elsewhere, `${world.stateDirectory}/bundles`);
        expectSuccess(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(yield* fs.exists(`${elsewhere}/kept.txt`)).toBe(true);
        expect(yield* fs.exists(`${world.stateDirectory}/bundles`)).toBe(false);
      }),
    ),
  );
});

it.layer(LiveTestLayer)("a run that does not go as its plan said", (test) => {
  test.effect("keeps the revision of a link Tack could not remove, until a retry", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        const link = `${world.primaryRoot}/.claude/skills/target`;
        const fault = (path: string) => (path === link ? platformTestError("remove") : undefined);
        const run = yield* provideTestFileSystem(
          resetTack(world.options, { apply: true }),
          yield* faultyFileSystem({ remove: fault, rename: fault }),
        );
        expect(run.plan.bundleRevisions?.removed).toMatchObject([{ identity }]);
        expect(run.applied?.bundleRevisions).toMatchObject([{ _tag: "kept", identity }]);
        expect(yield* revisionsKept(world)).toEqual({
          payloads: [identity],
          registered: [identity],
        });
        expectSuccess(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(yield* fs.exists(payloadOf(world, identity))).toBe(false);
      }),
    ),
  );

  test.effect("removes a revision whose dropped link was already deleted by hand", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* applyBundle(world, first);
        yield* fs.remove(`${world.primaryRoot}/.claude/skills/target`);
        const applied = yield* applyBundle(world, second);
        expect(yield* revisionsKept(world)).toEqual({ payloads: [applied], registered: [applied] });
      }),
    ),
  );

  test.effect(
    "keeps the revision of a link that a folder made by hand replaced, and the preview says so",
    () =>
      withRevisions((world, { first, second }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const identity = yield* applyBundle(world, first);
          const link = `${world.primaryRoot}/.claude/skills/keep`;
          yield* fs.remove(link);
          yield* write(`${link}/SKILL.md`, skillText("keep"));
          const command = ["bundle", "apply", second, ...target(world)];
          const kept = [{ identity, uses: [{ _tag: "link", destinationPath: link }] }];
          const preview = decodeEnvelope((yield* hostTack(world, command)).stdout);
          expect(preview.plan).toMatchObject({ bundleRevisions: { removed: [], kept } });
          expectPartial(yield* hostTack(world, [...command, "--apply"]));
          expect((yield* revisionsKept(world)).payloads).toContain(identity);
          expect(yield* fs.exists(`${link}/SKILL.md`)).toBe(true);
        }),
      ),
  );
});

it.layer(LiveTestLayer)("a payload Tack cannot remove", (test) => {
  test.effect("keeps its registration, so the next project remove or reset finishes it", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, first);
        const bundles = `${world.stateDirectory}/bundles`;
        yield* fs.chmod(bundles, 0o555);
        const run = expectPartial(
          yield* hostTack(world, ["project", "remove", "workspace", "--apply"]),
        );
        yield* fs.chmod(bundles, 0o755);
        expect(run.diagnostics).toMatchObject([
          {
            code: "bundle-revision-left",
            message: `Tack could not remove the bundle revision at ${payloadOf(world, identity)}: permission is denied. It stays registered, and the next \`tack bundle apply\`, \`tack project remove\`, \`tack state reset\` or \`tack state clean --pending\` tries again.`,
          },
        ]);
        expect((yield* revisionsKept(world)).registered).toEqual([identity]);
        expectSuccess(yield* hostTack(world, ["state", "reset", "--apply"]));
        expect(yield* fs.exists(bundles)).toBe(false);
      }),
    ),
  );
});

/** Registers the project again and applies `file` to it, as after a removal. */
const applyOnNewProject = Effect.fnUntraced(function* (world: TackWorld, file: string) {
  expectSuccess(
    yield* hostTack(world, [
      "project",
      "add",
      "workspace",
      "--repository-cwd",
      world.primaryRoot,
      "--apply",
    ]),
  );
  return yield* applyBundle(world, file);
});

/**
 * One row of the lifecycle sweep per command that writes: whether an applied revision stays with
 * it, and whether a revision nothing refers to, such as one `profile apply` replaced, goes with it.
 */
it.layer(LiveTestLayer)("each command that changes records", (test) => {
  test.effect.each([
    ["sync", ["sync", "--all", "--apply"]],
    ["sync of one source", ["sync", "--all", "--source", "source", "--apply"]],
    ["sync with no adapters", ["sync", "--project", "workspace", "--no-adapters", "--apply"]],
    ["state clean", ["state", "clean", "--all", "--apply"]],
    ["source remove of another source", ["source", "remove", "source", "--apply"]],
    ["adapter disable", ["adapter", "disable", "claude", "--apply"]],
    ["extension disable", ["extension", "disable", "scripts"]],
    ["project refresh", ["project", "refresh", "--project", "workspace", "--apply"]],
    ["project rename", ["project", "rename", "workspace", "renamed", "--apply"]],
  ] as const)("%s leaves an applied revision whole", ([, command]) =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const identity = yield* applyBundle(world, first);
        yield* hostTack(world, command);
        expect(yield* revisionsKept(world)).toEqual({
          payloads: [identity],
          registered: [identity],
        });
      }),
    ),
  );

  test.effect("profile apply, sync and state clean leave one that nothing refers to", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const identity = yield* applyBundle(world, first);
        yield* supersedeByProfile(world);
        for (const command of [["sync"], ["state", "clean"]])
          expectSuccess(yield* hostTack(world, [...command, "--all", "--apply"]));
        expect((yield* revisionsKept(world)).registered).toEqual([identity]);
        // `source remove` refuses it and names what removes it.
        const { id } = yield* bundleSource(world);
        const refused = yield* hostTack(world, ["source", "remove", id, "--apply"]);
        expect(decodeEnvelope(refused.stdout).diagnostics).toMatchObject([
          {
            code: "source-bundle-provided",
            message: expect.stringContaining("`tack project remove`"),
          },
        ]);
        // The next of the commands that remove revisions takes it, whichever target it is for.
        expectSuccess(yield* hostTack(world, ["project", "remove", "workspace", "--apply"]));
        expect(yield* revisionsKept(world)).toEqual({ payloads: [], registered: [] });
      }),
    ),
  );

  test.effect("an enabled profile keeps its revision until it is disabled", () =>
    withRevisions((world, { first, second }) =>
      Effect.gen(function* () {
        const enabled = yield* applyBundle(world, first);
        const { label } = yield* bundleSource(world);
        expectSuccess(yield* hostTack(world, ["profile", "enable", `${label}:ci`, "--user"]));
        const later = yield* applyBundle(world, second);
        expect((yield* revisionsKept(world)).payloads).toEqual([enabled, later].toSorted());
        expectSuccess(yield* hostTack(world, ["profile", "disable", `${label}:ci`, "--user"]));
        expect((yield* revisionsKept(world)).payloads).toEqual([enabled, later].toSorted());
        yield* applyBundle(world, second);
        expect((yield* revisionsKept(world)).payloads).toEqual([later]);
      }),
    ),
  );

  test.effect("project remove leaves the revision only the user still uses", () =>
    withRevisions((world, { first }) =>
      Effect.gen(function* () {
        const identity = yield* applyBundle(world, first);
        yield* supersedeByProfile(world);
        const { label } = yield* bundleSource(world);
        expectSuccess(yield* hostTack(world, ["profile", "enable", `${label}:ci`, "--user"]));
        const run = expectSuccess(
          yield* hostTack(world, ["project", "remove", "workspace", "--apply"]),
        );
        // Nothing of the project refers to it, so the plan has nothing to say about it.
        expect(run.plan).not.toHaveProperty("removal.bundleRevisions");
        expect((yield* revisionsKept(world)).payloads).toEqual([identity]);
      }),
    ),
  );
});
