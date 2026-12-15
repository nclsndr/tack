import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expectPartial, expectSuccess } from "#test/support/envelope.ts";
import { runGit } from "#test/support/git.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, hookText, seedSource, write } from "#test/support/source-tree.ts";
import {
  addHookSource,
  hostTack,
  withTackWorld,
  type TackWorld,
} from "#test/support/tack-world.ts";

/** A matcher group that runs one command, with the handler's other keys. */
const group = (command: string, fields: Readonly<Record<string, number>> = {}) => ({
  hooks: [{ type: "command", command, ...fields }],
});
/** A settings file, or a hook's own value, that holds the groups under `Stop`. */
const stop = (...groups: ReadonlyArray<ReturnType<typeof group>>) => ({ hooks: { Stop: groups } });

/** The text of a hook that runs `command` on `Stop`. */
const stopHook = (command: string) => hookText(command, stop(group(command)));

/**
 * Registers a `team` source of the given hook files, turns on Claude Code, and returns its folder,
 * the user's settings file and the steps of a sequence: each runs Tack for the user.
 */
const userHooks = Effect.fnUntraced(function* (
  world: TackWorld,
  hooks: Readonly<Record<string, string>>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const team = yield* addHookSource(
    world,
    Object.fromEntries(Object.entries(hooks).map(([name, text]) => [`hooks/${name}.json`, text])),
  );
  expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
  const settings = path.join(world.homeDirectory, ".claude", "settings.json");
  return {
    team,
    settings,
    pick: (verb: "include" | "exclude" | "remove", name: string) =>
      hostTack(world, ["pick", verb, `team:hook:${name}`, "--user"]).pipe(
        Effect.map(expectSuccess),
      ),
    sync: () => hostTack(world, ["sync", "--user", "--apply"]),
    status: hostTack(world, ["status", "--user"]),
    held: Effect.map(fs.readFileString(settings), (text) => JSON.parse(text) as unknown),
    edit: (content: unknown) => write(settings, JSON.stringify(content)),
  };
});

