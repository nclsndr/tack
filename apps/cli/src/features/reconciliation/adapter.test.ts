import { pendingRemovalsOf } from "../../domain/links/link-record-schema.ts";
import { mutateStateFixture, withStateFixture } from "#test/support/state-fixture.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import {
  AdapterIdSchema,
  AdapterDescriptorSchema,
  EnabledAdaptersSchema,
} from "../../domain/adapters/adapter-schema.ts";
import {
  adapterDescriptor,
  adapterDescriptors,
  adapterIds,
} from "../../domain/adapters/adapter.ts";
import { compareCodeUnits } from "@tackup/definitions";
import { disableAdapter } from "../removal/adapter-disablement.ts";
import {
  AdapterNotEnabledError,
  AdapterDisablementRequiredError,
  listEnabledAdapters,
  resolveEffectiveAdapters,
} from "./adapter.ts";
import { enableAdapters } from "./adapter.test-support.ts";
import { deliversKind, managedLinkDestinationPath } from "../../domain/adapters/adapter-layout.ts";
import { linkableKinds } from "../../domain/resources/kinds.ts";
import { readState } from "../../services/state-store.ts";
import { emptyState, StateSchema } from "../../domain/state/state-schema.ts";

it("advertises strict schema-derived adapter IDs", () => {
  expect(Schema.encodeSync(AdapterIdSchema)("claude")).toBe("claude");
  expect(Schema.encodeSync(AdapterIdSchema)("cursor")).toBe("cursor");
  expect(Schema.encodeSync(Schema.Array(AdapterDescriptorSchema))(adapterDescriptors)).toEqual(
    adapterDescriptors,
  );
  // The table lists each adapter once, in canonical code-unit order.
  expect(adapterIds).toEqual([...adapterIds].sort(compareCodeUnits));
});

it("rejects malformed or excess adapter descriptor fields", () => {
  const decode = Schema.decodeUnknownSync(AdapterDescriptorSchema, {
    onExcessProperty: "error",
  });

  expect(() =>
    decode({
      id: "cursor",
      projectSkillDirectory: [".cursor", "skills"],
      userSkillDirectory: [".cursor", "skills"],
      version: 1,
    }),
  ).toThrow();
  expect(() =>
    decode({
      id: "cursor",
      projectSkillDirectory: ["/outside"],
      userSkillDirectory: [".cursor", "skills"],
    }),
  ).toThrow();
  expect(() => Schema.decodeUnknownSync(EnabledAdaptersSchema)(["cursor", "codex"])).toThrow();
  expect(() => Schema.decodeUnknownSync(EnabledAdaptersSchema)(["codex", "codex"])).toThrow();
});

it("returns a total descriptor for every closed adapter ID", () => {
  for (const id of AdapterIdSchema.literals) {
    expect(adapterDescriptor(id).id).toBe(id);
  }
  expect(adapterDescriptor("claude")).toEqual({
    hidesModelDisabledSkills: true,
    id: "claude",
    projectSkillDirectory: [".claude", "skills"],
    userSkillDirectory: [".claude", "skills"],
    projectAgentDirectory: [".claude", "agents"],
    userAgentDirectory: [".claude", "agents"],
    sameName: { skill: "user", agent: "project" },
    projectHookSettings: [".claude", "settings.local.json"],
    userHookSettings: [".claude", "settings.json"],
  });
});

it("states a same-name rule only for a kind the adapter links for the user and in a project", () => {
  const stray = AdapterIdSchema.literals.flatMap((id) => {
    const descriptor = adapterDescriptor(id);
    return linkableKinds.flatMap((kind) =>
      descriptor.sameName?.[kind] !== undefined &&
      (deliversKind(descriptor, { _tag: "user" }, kind) === false ||
        deliversKind(descriptor, { _tag: "project-root" }, kind) === false)
        ? [`${id} ${kind}`]
        : [],
    );
  });
  expect(stray).toEqual([]);
});

it("rejects invalid persisted adapter ordering and retains initial state compatibility", () => {
  const decode = Schema.decodeUnknownSync(StateSchema, { onExcessProperty: "error" });

  const withAdapters = (enabledAdapters: ReadonlyArray<string>) => ({
    data: { ...emptyState().data, enabledAdapters },
    version: 1,
  });
  expect(() => decode(withAdapters(["cursor", "codex"]))).toThrow();
  expect(() => decode(withAdapters(["codex", "codex"]))).toThrow();
  expect(decode(emptyState())).toEqual(emptyState());
});

