import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import {
  generatedSkillAddress,
  generatedSkillRegistrationId,
} from "../../src/domain/generated/generated-skill.ts";
import { harnessLink } from "../../src/domain/links/link-record-schema.ts";
import { readState } from "../../src/services/state-store.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { write } from "#test/support/source-tree.ts";
import {
  mutateStateFixture,
  setupLink,
  targetProject,
  targetUser,
} from "#test/support/state-fixture.ts";
import { generatedSkillFolder, hostTack, withTackWorld } from "#test/support/tack-world.ts";

it.layer(LiveTestLayer)("a sync after an upgrade from the sources map skills", (upgradeIt) => {
  upgradeIt.effect(
    "removes the links, records and folders of tack-sources and tack-user-sources an older Tack made",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          // An older Tack linked one sources map skill per project, and one for the user.
          const old = [
            {
              name: "tack-sources",
              target: targetProject("workspace", fixture.primaryRoot),
              folder: generatedSkillFolder(fixture, "tack-sources", "workspace"),
            },
            {
              name: "tack-user-sources",
              target: targetUser(yield* fs.realPath(fixture.homeDirectory)),
              folder: generatedSkillFolder(fixture, "tack-user-sources"),
            },
          ].map(({ name, target, folder }) => ({
            adapter: "claude" as const,
            address: generatedSkillAddress(name),
            sourceDirectoryPath: folder,
            sourceRegistrationId: generatedSkillRegistrationId,
            target,
          }));
          const links = yield* Effect.forEach(old, setupLink);
          for (const evidence of old)
            yield* write(path.join(evidence.sourceDirectoryPath, "SKILL.md"), "# Sources\n");
          yield* mutateStateFixture(fixture.options, (state) => ({
            ...state,
            data: { ...state.data, links: [...state.data.links, ...old.map(harnessLink)] },
          }));

          for (const link of links) expect(yield* fs.exists(link), link).toBe(true);

          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          for (const link of links) expect(yield* fs.exists(link), link).toBe(false);
          for (const { sourceDirectoryPath } of old)
            expect(yield* fs.exists(sourceDirectoryPath), sourceDirectoryPath).toBe(false);
          const { links: records } = (yield* readState(fixture.options)).data;
          expect(
            records.filter(({ resource }) =>
              ["tack-sources", "tack-user-sources"].includes(resource.name),
            ),
          ).toEqual([]);
        }),
      ),
  );
});