it.layer(LiveTestLayer)("hook handlers in a settings file", (hookIt) => {
  hookIt.effect("a sync keeps the one copy left of a handler for the hook still picked", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const user = yield* userHooks(world, { a: stopHook("notify"), b: stopHook("notify") });
        yield* user.pick("include", "a");
        yield* user.pick("include", "b");
        expectSuccess(yield* user.sync());
        expect(yield* user.held).toEqual(stop(group("notify"), group("notify")));

        // Someone deletes one of the two equal groups. One copy is enough for both hooks.
        yield* user.edit(stop(group("notify")));
        expect(expectSuccess(yield* user.status).diagnostics).toEqual([]);

        yield* user.pick("remove", "a");
        const sync = expectSuccess(yield* user.sync());
        expect(sync.plan).toMatchObject({
          settingsEntries: [{ actions: [{ _tag: "entry-retire", reason: "absent" }] }],
        });
        expect(yield* user.held).toEqual(stop(group("notify")));
        expect(expectSuccess(yield* user.status).diagnostics).toEqual([]);

        // Once no hook wants the handler, its last copy goes.
        yield* user.pick("remove", "b");
        expectSuccess(yield* user.sync());
        expect(yield* user.held).toEqual({});
      }),
    ),
  );

  hookIt.effect("a sync keeps the handler of a hook whose equal one was edited by hand", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const user = yield* userHooks(world, { b: stopHook("lint"), c: stopHook("lint") });
        yield* user.pick("include", "b");
        expectSuccess(yield* user.sync());
        const edited = group("lint", { timeout: 60 });
        yield* user.edit(stop(edited));
        yield* user.pick("include", "c");
        expect(expectPartial(yield* user.sync()).diagnostics).toMatchObject([
          { code: "settings-entry-drift", details: { hook: "b" } },
        ]);
        expect(yield* user.held).toEqual(stop(edited, group("lint")));

        // The copy `c` wrote stays, and so does the edited one, which the sync names.
        yield* user.pick("remove", "b");
        expect(expectPartial(yield* user.sync()).diagnostics).toMatchObject([
          { code: "settings-entry-left", details: { hook: "b", settingsPath: user.settings } },
        ]);
        expect(yield* user.held).toEqual(stop(edited, group("lint")));
        expect(expectSuccess(yield* user.status).diagnostics).toEqual([]);
      }),
    ),
  );

  hookIt.effect("a sync that rewrites a hook keeps the handler another hook now shares", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const user = yield* userHooks(world, { a: stopHook("lint"), b: stopHook("lint") });
        yield* user.pick("include", "b");
        expectSuccess(yield* user.sync());
        const edited = group("lint", { timeout: 60 });
        yield* user.edit(stop(edited));
        yield* write(path.join(user.team, "hooks", "b.json"), stopHook("fmt"));
        yield* user.pick("include", "a");
        expectPartial(yield* user.sync());

        expectSuccess(yield* user.sync());
        const settled = stop(edited, group("lint"), group("fmt"));
        expect(yield* user.held).toEqual(settled);
        const third = expectSuccess(yield* user.sync());
        expect(third.diagnostics).toEqual([]);
        expect(third.plan).not.toHaveProperty("settingsEntries");
        expect(yield* user.held).toEqual(settled);
      }),
    ),
  );

  hookIt.effect.each([
    {
      way: "a sync of its source alone",
      runs: [
        ["pick", "remove", "team:hook:a", "--user"],
        ["sync", "--user", "--source", "team", "--apply"],
      ],
    },
    {
      way: "the removal of its source",
      runs: [
        ["source", "remove", "team", "--apply"],
        ["sync", "--user", "--apply"],
      ],
    },
  ])("$way keeps the copy that a hook of another source claims", ({ runs }) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const user = yield* userHooks(world, { a: stopHook("notify") });
        const other = yield* seedSource(path.join(path.dirname(world.sourceDirectory), "other"), {
          "tack.yaml": declare("other", "hooks: [{path: hooks}]"),
          "hooks/b.json": stopHook("notify"),
        });
        expectSuccess(yield* hostTack(world, ["source", "add", other, "--apply"]));
        yield* user.pick("include", "a");
        expectSuccess(yield* hostTack(world, ["pick", "include", "other:hook:b", "--user"]));
        expectSuccess(yield* user.sync());
        yield* user.edit(stop(group("notify")));
        for (const args of runs) expectSuccess(yield* hostTack(world, args));
        expect(yield* user.held).toEqual(stop(group("notify")));
        expect(expectSuccess(yield* user.status).diagnostics).toEqual([]);
      }),
    ),
  );

  hookIt.effect("a forced sync keeps the handler it adopts, another hook's narrowed by hand", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const everywhere = { hooks: { PostToolUse: [group("lab-fmt")] } };
        const onEdits = { hooks: { PostToolUse: [{ matcher: "Edit", ...group("lab-fmt") }] } };
        const user = yield* userHooks(world, {
          fmt: hookText("lab-fmt", everywhere),
          "fmt-edits": hookText("lab-fmt", onEdits),
        });
        yield* user.pick("include", "fmt");
        expectSuccess(yield* user.sync());
        yield* user.edit(onEdits);
        yield* user.pick("include", "fmt-edits");

        const forced = expectSuccess(
          yield* hostTack(world, ["sync", "--user", "--force", "--apply"]),
        );
        expect(forced.plan).toMatchObject({
          settingsEntries: [
            { actions: [{ _tag: "entry-replace", replaces: [] }, { _tag: "entry-adopt" }] },
          ],
        });
        expect(yield* user.held).toEqual({
          hooks: { PostToolUse: [...onEdits.hooks.PostToolUse, ...everywhere.hooks.PostToolUse] },
        });
        expect(expectSuccess(yield* user.status).diagnostics).toEqual([]);
      }),
    ),
  );

  // The harness owns event names, and an object inherits a member of each of these names.
  hookIt.effect("delivers and removes a hook of an event named as an inherited member", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const events = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"];
        const hooks = Object.fromEntries(events.map((event) => [event, [group("notify")]]));
        const user = yield* userHooks(world, {
          odd: hookText("notify", {
            hooks,
            metadata: { tack: "version: 1\nactivation: default\n" },
          }),
        });
        expectSuccess(yield* hostTack(world, ["source", "check", user.team]));

        const written = `${JSON.stringify({ hooks }, null, 2)}\n`;
        expect(Object.keys(hooks)).toEqual(events);
        yield* user.pick("include", "odd");
        expectSuccess(yield* user.sync());
        expect(yield* fs.readFileString(user.settings)).toBe(written);
        expect(expectSuccess(yield* user.status).diagnostics).toEqual([]);
        expectSuccess(yield* hostTack(world, ["doctor"]));

        // A hook that is on by default reaches a project as it is added.
        const app = path.join(path.dirname(world.sourceDirectory), "app");
        yield* fs.makeDirectory(app);
        yield* runGit(app, ["init"]);
        expectSuccess(
          yield* hostTack(world, ["project", "add", "app", "--repository-cwd", app, "--apply"]),
        );
        expect(yield* fs.readFileString(path.join(app, ".claude", "settings.local.json"))).toBe(
          written,
        );

        yield* user.pick("exclude", "odd");
        expectSuccess(yield* user.sync());
        expect(yield* user.held).toEqual({});
      }),
    ),
  );

  hookIt.effect("a hook with a timeout of -0, which JSON text writes as 0, settles", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const user = yield* userHooks(world, {
          zero: hookText("notify", stop(group("notify", { timeout: 0 }))).replace(
            '"timeout": 0',
            '"timeout": -0',
          ),
        });
        yield* user.pick("include", "zero");
        expectSuccess(yield* user.sync());
        expect(yield* user.held).toEqual(stop(group("notify", { timeout: 0 })));
        expect(expectSuccess(yield* user.sync()).plan).not.toHaveProperty("settingsEntries");
      }),
    ),
  );
});
