import { agentText, skillText } from "#test/support/source-tree.ts";
import { fakeGit } from "#test/support/fake-git.ts";
import { writeUnder } from "#test/support/source-tree.ts";
import { setChoice } from "#test/support/snapshot-helpers.ts";
import {
  harnessLink,
  managedLinksOf,
  pendingRemovalsOf,
} from "../../domain/links/link-record-schema.ts";
import { allChoices } from "../../domain/state/state-intent.ts";
import { mutateStateFixture, stateOptionsAt } from "#test/support/state-fixture.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, PlatformError, Schema } from "effect";
import { LiveTestLayer, provideTestFileSystem } from "#test/support/live-test-layer.ts";
import { initializeState, readState, type StateOptions } from "../../services/state-store.ts";
import { registerSource } from "../sources/source.ts";

import { enableAdapters } from "./adapter.test-support.ts";
import { runStatus } from "../status/status.ts";
import { cleanManagedLinks, resetTack } from "../removal/selected-removal.ts";
import { disableAdapter } from "../removal/adapter-disablement.ts";
import { runProjectRefreshCommand } from "../refresh/project-refresh.ts";
import { ManagedLinkEvidenceSchema } from "../../domain/links/managed-link-schema.ts";
import { applyReconciliationPlan, syncResources } from "#test/support/reconciliation.ts";
import { Git } from "../../services/git.ts";
import { generatedSkillRegistrationId } from "../../domain/generated/generated-skill.ts";
import type { ReconciliationAction } from "../../domain/reconciliation/reconciliation-schema.ts";

/** The links an action creates for a resource of a source, not for the sources skill. */
const sourceLinkCreates = (action: ReconciliationAction) =>
  action._tag === "link-create" &&
  action.evidence.sourceRegistrationId !== generatedSkillRegistrationId
    ? [action.destinationPath]
    : [];

/** The `metadata.tack` lines that select a resource for the user by default. */
const userDefault = ["user-activation: default"];

const fixture = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "tack-unified-links-" }),
  );
  const home = path.join(root, "home");
  const source = path.join(root, "source");
  const statePath = path.join(root, "state", "state.json");
  const options: StateOptions = stateOptionsAt(path.dirname(statePath), home);
  const write = writeUnder(source);
  yield* fs.makeDirectory(home);
  yield* write(
    "tack.yaml",
    "version: 1\nname: source\nskills:\n  - path: skills\nagents:\n  - path: agents\n",
  );
  yield* write("agents/review.md", agentText("review", { tack: userDefault }));
  yield* write(
    "skills/review/SKILL.md",
    skillText("review", { description: "Review", tack: userDefault, body: "" }),
  );
  yield* initializeState(options);
  yield* registerSource(options, { sourcePath: source });
  const sourceRegistrationId = (yield* readState(options)).data.sources[0]?.id ?? "";
  yield* enableAdapters(options, ["claude", "codex", "cursor"]);
  const reconcile = (apply = true) =>
    syncResources(options, {
      apply,
      cwd: home,
      selector: { _tag: "user" },
    });
  const agent = path.join(home, ".claude", "agents", "review.md");
  const agentSource = path.join(source, "agents", "review.md");
  const skill = path.join(home, ".cursor", "skills", "review");
  return {
    fs,
    path,
    root,
    home,
    source,
    statePath,
    options,
    sourceRegistrationId,
    write,
    reconcile,
    agent,
    agentSource,
    skill,
  };
});

it("rejects persisted agent ownership for adapters without agent delivery", () => {
  const evidence = {
    adapter: "codex",
    address: {
      kind: "agent",
      name: "review",
      sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
    },
    sourceDirectoryPath: "/source/agents/review.md",
    sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
    target: { _tag: "user", canonicalPath: "/home" },
  };
  expect(() => Schema.decodeUnknownSync(ManagedLinkEvidenceSchema)(evidence)).toThrow();
  expect(
    Schema.decodeUnknownSync(ManagedLinkEvidenceSchema)({ ...evidence, adapter: "claude" }),
  ).toMatchObject({ address: { kind: "agent" } });
});

