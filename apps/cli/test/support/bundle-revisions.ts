import { Effect, FileSystem, Path } from "effect";
import { bundleSourceLabel } from "../../src/domain/bundles/bundle-registration.ts";
import { decodeState } from "../../src/domain/state/state-codec.ts";
import { expectSuccess } from "./envelope.ts";
import { declare, hookText, seedSource, skillText, write } from "./source-tree.ts";
import { hostTack, withTackWorld, type TackWorld } from "./tack-world.ts";

/** The target of every fixed application here: the whole project `workspace`. */
export const target = (world: TackWorld) => [
  "--project",
  "workspace",
  "--target-root",
  world.primaryRoot,
  "--force",
];

/**
 * Exports the profile `ci` of a source labelled `tools` as the bundle `name`.tar.gz beside the
 * world, with the named skills, and a hook when `hook` is true. With `readOnlyFolder`, each skill has
 * a folder `references` in mode 555 at the export. With `script`, the hook starts the executable
 * `review.sh` of that text beside its file. The source is then forgotten, as on a machine the bundle
 * travels to.
 */
export const exportRevision = Effect.fnUntraced(function* (
  world: TackWorld,
  name: string,
  skills: ReadonlyArray<string>,
  {
    hook = false,
    readOnlyFolder = false,
    script,
  }: { readonly hook?: boolean; readonly readOnlyFolder?: boolean; readonly script?: string } = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const beside = path.dirname(world.sourceDirectory);
  const locked = readOnlyFolder ? skills : [];
  const source = yield* seedSource(path.join(beside, name), {
    "tack.yaml": declare(
      "tools",
      "skills: [{path: skills}]",
      ...(hook ? ["hooks: [{path: hooks}]"] : []),
      ...(script === undefined
        ? []
        : [
            "bundle-support: [{kind: hook, name: review-batches, complete: true, files: [], prerequisites: []}]",
          ]),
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
    ...Object.fromEntries(
      locked.map((skill) => [`skills/${skill}/references/notes.md`, "# Notes\n"]),
    ),
    ...(hook
      ? {
          "hooks/review-batches.json": hookText(
            script === undefined ? "tack-review" : "${TACK_HOOK_DIR}/review.sh",
          ),
        }
      : {}),
    ...(script === undefined ? {} : { "hooks/review.sh": script }),
  });
  if (script !== undefined) yield* fs.chmod(path.join(source, "hooks", "review.sh"), 0o755);
  /** Sets the mode of each `references` folder; the test can remove its files only in mode 755. */
  const setMode = (mode: number) =>
    Effect.forEach(locked, (skill) =>
      fs.chmod(path.join(source, "skills", skill, "references"), mode),
    );
  const file = path.join(beside, `${name}.tar.gz`);
  expectSuccess(yield* hostTack(world, ["source", "add", source, "--apply"]));
  yield* setMode(0o555);
  const exported = yield* hostTack(world, ["bundle", "export", "tools:ci", file, "--apply"]);
  yield* setMode(0o755);
  expectSuccess(exported);
  expectSuccess(yield* hostTack(world, ["source", "remove", "tools", "--apply"]));
  return file;
});

/** The state document of the world, decoded. */
export const readDocument = Effect.fnUntraced(function* (world: TackWorld) {
  const fs = yield* FileSystem.FileSystem;
  return yield* decodeState(
    JSON.parse(yield* fs.readFileString(`${world.stateDirectory}/state.json`)),
  );
});

/** What Tack keeps of each bundle revision: the payload folders, and the revisions registered. */
export const revisionsKept = Effect.fnUntraced(function* (world: TackWorld) {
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
export const bundleSource = Effect.fnUntraced(function* (world: TackWorld) {
  const { data } = yield* readDocument(world);
  const [source] = data.sources.flatMap(({ id, bundle }) =>
    bundle === undefined ? [] : [{ id, label: bundleSourceLabel(bundle) }],
  );
  return source ?? { id: "", label: "" };
});

/** Applies a bundle to the project and returns the digest that identifies its revision. */
export const applyBundle = Effect.fnUntraced(function* (world: TackWorld, file: string) {
  expectSuccess(yield* hostTack(world, ["bundle", "apply", file, ...target(world), "--apply"]));
  const { data } = yield* readDocument(world);
  const [application] = data.profileApplications ?? [];
  const source = data.sources.find(({ id }) => id === application?.sourceRegistrationId);
  return source?.bundle?.identity ?? "";
});

/** Replaces the project's bundle by a profile of the world's own source, which removes nothing. */
export const supersedeByProfile = Effect.fnUntraced(function* (world: TackWorld) {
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

/** The world with Claude Code on, and two bundles of `tools:ci`: the second dropped a skill. */
export const withRevisions = <A, E, R>(
  use: (
    world: TackWorld,
    files: { readonly first: string; readonly second: string },
  ) => Effect.Effect<A, E, R>,
  hook = false,
) =>
  withTackWorld((world) =>
    Effect.gen(function* () {
      expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
      const first = yield* exportRevision(world, "first", ["keep", "target"], { hook });
      const second = yield* exportRevision(world, "second", ["keep"]);
      return yield* use(world, { first, second });
    }),
  );

/** The folder of the payload of the bundle revision `identity`. */
export const payloadOf = (world: TackWorld, identity: string) =>
  `${world.stateDirectory}/bundles/${identity}`;
