import { Effect } from "effect";
import { profileFixture } from "./profile-fixture.ts";
import { mutateStateFixture } from "./state-fixture.ts";
import { registerSource } from "../../src/features/sources/source.ts";
import { runBundleExport, inspectBundle } from "../../src/features/profiles/bundle-export.ts";

type ProfileWorld = Effect.Success<typeof profileFixture>;

/** Forgets the registration of the world's source at its folder; its files stay. */
const unregisterOrigin = (world: ProfileWorld) =>
  mutateStateFixture(world.options, (state) => ({
    ...state,
    data: {
      ...state.data,
      sources: state.data.sources.filter(({ canonicalPath }) => canonicalPath !== world.source),
    },
  }));

/**
 * A published content artifact and its isolated source/target world. The source it was exported
 * from is then no longer registered, as on a machine the bundle travels to: names are unique
 * across Tack's state, so `bundle apply` refuses a bundle beside a source that holds its names.
 * `exportAgain` registers that source for one more export of `tools:ci` to `output`, then forgets
 * it again.
 */
export const bundleFixture = Effect.gen(function* () {
  const world = yield* profileFixture;
  const exportTo = Effect.fnUntraced(function* (output: string) {
    const result = yield* runBundleExport(world.options, {
      reference: "tools:ci",
      output,
      apply: true,
    });
    if (result.exported === false) yield* Effect.die(JSON.stringify(result.plan.findings));
    yield* unregisterOrigin(world);
  });
  const file = world.path.join(world.root, "profile.tar.gz");
  yield* exportTo(file);
  const exportAgain = Effect.fnUntraced(function* (output: string) {
    yield* registerSource(world.options, { sourcePath: world.source });
    yield* exportTo(output);
  });
  return { ...world, file, exportAgain, archive: yield* inspectBundle(file) };
});