it.layer(LiveTestLayer)("unified resource links", (test) => {
  test.effect(
    "previews and applies separate agent and skill links, reports undelivered resources, and cleans both",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* setChoice(f.options, {
          namespace: { _tag: "user" },
          address: { kind: "skill", name: "review", sourceRegistrationId: f.sourceRegistrationId },
          decision: "include",
        });
        const before = yield* f.fs.readFileString(f.statePath);
        const preview = yield* f.reconcile(false);
        expect(
          preview.plan.units.flatMap((unit) => unit.actions).flatMap(sourceLinkCreates),
        ).toHaveLength(4);
        expect(yield* f.fs.readFileString(f.statePath)).toBe(before);
        expect(yield* f.fs.exists(f.path.dirname(f.agent))).toBe(false);
        const applied = yield* f.reconcile();
        expect(applied.partial).toBe(false);
        expect(applied.plan).toEqual(preview.plan);
        expect(yield* f.fs.readLink(f.agent)).not.toMatch(/^\//);
        expect(yield* f.fs.realPath(f.agent)).toBe(f.agentSource);
        expect(yield* f.fs.realPath(f.skill)).toBe(f.path.join(f.source, "skills", "review"));
        expect(yield* f.fs.exists(f.path.join(f.home, ".codex"))).toBe(false);
        expect(yield* f.fs.exists(f.path.join(f.home, ".cursor", "agents"))).toBe(false);
        const status = yield* runStatus(f.options, { cwd: f.home, selector: { _tag: "user" } });
        expect(
          status.destinations.filter((destination) =>
            destination.desired.every(
              (link) => link.sourceRegistrationId !== generatedSkillRegistrationId,
            ),
          ),
        ).toHaveLength(4);
        expect(status.destinations.every((destination) => destination._tag === "matching")).toBe(
          true,
        );
        expect(status.namespaces[0]?.undelivered).toMatchObject([
          {
            address: expect.objectContaining({ kind: "agent", name: "review" }),
            adapter: "codex",
            reason: "capability-unsupported",
          },
          {
            address: expect.objectContaining({ kind: "agent", name: "review" }),
            adapter: "cursor",
            reason: "capability-unsupported",
          },
        ]);
        yield* cleanManagedLinks(f.options, {
          apply: true,
          cwd: f.home,
          selector: { _tag: "user" },
        });
        expect(yield* f.fs.exists(f.agent)).toBe(false);
        expect(yield* f.fs.exists(f.skill)).toBe(false);
        expect(yield* f.fs.exists(f.path.dirname(f.agent))).toBe(true);
        expect(yield* f.fs.exists(f.agentSource)).toBe(true);
        const retained = yield* readState(f.options);
        expect(managedLinksOf(retained.data.links)).toEqual([]);
        expect(allChoices(retained)).toHaveLength(1);
      }),
  );

  test.effect(
    "removes only verified agent collision links while preserving a same-name skill",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* f.reconcile();
        yield* f.write(
          "private/tack.yaml",
          "version: 1\nname: private\nagents:\n  - path: agents\n",
        );
        yield* f.write(
          "private/agents/review.md",
          agentText("review", { description: "Private review", tack: userDefault }),
        );
        yield* registerSource(f.options, { sourcePath: f.path.join(f.source, "private") });
        const collision = yield* f.reconcile();
        expect(collision.partial).toBe(true);
        expect(
          collision.plan.units.find((unit) => unit.adapter === "claude")?.collisions,
        ).toMatchObject([
          {
            name: "review",
            addresses: [{ kind: "agent" }, { kind: "agent" }],
          },
        ]);
        expect(yield* f.fs.exists(f.agent)).toBe(false);
        expect(yield* f.fs.exists(f.skill)).toBe(true);
        yield* f.fs.writeFileString(f.agent, "operator-owned");
        yield* f.reconcile();
        expect(yield* f.fs.readFileString(f.agent)).toBe("operator-owned");
      }),
  );

  test.effect.each(["file", "directory", "absolute-link", "relative-link"] as const)(
    "preserves foreign %s at an agent destination and still installs skills",
    (kind) =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* f.fs.makeDirectory(f.path.dirname(f.agent), { recursive: true });
        if (kind === "file") yield* f.fs.writeFileString(f.agent, "foreign");
        else if (kind === "directory") yield* f.fs.makeDirectory(f.agent);
        // The relative link resolves to the source but is not byte-identical to Tack's, so it is foreign.
        else
          yield* f.fs.symlink(
            kind === "absolute-link"
              ? f.agentSource
              : `./${f.path.relative(f.path.dirname(f.agent), f.agentSource)}`,
            f.agent,
          );
        const result = yield* f.reconcile();
        expect(result.partial).toBe(true);
        expect(
          result.plan.units.find((unit) => unit.adapter === "claude")?.conflicts,
        ).toMatchObject([{ _tag: "foreign-destination", destinationPath: f.agent }]);
        expect(yield* f.fs.exists(f.skill)).toBe(true);
        yield* cleanManagedLinks(f.options, {
          apply: true,
          cwd: f.home,
          selector: { _tag: "user" },
        });
        expect(yield* f.fs.exists(f.agent)).toBe(true);
      }),
  );

  test.effect(
    "keeps a drifted agent's reset evidence until a later reset can remove its exact link",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* f.reconcile();
        yield* f.fs.remove(f.agent);
        yield* f.fs.symlink(
          f.path.relative(
            f.path.dirname(f.agent),
            f.path.join(f.source, "skills", "review", "SKILL.md"),
          ),
          f.agent,
        );
        const reset = yield* resetTack(f.options, { apply: true });
        expect(reset.applied?.pendingRemovals).toHaveLength(1);
        const retained = yield* readState(f.options);
        expect(pendingRemovalsOf(retained.data.links)[0]).toMatchObject({
          cause: "reset",
          evidence: { address: { kind: "agent", name: "review" } },
        });
        expect(yield* f.fs.exists(f.agent)).toBe(true);
        yield* f.fs.remove(f.agent);
        yield* f.fs.symlink(f.path.relative(f.path.dirname(f.agent), f.agentSource), f.agent);
        yield* resetTack(f.options, { apply: true });
        expect(yield* f.fs.exists(f.agent)).toBe(false);
        expect(yield* f.fs.exists(f.statePath)).toBe(false);
        expect(yield* f.fs.exists(f.path.dirname(f.agent))).toBe(true);
      }),
  );

  test.effect("keeps agent-directory conflicts independent of healthy skill delivery", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      yield* f.fs.makeDirectory(f.path.join(f.home, ".claude"));
      yield* f.fs.writeFileString(f.path.dirname(f.agent), "foreign directory replacement");
      const result = yield* f.reconcile();
      expect(result.partial).toBe(true);
      expect(yield* f.fs.exists(f.skill)).toBe(true);
      expect(yield* f.fs.readFileString(f.path.dirname(f.agent))).toBe(
        "foreign directory replacement",
      );
    }),
  );

  test.effect("does not suppress skills when creating the agent directory fails", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const result = yield* provideTestFileSystem(f.reconcile(), {
        ...f.fs,
        makeDirectory: (directory, options) =>
          directory === f.path.dirname(f.agent)
            ? Effect.fail(
                PlatformError.badArgument({
                  module: "unified-resource-test",
                  method: "makeDirectory",
                  description: "agent directory denied",
                }),
              )
            : f.fs.makeDirectory(directory, options),
      });
      expect(result.partial).toBe(true);
      expect(yield* f.fs.exists(f.agent)).toBe(false);
      expect(yield* f.fs.exists(f.skill)).toBe(true);
      expect((yield* f.reconcile()).partial).toBe(false);
      expect(yield* f.fs.exists(f.agent)).toBe(true);
    }),
  );

  test.effect("recovers a prepared agent link without adopting foreign links", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const preview = yield* f.reconcile(false);
      const action = preview.plan.units
        .flatMap((unit) => unit.actions)
        .find(
          (candidate) =>
            candidate._tag === "link-create" && candidate.evidence.address.kind === "agent",
        );
      if (action === undefined || action._tag !== "link-create")
        throw new Error("Expected agent creation");
      yield* f.fs.makeDirectory(f.path.dirname(f.agent), { recursive: true });
      yield* f.fs.symlink(action.relativeTarget, f.agent);
      yield* mutateStateFixture(f.options, (state) => ({
        ...state,
        data: { ...state.data, journal: [{ _tag: "create", link: harnessLink(action.evidence) }] },
      }));
      expect((yield* f.reconcile()).partial).toBe(false);
      const state = yield* readState(f.options);
      expect(state.data.journal).toBeUndefined();
      expect(
        managedLinksOf(state.data.links).filter((evidence) => evidence.address.kind === "agent"),
      ).toHaveLength(1);
      expect((yield* f.reconcile()).plan.units.flatMap((unit) => unit.actions)).toEqual([]);
    }),
  );

  test.effect("rejects an agent file replaced by a directory between planning and apply", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const preview = yield* f.reconcile(false);
      yield* f.fs.remove(f.agentSource);
      yield* f.fs.makeDirectory(f.agentSource);
      const result = yield* applyReconciliationPlan(f.options, preview.plan);
      expect(result.units.flatMap((unit) => unit.actions)).toContainEqual(
        expect.objectContaining({
          _tag: "failed",
          action: expect.objectContaining({ destinationPath: f.agent }),
        }),
      );
      expect(yield* f.fs.exists(f.agent)).toBe(false);
      expect(yield* f.fs.exists(f.skill)).toBe(true);
    }),
  );

  test.effect(
    "refreshes project roots and safely removes agents from a reachable retired root",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        const anchor = f.path.join(f.root, "git-common");
        const activeRoot = f.path.join(f.root, "active");
        const retiredRoot = f.path.join(f.root, "retired");
        for (const directory of [anchor, activeRoot, retiredRoot])
          yield* f.fs.makeDirectory(directory);
        yield* mutateStateFixture(f.options, (state) => ({
          ...state,
          data: {
            ...state.data,
            projects: [
              { name: "project", gitCommonDirectory: anchor, roots: [activeRoot, retiredRoot] },
            ],
          },
        }));
        const git = fakeGit(anchor, [{ path: activeRoot }]);
        // Out of the user's folder, so the project links the agent itself.
        yield* setChoice(f.options, {
          namespace: { _tag: "user" },
          address: {
            kind: "agent",
            name: "review",
            sourceRegistrationId: f.sourceRegistrationId,
          },
          decision: "exclude",
        });
        yield* syncResources(f.options, {
          apply: true,
          cwd: activeRoot,
          selector: { _tag: "project", projectName: "project" },
        }).pipe(Effect.provideService(Git, git));
        const retiredAgent = f.path.join(retiredRoot, ".claude", "agents", "review.md");
        expect(yield* f.fs.exists(retiredAgent)).toBe(true);
        yield* runProjectRefreshCommand(f.options, {
          apply: true,
          scope: { _tag: "project", projectName: "project" },
        }).pipe(Effect.provideService(Git, git));
        expect(yield* f.fs.exists(retiredAgent)).toBe(false);
        expect(yield* f.fs.exists(f.path.dirname(retiredAgent))).toBe(true);
        expect(yield* f.fs.exists(f.path.join(activeRoot, ".claude", "agents", "review.md"))).toBe(
          true,
        );
        expect((yield* readState(f.options)).data.projects?.[0]?.roots).toEqual([activeRoot]);
      }),
  );

  test.effect("links skills into the OpenCode and Pi folders and disables each one alone", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      yield* enableAdapters(f.options, ["opencode", "pi"]);
      const native = {
        opencode: f.path.join(f.home, ".config", "opencode", "skills", "review"),
        pi: f.path.join(f.home, ".pi", "agent", "skills", "review"),
      };
      const skill = f.path.join(f.source, "skills", "review");
      const links = [native.opencode, native.pi];

      const preview = yield* f.reconcile(false);
      expect(
        preview.plan.units
          .filter((unit) => unit.adapter === "opencode" || unit.adapter === "pi")
          .flatMap((unit) => unit.actions)
          .flatMap(sourceLinkCreates)
          .sort(),
      ).toEqual(links.toSorted());
      expect(yield* f.fs.exists(f.path.join(f.home, ".config"))).toBe(false);
      expect(yield* f.fs.exists(f.path.join(f.home, ".pi"))).toBe(false);

      expect((yield* f.reconcile()).partial).toBe(false);
      for (const link of links) {
        expect(yield* f.fs.readLink(link)).not.toMatch(/^\//);
        expect(yield* f.fs.realPath(link)).toBe(skill);
      }
      expect((yield* f.reconcile()).plan.units.flatMap((unit) => unit.actions)).toEqual([]);

      yield* disableAdapter(f.options, "opencode", { apply: true });
      expect(yield* f.fs.exists(native.opencode)).toBe(false);
      expect(yield* f.fs.exists(native.pi)).toBe(true);
      expect(yield* f.fs.exists(f.agent)).toBe(true);
      expect((yield* readState(f.options)).data.enabledAdapters).toEqual([
        "claude",
        "codex",
        "cursor",
        "pi",
      ]);
    }),
  );

  test.effect("links skills into the Cline, Copilot and Gemini folders and no agent", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      yield* enableAdapters(f.options, ["cline", "copilot", "gemini"]);
      const skill = f.path.join(f.source, "skills", "review");
      const links = [
        f.path.join(f.home, ".cline", "skills", "review"),
        f.path.join(f.home, ".copilot", "skills", "review"),
        f.path.join(f.home, ".gemini", "skills", "review"),
      ];
      const added = new Set(["cline", "copilot", "gemini"]);

      const preview = yield* f.reconcile(false);
      const units = preview.plan.units.filter((unit) => added.has(unit.adapter));
      expect(units.map((unit) => [unit.adapter, unit.delivery.agent])).toEqual([
        ["cline", "unsupported"],
        ["copilot", "unsupported"],
        ["gemini", "unsupported"],
      ]);
      expect(
        units
          .flatMap((unit) => unit.actions)
          .flatMap(sourceLinkCreates)
          .sort(),
      ).toEqual(links.toSorted());

      expect((yield* f.reconcile()).partial).toBe(false);
      for (const link of links) {
        expect(yield* f.fs.readLink(link)).not.toMatch(/^\//);
        expect(yield* f.fs.realPath(link)).toBe(skill);
      }
    }),
  );

  test.effect("links skills into the OpenCode and Pi folders of a project root", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const anchor = f.path.join(f.root, "git-common");
      const projectRoot = f.path.join(f.root, "app");
      for (const directory of [anchor, projectRoot]) yield* f.fs.makeDirectory(directory);
      yield* mutateStateFixture(f.options, (state) => ({
        ...state,
        data: {
          ...state.data,
          projects: [{ name: "app", gitCommonDirectory: anchor, roots: [projectRoot] }],
        },
      }));
      const git = fakeGit(anchor, [{ path: projectRoot }]);
      const address = {
        kind: "skill",
        name: "review",
        sourceRegistrationId: f.sourceRegistrationId,
      } as const;
      // Out of the user's folders, so the project links the skill itself.
      yield* setChoice(f.options, { namespace: { _tag: "user" }, address, decision: "exclude" });
      yield* setChoice(f.options, {
        namespace: { _tag: "project", projectName: "app" },
        address,
        decision: "include",
      });
      yield* enableAdapters(f.options, ["opencode", "pi"]);

      const result = yield* syncResources(f.options, {
        adapterOverride: ["opencode", "pi"],
        apply: true,
        cwd: projectRoot,
        selector: { _tag: "project", projectName: "app" },
      }).pipe(Effect.provideService(Git, git));

      expect(result.partial).toBe(false);
      expect(result.plan.units.map((unit) => unit.adapter)).toEqual(["opencode", "pi"]);
      const skill = f.path.join(f.source, "skills", "review");
      for (const link of [
        f.path.join(projectRoot, ".opencode", "skills", "review"),
        f.path.join(projectRoot, ".pi", "skills", "review"),
      ])
        expect(yield* f.fs.realPath(link)).toBe(skill);
      expect(yield* f.fs.exists(f.path.join(projectRoot, ".cursor"))).toBe(false);
    }),
  );
});
