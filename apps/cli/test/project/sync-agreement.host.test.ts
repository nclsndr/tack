import { expectSuccess, decodeEnvelope } from "#test/support/envelope.ts";
import { hintsIn } from "#test/support/hints.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, hookText, seedSource } from "#test/support/source-tree.ts";
import { mutateStateFixture } from "#test/support/state-fixture.ts";
import {
  flat,
  generatedSkillFolder,
  hostTack,
  humanTack,
  withTackWorld,
  worldGuidanceSkillName,
  type TackWorld,
} from "#test/support/tack-world.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";

/** Gives the world's source a docs folder and a default hook beside its skill, and syncs them all. */
const deliverEveryPart = Effect.fnUntraced(function* (world: TackWorld) {
  yield* seedSource(world.sourceDirectory, {
    "tack.yaml": declare(
      "source",
      "guidance:",
      "  - when: Before you edit any skill of this source.",
      "    body: Branch first.",
      "skills: [{path: skills}]",
      "hooks: [{path: hooks}]",
      "docs: [{name: handbook, path: knowledge}]",
    ),
    "knowledge/start.md": "# Start\n",
    "hooks/hello.json": hookText("echo hello", {
      metadata: { tack: "version: 1\nactivation: default\n" },
    }),
  });
  for (const args of [
    ["adapter", "enable", "claude", "--apply"],
    ["docs", "attach", "source:handbook", "--project", "workspace"],
    ["sync", "--project", "workspace", "--apply"],
  ])
    expectSuccess(yield* hostTack(world, args));
});

/** Makes the one named part of the world's synced project differ from what a sync would leave. */
const unsettle = {
  nothing: () => Effect.void,
  link: (world: TackWorld) =>
    FileSystem.FileSystem.use((fs) => fs.remove(`${world.primaryRoot}/.claude/skills/valid`)),
  "docs mount": (world: TackWorld) =>
    FileSystem.FileSystem.use((fs) => fs.remove(`${world.primaryRoot}/.tack/docs/source/handbook`)),
  "hook entry": (world: TackWorld) =>
    seedSource(world.sourceDirectory, {
      "hooks/hello.json": hookText("echo bye", {
        metadata: { tack: "version: 1\nactivation: default\n" },
      }),
    }),
  "generated skill": (world: TackWorld) =>
    FileSystem.FileSystem.use((fs) =>
      fs.writeFileString(
        `${generatedSkillFolder(world, worldGuidanceSkillName, "workspace")}/SKILL.md`,
        "stale",
      ),
    ),
  // A sync neither owes nor settles a removal, so there is nothing for an `--apply` to do.
  "owed docs removal": (world: TackWorld) =>
    mutateStateFixture(world.options, (state) => ({
      ...state,
      data: {
        ...state.data,
        links: state.data.links.map((record) =>
          record.delivery._tag === "mount"
            ? { ...record, removal: { cause: "clean" as const } }
            : record,
        ),
      },
    })),
};

it.layer(LiveTestLayer)("what a project preview and a sync preview call a change", (test) => {
  test.effect.each<{ readonly part: keyof typeof unsettle; readonly changes: number }>([
    { part: "nothing", changes: 0 },
    { part: "link", changes: 1 },
    { part: "docs mount", changes: 1 },
    { part: "hook entry", changes: 1 },
    { part: "generated skill", changes: 1 },
    { part: "owed docs removal", changes: 0 },
  ])("count $changes while only this is pending: $part", ({ part, changes }) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        yield* deliverEveryPart(world);
        yield* unsettle[part](world);

        const sync = yield* humanTack(world, ["sync", "--project", "workspace"]);
        expect(flat(sync)).toContain(
          changes === 0 ? "No change is planned." : `${changes} change planned.`,
        );
        const named = (command: string) => (changes === 0 ? [] : [`${command} --apply`]);
        expect(hintsIn(sync)).toEqual(named("tack sync --project workspace"));
        for (const command of [
          ["project", "add", "workspace"],
          ["project", "rename", "workspace", "workspace"],
        ])
          expect(decodeEnvelope((yield* hostTack(world, command)).stdout).next).toEqual(
            named(`tack ${command.join(" ")}`),
          );
      }),
    ),
  );

  test.effect("a sync that only makes a docs link says that it applied it", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        yield* deliverEveryPart(world);
        yield* unsettle["docs mount"](world);
        const applied = flat(
          yield* humanTack(world, ["sync", "--project", "workspace", "--apply"]),
        );
        expect(applied).toContain("No link changed; 1 other change applied.");
        expect(applied).toContain("Applied: 1 docs link created.");
        expect(applied).not.toContain("Nothing was applied");
      }),
    ),
  );

  test.effect("a docs link that sync cannot make needs attention, in its preview and after", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const folder = `${world.primaryRoot}/.tack/docs/source`;
        const sync = ["sync", "--project", "workspace"];
        yield* deliverEveryPart(world);
        yield* unsettle["docs mount"](world);

        yield* fs.chmod(folder, 0o555);
        const failed = flat(yield* humanTack(world, [...sync, "--apply"]));
        yield* fs.chmod(folder, 0o755);
        expect(failed).toContain("Nothing was applied; 1 item needs attention.");

        yield* fs.writeFileString(`${folder}/handbook`, "mine");
        const blocked = flat(yield* humanTack(world, sync));
        expect(blocked).toContain("No change is planned. 1 item needs attention.");
      }),
    ),
  );
});
