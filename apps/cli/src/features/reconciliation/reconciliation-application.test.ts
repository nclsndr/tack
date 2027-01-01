import { managedLinksOf } from "../../domain/links/link-record-schema.ts";
import {
  evidenceFor,
  expectWriterGuarded,
  fixtureSourceId,
  mutateStateFixture,
  relativeLink,
  targetUser,
  withStateFixture,
} from "#test/support/state-fixture.ts";
import { LiveTestLayer, provideTestFileSystem } from "#test/support/live-test-layer.ts";
import { faultyFileSystem, platformTestError, stallAt } from "#test/support/faults.ts";
import { expect, it } from "@effect/vitest";
import { Deferred, Effect, FileSystem, Fiber, Path, Schema } from "effect";
import { adapterDescriptor } from "../../domain/adapters/adapter.ts";
import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import type { ManagedLinkEvidence } from "../../domain/links/managed-link-schema.ts";
import type { ReconciliationPlan } from "../../domain/reconciliation/reconciliation-schema.ts";
import { ReconciliationApplyResultSchema } from "./reconciliation-application.ts";
import { stateManagedLinks, statePendingRemovals } from "../removal/removal-plan.ts";
import { planReconciliation, reconciliationNamespaces } from "./reconciliation.ts";
import {
  applyReconciliationPlan,
  planAndApplyReconciliation,
} from "#test/support/reconciliation.ts";

import type { SkillCatalogEntry } from "../../domain/sources/catalog-schema.ts";
import { readState, StateMutationError } from "../../services/state-store.ts";

const privateRegistrationId = "00000000-0000-4000-8000-000000000002";

const catalogEntry = (name: string, directoryPath: string, source: "shared" | "private") =>
  ({
    activation: "default",
    address: {
      kind: "skill",
      name,
      sourceRegistrationId: source === "shared" ? fixtureSourceId : privateRegistrationId,
    },
    dependencies: [],
    description: `${name} description`,
    directoryPath,
    frontmatter: { description: `${name} description`, name },
    projects: [],
    skillFilePath: `${directoryPath}/SKILL.md`,
    sourcePath: `/sources/${source}`,
    sourceRegistrationId: fixtureSourceId,
  }) satisfies SkillCatalogEntry;

/** A temporary machine with state, a home, and the skills and links a test asks for. */
const makeMachine = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { options, root, stateDirectory, statePath } = yield* withStateFixture(Effect.succeed);
  const home = options.homeDirectory;
  const skills = path.join(home, ".cursor", "skills");

  /** Cursor's place for the skill `name`. */
  const destinationOf = (name: string) => path.join(skills, name);
  /** The text of the relative link from Cursor's skills folder to `folder`. */
  const linkText = (folder: string) => path.relative(skills, folder);
  const planInput = (
    entries: ReadonlyArray<SkillCatalogEntry>,
    adapters: ReadonlyArray<AdapterId> = ["cursor"],
  ) => ({
    adapters: adapters.map(adapterDescriptor),
    catalogEntries: entries,
    namespaces: reconciliationNamespaces(
      [
        {
          namespace: { _tag: "user" },
          resolution: {
            groups: entries.map(({ address }) => ({ _tag: "selected", members: [address] })),
            requestBlockers: [],
          },
        },
      ],
      [targetUser(home)],
    ),
  });
  /** The evidence of Tack's Cursor link of `entry`. */
  const evidenceOf = (entry: SkillCatalogEntry): ManagedLinkEvidence => ({
    ...evidenceFor("cursor", targetUser(home), entry.directoryPath, entry.address.name),
    address: entry.address,
  });

  return {
    destinationOf,
    evidenceOf,
    fileSystem,
    home,
    linkText,
    lockPath: path.join(stateDirectory, "state.lock"),
    options,
    path,
    root,
    skills,
    stateDirectory,
    statePath,
    /** The catalog entry of a skill whose folder is made at `source/<folder>`. */
    skill: Effect.fnUntraced(function* (
      name: string,
      folder = name,
      source: "shared" | "private" = "shared",
    ) {
      const directoryPath = path.join(root, "source", folder);
      yield* fileSystem.makeDirectory(directoryPath, { recursive: true });
      return catalogEntry(name, directoryPath, source);
    }),
    /** Writes a relative link to `folder` at Cursor's place for the skill `name`. */
    link: (name: string, folder: string) => relativeLink(destinationOf(name), folder),
    /** Records Tack's Cursor link of `entry`, owing a removal or not, and returns its evidence. */
    record: Effect.fnUntraced(function* (entry: SkillCatalogEntry, owesRemoval = false) {
      const evidence = evidenceOf(entry);
      yield* mutateStateFixture(options, (state) => ({
        ...state,
        data: {
          ...state.data,
          harnessLinks: [evidence],
          ...(owesRemoval === true
            ? { pendingRemovals: [{ cause: "root-removal", evidence }] }
            : {}),
        },
      }));
      return evidence;
    }),
    plan: (
      entries: ReadonlyArray<SkillCatalogEntry>,
      managedLinks: ReadonlyArray<ManagedLinkEvidence> = [],
      adapters?: ReadonlyArray<AdapterId>,
    ) => planReconciliation({ ...planInput(entries, adapters), managedLinks }),
    apply: (plan: ReconciliationPlan) => applyReconciliationPlan(options, plan),
    /** Recovers journals, then plans with the recovered managed links and applies that plan. */
    replan: (entries: ReadonlyArray<SkillCatalogEntry>) =>
      planAndApplyReconciliation(options, (state) =>
        planReconciliation({
          ...planInput(entries),
          managedLinks: managedLinksOf(state.data.links),
        }),
      ),
    recordedLinks: readState(options).pipe(Effect.map(({ data }) => managedLinksOf(data.links))),
    journal: readState(options).pipe(Effect.map(({ data }) => data.journal)),
  };
});