it.layer(LiveTestLayer)("adapter selection", (adapterIt) => {
  adapterIt.effect("lists an empty initial set and persists canonical unique enablement", () =>
    withStateFixture(({ options }) =>
      Effect.gen(function* () {
        expect(yield* listEnabledAdapters(options)).toEqual([]);

        const result = yield* enableAdapters(options, ["cursor", "claude", "codex"]);

        expect(result).toEqual({
          changed: true,
          enabledAdapters: ["claude", "codex", "cursor"],
        });
        expect(yield* listEnabledAdapters(options)).toEqual(["claude", "codex", "cursor"]);
      }),
    ),
  );

  adapterIt.effect("makes equivalent enablement mutation a byte-preserving no-op", () =>
    withStateFixture(({ options, statePath }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        yield* enableAdapters(options, ["cursor", "codex"]);
        const before = yield* fileSystem.readFileString(statePath);

        const result = yield* enableAdapters(options, ["codex", "cursor"]);

        expect(result).toEqual({
          changed: false,
          enabledAdapters: ["codex", "cursor"],
        });
        expect(yield* fileSystem.readFileString(statePath)).toBe(before);
      }),
    ),
  );

  adapterIt.effect("preserves initial state compatibility and schema round trips", () =>
    withStateFixture(({ options }) =>
      Effect.gen(function* () {
        const state = yield* readState(options);
        expect(state.data.enabledAdapters).toEqual([]);
        yield* enableAdapters(options, ["cursor"]);
        expect((yield* readState(options)).data.enabledAdapters).toEqual(["cursor"]);
      }),
    ),
  );

  adapterIt.effect(
    "rejects re-enablement while an adapter-disable retry can remove the desired link",
    () =>
      withStateFixture(({ options, root }) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sourcePath = path.join(root, "source");
          const userRootPath = path.join(root, "user");
          yield* fileSystem.makeDirectory(sourcePath, { recursive: true });
          yield* fileSystem.makeDirectory(userRootPath, { recursive: true });
          const sourceDirectoryPath = yield* fileSystem.realPath(sourcePath);
          const userRoot = yield* fileSystem.realPath(userRootPath);
          const evidence = {
            adapter: "cursor" as const,
            address: {
              kind: "skill" as const,
              name: "alpha",
              sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
            },
            sourceDirectoryPath,
            sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
            target: { _tag: "user" as const, canonicalPath: userRoot },
          };
          const destinationPath = managedLinkDestinationPath(evidence);
          yield* fileSystem.makeDirectory(path.dirname(destinationPath), { recursive: true });
          yield* fileSystem.writeFileString(destinationPath, "foreign");
          yield* mutateStateFixture(options, (state) => ({
            ...state,
            data: {
              ...state.data,
              enabledAdapters: ["cursor"],
              harnessLinks: [evidence],
            },
          }));

          const disabled = yield* disableAdapter(options, "cursor", { apply: true });
          expect(disabled.plan.removal.actions[0]?.["_tag"]).toBe("blocked");
          const blockedState = yield* readState(options);
          expect(blockedState.data.enabledAdapters ?? []).toEqual([]);
          expect(pendingRemovalsOf(blockedState.data.links)[0]).toMatchObject({
            cause: "adapter-disable",
            evidence,
          });

          const error = yield* Effect.flip(enableAdapters(options, ["cursor"]));

          expect(error).toBeInstanceOf(AdapterDisablementRequiredError);
          expect(error).toMatchObject({
            adapters: ["cursor"],
            code: "adapter-reenablement-blocked",
          });
          expect(yield* readState(options)).toEqual(blockedState);

          yield* fileSystem.remove(destinationPath);
          yield* fileSystem.symlink(
            path.relative(path.dirname(destinationPath), sourceDirectoryPath),
            destinationPath,
          );
          const retried = yield* disableAdapter(options, "cursor", { apply: true });
          expect(retried.applied?.removal.actions[0]?.["_tag"]).toBe("applied");
          expect(yield* fileSystem.exists(destinationPath)).toBe(false);
          expect(pendingRemovalsOf((yield* readState(options)).data.links)).toEqual([]);

          expect(yield* enableAdapters(options, ["cursor"])).toEqual({
            changed: true,
            enabledAdapters: ["cursor"],
          });
        }),
      ),
  );
});

it("uses persisted adapters unless an invocation override is explicitly supplied", () => {
  const persisted = ["codex", "cursor"] as const;
  const resolve = (options: Parameters<typeof resolveEffectiveAdapters>[1]) =>
    Effect.runSync(resolveEffectiveAdapters(persisted, options));
  expect(resolve({})).toEqual(["codex", "cursor"]);
  expect(resolve({ adapterOverride: ["cursor", "codex"] })).toEqual(["codex", "cursor"]);
  expect(resolve({ adapterOverride: ["cursor"] })).toEqual(["cursor"]);
  expect(resolve({ adapterOverride: [] })).toEqual([]);
  expect(persisted).toEqual(["codex", "cursor"]);
});

it("refuses an invocation override that names an adapter the machine has not enabled", () => {
  const error = Effect.runSync(
    Effect.flip(
      resolveEffectiveAdapters(["cursor"], { adapterOverride: ["opencode", "cursor", "claude"] }),
    ),
  );
  expect(error).toBeInstanceOf(AdapterNotEnabledError);
  expect(error).toMatchObject({
    adapters: ["claude", "opencode"],
    code: "adapter-not-enabled",
    enabledAdapters: ["cursor"],
  });
});