/** A machine where Cursor has Tack's link of the skill `skill`, which nothing selects any more. */
const makeDeselected = Effect.gen(function* () {
  const machine = yield* makeMachine;
  const entry = yield* machine.skill("skill");
  const destination = yield* machine.link("skill", entry.directoryPath);
  const managed = yield* machine.record(entry);
  return { ...machine, entry, managed, destination, removal: yield* machine.plan([], [managed]) };
});

/** A machine where Cursor's link of the skill `moving` still leads to the folder it moved from. */
const makeMoving = Effect.fnUntraced(function* (owesRemoval = false) {
  const machine = yield* makeMachine;
  const oldEntry = yield* machine.skill("moving", "old");
  const newEntry = yield* machine.skill("moving", "new");
  const destination = yield* machine.link("moving", oldEntry.directoryPath);
  const managed = yield* machine.record(oldEntry, owesRemoval);
  const replacement = yield* machine.plan([newEntry], [managed]);
  return { ...machine, oldEntry, newEntry, managed, destination, replacement };
});

/** Runs `apply` until it stalls after `operation` on `path`, interrupts it, and checks the lock. */
const interruptAfter = Effect.fnUntraced(function* <A, E, R>(
  machine: Pick<Effect.Success<typeof makeMachine>, "fileSystem" | "lockPath">,
  operation: "makeDirectory" | "remove" | "symlink",
  path: string,
  apply: Effect.Effect<A, E, R>,
) {
  const stall = yield* stallAt(operation, path, { when: "after" });
  const fiber = yield* provideTestFileSystem(apply, stall.fileSystem).pipe(
    Effect.forkChild({ startImmediately: true }),
  );
  yield* Deferred.await(stall.entered);
  expect(yield* machine.fileSystem.exists(machine.lockPath)).toBe(true);
  yield* Fiber.interrupt(fiber);
  expect(yield* machine.fileSystem.exists(machine.lockPath)).toBe(false);
});

it.layer(LiveTestLayer)("safe reconciliation application", (applyIt) => {
  applyIt.effect("creates only relative links and checkpoints ownership", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const entry = yield* machine.skill("skill");

      const result = yield* machine.apply(yield* machine.plan([entry]));

      expect(result.units[0]?.status).toBe("success");
      expect(yield* machine.fileSystem.readLink(machine.destinationOf("skill"))).toBe(
        machine.linkText(entry.directoryPath),
      );
      expect(yield* machine.recordedLinks).toHaveLength(1);
      expect(yield* machine.journal).toBeUndefined();
      expect(Schema.decodeUnknownSync(ReconciliationApplyResultSchema)(result)).toEqual(result);
    }),
  );

  applyIt.effect("removes verified links and retires absent evidence", () =>
    Effect.gen(function* () {
      const machine = yield* makeDeselected;
      const removed = yield* machine.apply(machine.removal);
      expect(removed.units[0]?.status).toBe("success");
      expect(yield* machine.fileSystem.exists(machine.destination)).toBe(false);
      expect(yield* machine.recordedLinks).toEqual([]);

      const absentPlan = yield* machine.plan([], [machine.managed]);
      yield* machine.record(machine.entry);
      const retired = yield* machine.apply(absentPlan);
      expect(retired.units[0]?.actions[0]?._tag).toBe("applied");
      expect(yield* machine.recordedLinks).toEqual([]);
    }),
  );

  applyIt.effect("releases a changed link by forgetting its record and leaving the link", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const elsewhere = yield* machine.skill("elsewhere");
      const destination = yield* machine.link("skill", elsewhere.directoryPath);
      const managed = yield* machine.record(yield* machine.skill("skill"));

      const released = yield* machine.apply(yield* machine.plan([], [managed]));

      expect(released.units[0]).toMatchObject({
        actions: [{ _tag: "applied", action: { _tag: "evidence-retire", reason: "released" } }],
        status: "success",
      });
      expect(yield* machine.fileSystem.readLink(destination)).toBe(
        machine.linkText(elsewhere.directoryPath),
      );
      expect(yield* machine.recordedLinks).toEqual([]);
    }),
  );

  applyIt.effect("keeps the record of a released link that is Tack's own link again", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const elsewhere = yield* machine.skill("elsewhere");
      const entry = yield* machine.skill("skill");
      const destination = yield* machine.link("skill", elsewhere.directoryPath);
      const managed = yield* machine.record(entry);
      const plan = yield* machine.plan([], [managed]);
      // The operator points the link back at the recorded source after the preview.
      yield* machine.fileSystem.remove(destination);
      yield* machine.link("skill", entry.directoryPath);

      const released = yield* machine.apply(plan);

      expect(released.units[0]).toMatchObject({
        actions: [{ _tag: "failed", code: "destination-conflict" }],
        status: "failed",
      });
      expect(yield* machine.fileSystem.readLink(destination)).toBe(
        machine.linkText(entry.directoryPath),
      );
      expect(yield* machine.recordedLinks).toEqual([managed]);
    }),
  );

  applyIt.effect("keeps the record of an absent link that reappears before apply", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      yield* machine.fileSystem.makeDirectory(machine.skills, { recursive: true });
      const managed = yield* machine.record(yield* machine.skill("skill"));
      const plan = yield* machine.plan([], [managed]);
      yield* machine.fileSystem.writeFileString(machine.destinationOf("skill"), "operator-owned\n");

      const result = yield* machine.apply(plan);

      expect(result.units[0]).toMatchObject({
        actions: [{ _tag: "failed", action: { _tag: "evidence-retire", reason: "absent" } }],
        status: "failed",
      });
      expect(yield* machine.recordedLinks).toEqual([managed]);
    }),
  );

  applyIt.effect("keeps the record of a release that cannot be read before apply", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const destination = yield* machine.link(
        "skill",
        machine.path.join(machine.root, "elsewhere"),
      );
      const managed = yield* machine.record(yield* machine.skill("skill"));
      const plan = yield* machine.plan([], [managed]);
      const failAt = (reason: string) => (candidate: string) =>
        candidate === destination ? platformTestError(reason) : undefined;

      const result = yield* provideTestFileSystem(
        machine.apply(plan),
        yield* faultyFileSystem({
          readLink: failAt("read-link-released"),
          stat: failAt("stat-released"),
        }),
      );

      expect(result.units[0]).toMatchObject({
        actions: [{ _tag: "failed", action: { _tag: "evidence-retire", reason: "released" } }],
        status: "failed",
      });
      expect(yield* machine.recordedLinks).toEqual([managed]);
    }),
  );

  applyIt.effect("replaces a verified link and records the new source", () =>
    Effect.gen(function* () {
      const machine = yield* makeMoving();
      const create = machine.replacement.units[0]?.actions.find(
        (action) => action._tag === "link-create",
      );
      expect(create?._tag === "link-create" ? create.previousEvidence : undefined).toEqual(
        machine.managed,
      );

      const result = yield* machine.apply(machine.replacement);

      expect(result.units[0]?.status).toBe("success");
      expect(yield* machine.fileSystem.readLink(machine.destination)).toBe(
        machine.linkText(machine.newEntry.directoryPath),
      );
      expect((yield* machine.recordedLinks)[0]?.sourceDirectoryPath).toBe(
        machine.newEntry.directoryPath,
      );
    }),
  );

  applyIt.effect("preserves foreign destinations while applying independent healthy actions", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const { fileSystem, path, skills } = machine;
      yield* fileSystem.makeDirectory(skills, { recursive: true });
      yield* fileSystem.writeFileString(path.join(skills, "foreign"), "keep");
      const plan = yield* machine.plan([
        catalogEntry("foreign", path.join(machine.root, "source", "desired-foreign"), "shared"),
        yield* machine.skill("healthy"),
      ]);

      const result = yield* machine.apply(plan);

      expect(result.units[0]?.status).toBe("partial");
      expect(result.units[0]?.actions.some((outcome) => outcome._tag === "applied")).toBe(true);
      expect(yield* fileSystem.readFileString(path.join(skills, "foreign"))).toBe("keep");
      expect(yield* fileSystem.exists(path.join(skills, "healthy"))).toBe(true);
    }),
  );

  applyIt.effect("reports an unresolved collision as partial without actions", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const plan = yield* machine.plan([
        yield* machine.skill("skill", "shared", "shared"),
        yield* machine.skill("skill", "private", "private"),
      ]);

      expect(plan.units[0]?.actions).toEqual([]);
      expect(plan.units[0]?.collisions).toHaveLength(1);
      expect((yield* machine.apply(plan)).units[0]?.status).toBe("partial");
    }),
  );

  applyIt.effect("reports collision cleanup as partial after removing the old managed link", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const old = yield* machine.skill("skill", "old", "private");
      const destination = yield* machine.link("skill", old.directoryPath);
      const managed = yield* machine.record(old);
      const twins = [
        yield* machine.skill("skill", "shared", "shared"),
        yield* machine.skill("skill", "private", "private"),
      ];
      const plan = yield* machine.plan(twins, [managed]);

      expect(plan.units[0]?.collisions).toHaveLength(1);
      expect(plan.units[0]?.actions).toHaveLength(1);
      const result = yield* machine.apply(plan);
      expect(result.units[0]?.actions[0]?._tag).toBe("applied");
      expect(result.units[0]?.status).toBe("partial");
      expect(yield* machine.fileSystem.exists(destination)).toBe(false);
    }),
  );

  applyIt.effect("does not remove a directory in place of a managed link", () =>
    Effect.gen(function* () {
      const machine = yield* makeDeselected;
      yield* machine.fileSystem.remove(machine.destination);
      yield* machine.fileSystem.makeDirectory(machine.destination);

      const result = yield* machine.apply(machine.removal);

      expect(result.units[0]?.status).toBe("failed");
      expect((yield* machine.fileSystem.stat(machine.destination)).type).toBe("Directory");
      expect(yield* machine.recordedLinks).toEqual([machine.managed]);
    }),
  );

  applyIt.effect("skips replacement creation when removal proof fails", () =>
    Effect.gen(function* () {
      const machine = yield* makeMoving();
      let symlinkCalls = 0;
      const result = yield* provideTestFileSystem(
        machine.apply(machine.replacement),
        yield* faultyFileSystem({
          remove: (targetPath) =>
            targetPath === machine.destination
              ? platformTestError("remove-before-replace")
              : undefined,
          symlink: () => {
            symlinkCalls += 1;
            return undefined;
          },
        }),
      );

      expect(result.units[0]?.status).toBe("failed");
      expect(symlinkCalls).toBe(0);
      expect(yield* machine.fileSystem.readLink(machine.destination)).toBe(
        machine.linkText(machine.oldEntry.directoryPath),
      );
      expect(yield* machine.recordedLinks).toEqual([machine.managed]);
    }),
  );

  applyIt.effect("continues after an expected link creation failure", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const plan = yield* machine.plan([yield* machine.skill("skill")]);
      const result = yield* provideTestFileSystem(
        machine.apply(plan),
        yield* faultyFileSystem({ symlink: () => platformTestError("symlink") }),
      );

      expect(result.units[0]?.status).toBe("partial");
      expect(result.units[0]?.actions[1]?._tag).toBe("failed");
      expect(yield* machine.recordedLinks).toEqual([]);
      expect(yield* machine.journal).toBeUndefined();
    }),
  );

  applyIt.effect(
    "skips dependent links after a directory failure while another unit proceeds",
    () =>
      Effect.gen(function* () {
        const machine = yield* makeMachine;
        const plan = yield* machine.plan([yield* machine.skill("skill")], [], ["codex", "cursor"]);
        let symlinkCalls = 0;
        const result = yield* provideTestFileSystem(
          machine.apply(plan),
          yield* faultyFileSystem({
            makeDirectory: (directoryPath) =>
              directoryPath.includes(".cursor") ? platformTestError("mkdir-cursor") : undefined,
            symlink: (_target, linkPath) => {
              symlinkCalls += 1;
              return linkPath.includes(".cursor")
                ? platformTestError("unexpected-cursor-symlink")
                : undefined;
            },
          }),
        );

        const { fileSystem, home, path } = machine;
        expect(result.units.map((unit) => unit.status)).toEqual(["success", "failed"]);
        expect(symlinkCalls).toBe(1);
        expect(yield* fileSystem.exists(path.join(home, ".agents", "skills", "skill"))).toBe(true);
        expect(yield* fileSystem.exists(path.join(home, ".cursor", "skills", "skill"))).toBe(false);
      }),
  );

  applyIt.effect("settles a create that reports failure after creating the link", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const plan = yield* machine.plan([yield* machine.skill("skill")]);
      const result = yield* provideTestFileSystem(machine.apply(plan), {
        ...machine.fileSystem,
        symlink: (fromPath, toPath) =>
          machine.fileSystem
            .symlink(fromPath, toPath)
            .pipe(Effect.andThen(Effect.fail(platformTestError("symlink-after-side-effect")))),
      });

      expect(result.units[0]?.status).toBe("success");
      expect(yield* machine.recordedLinks).toHaveLength(1);
      expect(yield* machine.journal).toBeUndefined();
    }),
  );

  applyIt.effect("settles a remove that reports failure after removing the link", () =>
    Effect.gen(function* () {
      const machine = yield* makeDeselected;
      const { destination, fileSystem } = machine;
      const result = yield* provideTestFileSystem(machine.apply(machine.removal), {
        ...fileSystem,
        remove: (targetPath, removeOptions) =>
          targetPath === destination
            ? fileSystem
                .remove(targetPath, removeOptions)
                .pipe(Effect.andThen(Effect.fail(platformTestError("remove-after-side-effect"))))
            : fileSystem.remove(targetPath, removeOptions),
      });

      expect(result.units[0]?.status).toBe("success");
      expect(yield* fileSystem.exists(destination)).toBe(false);
      expect(yield* machine.recordedLinks).toEqual([]);
    }),
  );

  applyIt.effect("settles a directory that reports failure after creation", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const { fileSystem, skills } = machine;
      const plan = yield* machine.plan([yield* machine.skill("skill")]);
      expect(plan.units[0]?.actions[0]).toEqual({
        _tag: "directory-create",
        directoryPath: skills,
      });
      const result = yield* provideTestFileSystem(machine.apply(plan), {
        ...fileSystem,
        makeDirectory: (directoryPath, directoryOptions) =>
          fileSystem
            .makeDirectory(directoryPath, directoryOptions)
            .pipe(Effect.andThen(Effect.fail(platformTestError("mkdir-after-side-effect")))),
      });

      expect(result.units[0]?.status).toBe("success");
      expect(yield* fileSystem.exists(skills)).toBe(true);
      expect(yield* machine.recordedLinks).toHaveLength(1);
    }),
  );

  applyIt.effect("recovers a directory create after a real fiber interruption", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const { skills } = machine;
      const entry = yield* machine.skill("skill");
      const plan = yield* machine.plan([entry]);
      expect(plan.units[0]?.actions[0]).toEqual({
        _tag: "directory-create",
        directoryPath: skills,
      });
      yield* interruptAfter(machine, "makeDirectory", skills, machine.apply(plan));
      // A directory create is not journaled: it leaves no ownership to prove on recovery.
      expect(yield* machine.journal).toBeUndefined();

      const recovered = yield* machine.replan([entry]);
      expect(recovered.units[0]?.status).toBe("success");
      expect(yield* machine.fileSystem.exists(machine.destinationOf("skill"))).toBe(true);
      expect(yield* machine.journal).toBeUndefined();
    }),
  );

  applyIt.effect("recovers a link create after a real fiber interruption", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const entry = yield* machine.skill("skill");
      yield* machine.fileSystem.makeDirectory(machine.skills, { recursive: true });
      const plan = yield* machine.plan([entry]);
      const destination = machine.destinationOf("skill");
      yield* interruptAfter(machine, "symlink", destination, machine.apply(plan));
      expect((yield* machine.journal)?.map((prepared) => prepared._tag)).toEqual(["create"]);
      const persisted = JSON.parse(yield* machine.fileSystem.readFileString(machine.statePath));
      expect(persisted).toMatchObject({ format: 1, data: { journal: [{ _tag: "create" }] } });
      expect(persisted.data.links).toEqual([]);

      const recovered = yield* machine.replan([entry]);
      expect(recovered.units[0]?.status).toBe("success");
      expect(yield* machine.recordedLinks).toHaveLength(1);
      expect(yield* machine.journal).toBeUndefined();
    }),
  );

  applyIt.effect("recovers a link remove after a real fiber interruption", () =>
    Effect.gen(function* () {
      const machine = yield* makeDeselected;
      const { destination, fileSystem } = machine;
      yield* interruptAfter(machine, "remove", destination, machine.apply(machine.removal));
      expect((yield* machine.journal)?.map((prepared) => prepared._tag)).toEqual(["remove"]);
      const persisted = JSON.parse(yield* fileSystem.readFileString(machine.statePath));
      expect(persisted).toMatchObject({ format: 1, data: { journal: [{ _tag: "remove" }] } });
      // The evidence stays recorded until the removal settles.
      expect(persisted.data.links).toHaveLength(1);

      const recovered = yield* machine.replan([]);
      expect(recovered.units[0]?.status).toBe("success");
      expect(yield* fileSystem.exists(destination)).toBe(false);
      expect(yield* machine.recordedLinks).toEqual([]);
      expect(yield* machine.journal).toBeUndefined();
    }),
  );

  applyIt.effect("recovers a prepared create before planning", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const entry = yield* machine.skill("skill");
      yield* machine.fileSystem.makeDirectory(machine.skills, { recursive: true });
      const plan = yield* machine.plan([entry]);
      const action = plan.units[0]?.actions[0];
      if (action === undefined) throw new Error("Expected a link-create plan.");
      yield* machine.link("skill", entry.directoryPath);
      yield* mutateStateFixture(machine.options, (state) => ({
        ...state,
        data: { ...state.data, preparedHarnessAction: { action } },
      }));

      const result = yield* machine.replan([entry]);

      expect(result.units[0]?.status).toBe("success");
      expect(result.units[0]?.actions).toEqual([]);
      expect(yield* machine.recordedLinks).toEqual([machine.evidenceOf(entry)]);
      expect(yield* machine.journal).toBeUndefined();
    }),
  );

  applyIt.effect("refuses to prepare a replacement over evidence that still owes a removal", () =>
    Effect.gen(function* () {
      const machine = yield* makeMoving(true);
      const { managed: previous } = machine;

      // The replacement is refused when the batch is prepared, because the retained removal still
      // names the previous evidence. Nothing has changed yet: the old link stays, managed.
      const error = yield* Effect.flip(machine.apply(machine.replacement));

      expect(error).toBeInstanceOf(StateMutationError);
      expect(error.message).toContain("Prepared links must agree");
      const retained = yield* readState(machine.options);
      expect(stateManagedLinks(retained)).toEqual([previous]);
      expect(statePendingRemovals(retained)).toEqual([
        { cause: "root-removal", evidence: previous },
      ]);
      expect(retained.data.journal).toBeUndefined();
      expect(yield* machine.fileSystem.exists(machine.destination)).toBe(true);
      expect(yield* machine.fileSystem.readFileString(machine.statePath)).not.toContain(
        machine.newEntry.directoryPath,
      );
    }),
  );

  applyIt.effect("applies under the state writer lock", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const plan = yield* machine.plan([yield* machine.skill("skill")]);
      yield* expectWriterGuarded(machine.stateDirectory, machine.apply(plan));
      expect(yield* machine.fileSystem.exists(machine.path.join(machine.home, ".cursor"))).toBe(
        false,
      );
    }),
  );
});
