import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, PlatformError, Schema } from "effect";
import { adapterDescriptor, adapterDescriptors } from "../../domain/adapters/adapter.ts";
import {
  type ManagedLinkEvidence,
  type ManagedLinkTarget,
} from "../../domain/links/managed-link-schema.ts";
import {
  ReconciliationPlanSchema,
  planReconciliation,
  reconciliationNamespaces,
  type NamespaceDependencyResolution,
} from "./reconciliation.ts";
import type { DependencyResolution } from "../../domain/choices/dependency-resolution.ts";
import type { Namespace } from "../../domain/choices/choice-schema.ts";
import type { CatalogEntryOf, SkillCatalogEntry } from "../../domain/sources/catalog-schema.ts";
import { Destination } from "../../services/destination.ts";
import { generatedSkillRegistrationId } from "../../domain/generated/generated-skill.ts";
import { makeDestinationService } from "../../platform/filesystem/destination-observation.ts";

/** The address of a skill, as a catalog entry carries it. */
type SkillAddress = SkillCatalogEntry["address"];

const registrationId = "00000000-0000-4000-8000-000000000001";
const userNamespace = { _tag: "user" } satisfies Namespace;

const address = (name: string, owner: "shared" | "private" = "shared") =>
  ({
    kind: "skill",
    name,
    sourceRegistrationId:
      owner === "shared" ? registrationId : "00000000-0000-4000-8000-000000000002",
  }) satisfies SkillAddress;

const catalogEntry = (
  name: string,
  sourceDirectoryPath: string,
  owner: "shared" | "private" = "shared",
) =>
  ({
    activation: "default",
    address: address(name, owner),
    dependencies: [],
    description: `${name} description`,
    directoryPath: sourceDirectoryPath,
    frontmatter: { description: `${name} description`, name },
    projects: [],
    skillFilePath: `${sourceDirectoryPath}/SKILL.md`,
    sourcePath: `/sources/${owner}`,
    sourceRegistrationId: registrationId,
  }) satisfies SkillCatalogEntry;

const targetUser = (canonicalPath: string) =>
  ({ _tag: "user", canonicalPath }) satisfies ManagedLinkTarget;

const targetProject = (canonicalPath: string, projectName = "project") =>
  ({ _tag: "project-root", canonicalPath, projectName }) satisfies ManagedLinkTarget;

const resolution = (addresses: ReadonlyArray<SkillAddress>): DependencyResolution => ({
  groups: addresses.map((member) => ({ _tag: "selected", members: [member] })),
  requestBlockers: [],
});

const namespaceResolution = (namespace: Namespace, addresses: ReadonlyArray<SkillAddress>) =>
  ({ namespace, resolution: resolution(addresses) }) satisfies NamespaceDependencyResolution;

const evidence = (
  adapter: ManagedLinkEvidence["adapter"],
  target: ManagedLinkTarget,
  entry: SkillCatalogEntry,
) =>
  ({
    adapter,
    address: entry.address,
    sourceDirectoryPath: entry.directoryPath,
    sourceRegistrationId: entry.sourceRegistrationId,
    target,
  }) satisfies ManagedLinkEvidence;

it.layer(LiveTestLayer)("reconciliation planning", (planningIt) => {
  planningIt.effect("derives all target and adapter layouts and relative link creations", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const source = path.join(root, "source", "alpha");
        const home = path.join(root, "home");
        const project = path.join(root, "project");
        yield* fileSystem.makeDirectory(source, { recursive: true });
        yield* fileSystem.makeDirectory(home, { recursive: true });
        yield* fileSystem.makeDirectory(project, { recursive: true });
        const entry = catalogEntry("alpha", source);
        const before = yield* fileSystem.readDirectory(root);

        const plan = yield* planReconciliation({
          adapters: adapterDescriptors,
          catalogEntries: [entry],
          managedLinks: [],
          namespaces: reconciliationNamespaces(
            [
              namespaceResolution(userNamespace, [entry.address]),
              namespaceResolution({ _tag: "project", projectName: "project" }, [entry.address]),
            ],
            [targetUser(home), targetProject(project)],
          ),
        });

        const skillDirectories = [
          path.join(project, ".claude", "skills"),
          path.join(project, ".cline", "skills"),
          path.join(project, ".agents", "skills"),
          path.join(project, ".github", "skills"),
          path.join(project, ".cursor", "skills"),
          path.join(project, ".gemini", "skills"),
          path.join(project, ".opencode", "skills"),
          path.join(project, ".pi", "skills"),
          path.join(home, ".claude", "skills"),
          path.join(home, ".cline", "skills"),
          path.join(home, ".agents", "skills"),
          path.join(home, ".copilot", "skills"),
          path.join(home, ".cursor", "skills"),
          path.join(home, ".gemini", "skills"),
          path.join(home, ".config", "opencode", "skills"),
          path.join(home, ".pi", "agent", "skills"),
        ];
        const skillsOnly = {
          agent: "unsupported",
          hook: "unsupported",
          skill: "delivered",
        } as const;
        // Claude Code reads agents from a folder and hooks from its settings.
        const skillsAndAgents = { ...skillsOnly, agent: "delivered", hook: "delivered" } as const;
        // Codex reads the user's hooks only, from `~/.codex/hooks.json`.
        const skillsAndUserHooks = { ...skillsOnly, hook: "delivered" } as const;
        expect(
          plan.units.map((unit) => [unit.target.canonicalPath, unit.adapter, unit.delivery]),
        ).toEqual([
          [project, "claude", skillsAndAgents],
          [project, "cline", skillsOnly],
          [project, "codex", skillsOnly],
          [project, "copilot", skillsOnly],
          [project, "cursor", skillsOnly],
          [project, "gemini", skillsOnly],
          [project, "opencode", skillsOnly],
          [project, "pi", skillsOnly],
          [home, "claude", skillsAndAgents],
          [home, "cline", skillsOnly],
          [home, "codex", skillsAndUserHooks],
          [home, "copilot", skillsOnly],
          [home, "cursor", skillsOnly],
          [home, "gemini", skillsOnly],
          [home, "opencode", skillsOnly],
          [home, "pi", skillsOnly],
        ]);
        expect(plan.units.map((unit) => unit.actions[0])).toEqual(
          skillDirectories.map((directoryPath) => ({ _tag: "directory-create", directoryPath })),
        );
        expect(
          plan.units.flatMap((unit) =>
            unit.actions.flatMap((action) =>
              action._tag === "link-create" ? [action.relativeTarget] : [],
            ),
          ),
        ).toEqual(skillDirectories.map((directory) => path.relative(directory, source)));
        expect(yield* fileSystem.readDirectory(root)).toEqual(before);
        for (const skillDirectory of skillDirectories) {
          expect(yield* fileSystem.exists(skillDirectory)).toBe(false);
        }
        expect(Schema.decodeUnknownSync(ReconciliationPlanSchema)(plan)).toEqual(plan);
      }),
    ),
  );

  planningIt.effect(
    "keeps a verified relative managed link and retires absent stale evidence",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "tack-plan-test-",
          });
          const root = yield* fileSystem.realPath(temporaryRoot);
          const home = path.join(root, "home");
          const skillDirectory = path.join(home, ".cursor", "skills");
          const selectedSource = path.join(root, "source", "selected");
          const staleSource = path.join(root, "source", "stale");
          const returningSource = path.join(root, "source", "returning");
          yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
          yield* fileSystem.makeDirectory(selectedSource, { recursive: true });
          yield* fileSystem.makeDirectory(staleSource, { recursive: true });
          yield* fileSystem.makeDirectory(returningSource, { recursive: true });
          const selected = catalogEntry("selected", selectedSource);
          const stale = catalogEntry("stale", staleSource);
          const returning = catalogEntry("returning", returningSource);
          yield* fileSystem.symlink(
            path.relative(skillDirectory, selectedSource),
            path.join(skillDirectory, "selected"),
          );

          const plan = yield* planReconciliation({
            adapters: [adapterDescriptor("cursor")],
            catalogEntries: [selected, stale, returning],
            managedLinks: [
              evidence("cursor", targetUser(home), selected),
              evidence("cursor", targetUser(home), stale),
              evidence("cursor", targetUser(home), returning),
            ],
            namespaces: reconciliationNamespaces(
              [namespaceResolution(userNamespace, [selected.address, returning.address])],
              [targetUser(home)],
            ),
          });

          expect(plan.units[0]?.actions).toMatchObject([
            { _tag: "evidence-retire", evidence: { address: { name: "stale" } } },
            { _tag: "link-create", evidence: { address: { name: "returning" } } },
          ]);
          expect(plan.units[0]?.conflicts).toEqual([]);
        }),
      ),
  );

  planningIt.effect(
    "maintains a disabled adapter's folder only where an enabled adapter's harness keeps its links",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "tack-plan-test-",
          });
          const root = yield* fileSystem.realPath(temporaryRoot);
          const kept = targetProject(path.join(root, "kept"), "kept");
          const fresh = targetProject(path.join(root, "fresh"), "fresh");
          const codexFolder = path.join(kept.canonicalPath, ".agents", "skills");
          yield* fileSystem.makeDirectory(codexFolder, { recursive: true });
          yield* fileSystem.makeDirectory(fresh.canonicalPath, { recursive: true });
          const [still, gone, added] = yield* Effect.forEach(["still", "gone", "added"], (name) =>
            Effect.gen(function* () {
              const source = path.join(root, "source", name);
              yield* fileSystem.makeDirectory(source, { recursive: true });
              return catalogEntry(name, source);
            }),
          );
          if (still === undefined || gone === undefined || added === undefined)
            throw new Error("Expected three entries.");
          for (const entry of [still, gone]) {
            yield* fileSystem.symlink(
              path.relative(codexFolder, entry.directoryPath),
              path.join(codexFolder, entry.address.name),
            );
          }
          const selected = [still.address, added.address];

          const plan = yield* planReconciliation({
            adapters: [adapterDescriptor("cursor")],
            catalogEntries: [still, gone, added],
            managedLinks: [evidence("codex", kept, still), evidence("codex", kept, gone)],
            namespaces: [
              ...reconciliationNamespaces(
                [namespaceResolution({ _tag: "project", projectName: "kept" }, selected)],
                [kept],
              ),
              ...reconciliationNamespaces(
                [namespaceResolution({ _tag: "project", projectName: "fresh" }, selected)],
                [fresh],
              ),
            ],
          });

          // Cursor reads `.agents/skills`: where it keeps Codex links, sync adds and prunes there.
          expect(
            plan.units.map((unit) => [path.basename(unit.target.canonicalPath), unit.adapter]),
          ).toEqual([
            ["fresh", "cursor"],
            ["kept", "codex"],
            ["kept", "cursor"],
          ]);
          const codex = plan.units[1];
          expect(codex?.keptBy).toEqual(["cursor"]);
          expect(codex?.delivery).toEqual({
            agent: "unsupported",
            hook: "unsupported",
            skill: "delivered",
          });
          expect(
            codex?.actions.flatMap((action) =>
              action._tag === "link-create" || action._tag === "link-remove"
                ? [[action._tag, action.evidence.address.name]]
                : [],
            ),
          ).toEqual([
            ["link-remove", "gone"],
            ["link-create", "added"],
          ]);
          expect(plan.units[0]?.keptBy).toBeUndefined();
          expect(Schema.decodeUnknownSync(ReconciliationPlanSchema)(plan)).toEqual(plan);
        }),
      ),
  );

  planningIt.effect(
    "plans a kept unit for its kept kinds only, never the agents it removed or a hook",
    () =>
      Effect.gen(function* () {
        const target = targetProject("/work/agents");
        const skill = catalogEntry("still", "/sources/still");
        const agent = {
          activation: "default",
          address: { kind: "agent", name: "reviewer", sourceRegistrationId: registrationId },
          dependencies: [],
          description: "Reviews a change.",
          directoryPath: "/sources/agents",
          filePath: "/sources/agents/reviewer.md",
          frontmatter: {},
          projects: [],
          sourcePath: "/sources/shared",
          sourceRegistrationId: registrationId,
        } satisfies CatalogEntryOf<"agent">;
        // Cursor reads `.claude/skills` but not `.claude/agents`: only the skill link was kept.
        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("cursor")],
          catalogEntries: [skill, agent],
          managedLinks: [evidence("claude", target, skill)],
          namespaces: [
            {
              namespace: { _tag: "project", projectName: "project" },
              resolution: {
                groups: [{ _tag: "selected", members: [skill.address, agent.address] }],
                requestBlockers: [],
              },
              targets: [target],
            },
          ],
        });
        const claude = plan.units.find((unit) => unit.adapter === "claude");
        expect(claude?.keptBy).toEqual(["cursor"]);
        expect(claude?.delivery.agent).toBe("unsupported");
        // Claude Code is disabled: it keeps a link another harness reads, and writes no hook.
        expect(claude?.delivery.hook).toBe("unsupported");
        expect(
          claude?.actions.flatMap((action) =>
            "evidence" in action ? [action.evidence.address.kind] : [],
          ),
        ).not.toContain("agent");
      }),
  );

  planningIt.effect.each([
    {
      case: "Codex is enabled and the sync names only cursor",
      enabled: ["codex", "cursor"],
      only: "cursor",
    },
    {
      case: "Cursor keeps Codex links and the sync names only claude",
      enabled: ["claude", "cursor"],
      only: "claude",
    },
  ] as const)("plans no Codex unit when $case", ({ enabled, only }) =>
    Effect.gen(function* () {
      const target = targetProject("/work/narrowed");
      const entry = catalogEntry("still", "/sources/still");
      const plan = yield* planReconciliation({
        adapters: [adapterDescriptor(only)],
        catalogEntries: [entry],
        enabledAdapters: enabled,
        managedLinks: [evidence("codex", target, entry)],
        namespaces: reconciliationNamespaces(
          [namespaceResolution({ _tag: "project", projectName: "project" }, [entry.address])],
          [target],
        ),
      });
      expect(plan.units.map((unit) => unit.adapter)).not.toContain("codex");
    }),
  );

  planningIt.effect("removes verified stale links and rewires a relocated selected source", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const home = path.join(root, "home");
        const skillDirectory = path.join(home, ".cursor", "skills");
        const oldSource = path.join(root, "source", "old");
        const newSource = path.join(root, "source", "new");
        const staleSource = path.join(root, "source", "stale");
        yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
        yield* fileSystem.makeDirectory(oldSource, { recursive: true });
        yield* fileSystem.makeDirectory(newSource, { recursive: true });
        yield* fileSystem.makeDirectory(staleSource, { recursive: true });
        const old = catalogEntry("moving", oldSource);
        const moved = catalogEntry("moving", newSource);
        const stale = catalogEntry("stale", staleSource);
        yield* fileSystem.symlink(
          path.relative(skillDirectory, oldSource),
          path.join(skillDirectory, "moving"),
        );
        yield* fileSystem.symlink(
          path.relative(skillDirectory, staleSource),
          path.join(skillDirectory, "stale"),
        );

        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("cursor")],
          catalogEntries: [moved],
          managedLinks: [
            evidence("cursor", targetUser(home), old),
            evidence("cursor", targetUser(home), stale),
          ],
          namespaces: reconciliationNamespaces(
            [namespaceResolution(userNamespace, [moved.address])],
            [targetUser(home)],
          ),
        });

        expect(plan.units[0]?.actions.map((action) => action._tag)).toEqual([
          "link-remove",
          "link-remove",
          "link-create",
        ]);
        expect(plan.units[0]?.actions[2]).toMatchObject({
          _tag: "link-create",
          evidence: { sourceDirectoryPath: newSource },
          relativeTarget: path.relative(skillDirectory, newSource),
        });
      }),
    ),
  );

  planningIt.effect(
    "preserves absolute, drifted and differing links and adopts an unrecorded one exactly Tack's",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "tack-plan-test-",
          });
          const root = yield* fileSystem.realPath(temporaryRoot);
          const home = path.join(root, "home");
          const skillDirectory = path.join(home, ".cursor", "skills");
          const source = path.join(root, "source", "skill");
          const other = path.join(root, "source", "other");
          yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
          yield* fileSystem.makeDirectory(source, { recursive: true });
          yield* fileSystem.makeDirectory(other, { recursive: true });
          const absolute = catalogEntry("absolute", source);
          const drifted = catalogEntry("drifted", source);
          const exact = catalogEntry("exact", source);
          const foreign = catalogEntry("foreign", source);
          const spelled = catalogEntry("spelled", source);
          const tackText = path.relative(skillDirectory, source);
          yield* fileSystem.symlink(source, path.join(skillDirectory, "absolute"));
          yield* fileSystem.symlink(
            path.relative(skillDirectory, other),
            path.join(skillDirectory, "drifted"),
          );
          yield* fileSystem.symlink(tackText, path.join(skillDirectory, "exact"));
          yield* fileSystem.symlink(
            path.relative(skillDirectory, other),
            path.join(skillDirectory, "foreign"),
          );
          // It resolves to the source, but its text is not the text Tack writes.
          yield* fileSystem.symlink(`./${tackText}`, path.join(skillDirectory, "spelled"));

          const plan = yield* planReconciliation({
            adapters: [adapterDescriptor("cursor")],
            catalogEntries: [absolute, drifted, exact, foreign, spelled],
            managedLinks: [
              evidence("cursor", targetUser(home), absolute),
              evidence("cursor", targetUser(home), drifted),
            ],
            namespaces: reconciliationNamespaces(
              [
                namespaceResolution(userNamespace, [
                  absolute.address,
                  drifted.address,
                  exact.address,
                  foreign.address,
                  spelled.address,
                ]),
              ],
              [targetUser(home)],
            ),
          });

          expect(plan.units[0]?.actions).toEqual([
            {
              _tag: "link-adopt",
              destinationPath: path.join(skillDirectory, "exact"),
              evidence: evidence("cursor", targetUser(home), exact),
              relativeTarget: tackText,
            },
          ]);
          expect(plan.units[0]?.summary).toMatchObject({ adopt: 1, conflict: 4, create: 0 });
          expect(plan.units[0]?.conflicts.map((conflict) => conflict._tag)).toEqual([
            "managed-link-drift",
            "managed-link-drift",
            "foreign-destination",
            "foreign-destination",
          ]);
          expect(
            plan.units[0]?.conflicts.flatMap((conflict) =>
              conflict._tag === "foreign-destination" ? [conflict.expectedTarget] : [],
            ),
          ).toEqual([tackText, tackText]);
          expect(
            plan.units[0]?.conflicts.find(
              (conflict) =>
                conflict._tag === "managed-link-drift" &&
                conflict.destinationPath.endsWith("absolute"),
            ),
          ).toMatchObject({ observation: { _tag: "absolute-link", rawTarget: source } });
        }),
      ),
  );

  planningIt.effect("preserves recorded and unrecorded dangling relative links", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const home = path.join(root, "home");
        const skillDirectory = path.join(home, ".cursor", "skills");
        yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
        const recorded = catalogEntry("recorded", path.join(root, "missing", "recorded"));
        const foreign = catalogEntry("foreign", path.join(root, "missing", "foreign"));
        yield* fileSystem.symlink(
          "../../../missing/recorded",
          path.join(skillDirectory, "recorded"),
        );
        yield* fileSystem.symlink("../../../missing/foreign", path.join(skillDirectory, "foreign"));

        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("cursor")],
          catalogEntries: [recorded, foreign],
          managedLinks: [evidence("cursor", targetUser(home), recorded)],
          namespaces: reconciliationNamespaces(
            [namespaceResolution(userNamespace, [recorded.address, foreign.address])],
            [targetUser(home)],
          ),
        });

        expect(plan.units[0]?.actions).toEqual([]);
        expect(plan.units[0]?.conflicts).toMatchObject([
          {
            _tag: "foreign-destination",
            observation: { _tag: "unresolved-relative-link" },
          },
          {
            _tag: "managed-link-drift",
            observation: { _tag: "unresolved-relative-link" },
          },
        ]);
      }),
    ),
  );

  planningIt.effect(
    "releases a recorded link changed outside Tack once its resource is no longer selected",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "tack-plan-test-",
          });
          const root = yield* fileSystem.realPath(temporaryRoot);
          const home = path.join(root, "home");
          const skillDirectory = path.join(home, ".cursor", "skills");
          const elsewhere = path.join(root, "elsewhere");
          yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
          yield* fileSystem.makeDirectory(elsewhere, { recursive: true });
          const entries = Object.fromEntries(
            ["absent", "dangling", "kept", "moved", "owned"].map((name) => [
              name,
              catalogEntry(name, path.join(root, "source", name)),
            ]),
          );
          for (const entry of Object.values(entries)) {
            yield* fileSystem.makeDirectory(entry.directoryPath, { recursive: true });
          }
          const linkTo = (name: string, target: string) =>
            fileSystem.symlink(target, path.join(skillDirectory, name));
          yield* linkTo("dangling", "../../../missing/dangling");
          yield* linkTo("kept", path.relative(skillDirectory, elsewhere));
          yield* linkTo("moved", path.relative(skillDirectory, elsewhere));
          yield* linkTo("owned", path.relative(skillDirectory, entries["owned"]!.directoryPath));

          const plan = yield* planReconciliation({
            adapters: [adapterDescriptor("cursor")],
            catalogEntries: Object.values(entries),
            managedLinks: Object.values(entries).map((entry) =>
              evidence("cursor", targetUser(home), entry),
            ),
            namespaces: reconciliationNamespaces(
              [namespaceResolution(userNamespace, [entries["kept"]!.address])],
              [targetUser(home)],
            ),
          });

          expect(plan.units[0]?.actions).toMatchObject([
            {
              _tag: "evidence-retire",
              evidence: { address: { name: "absent" } },
              reason: "absent",
            },
            {
              _tag: "evidence-retire",
              evidence: { address: { name: "dangling" } },
              reason: "released",
            },
            {
              _tag: "evidence-retire",
              evidence: { address: { name: "moved" } },
              reason: "released",
            },
            { _tag: "link-remove", evidence: { address: { name: "owned" } }, reason: "deselected" },
          ]);
          expect(plan.units[0]?.conflicts).toMatchObject([
            { _tag: "managed-link-drift", evidence: { address: { name: "kept" } } },
          ]);
          expect(plan.units[0]?.summary).toEqual({
            adopt: 0,
            blocked: 0,
            collision: 0,
            conflict: 1,
            create: 0,
            release: 2,
            remove: 1,
            retire: 1,
          });
          expect(Schema.decodeUnknownSync(ReconciliationPlanSchema)(plan)).toEqual(plan);
        }),
      ),
  );

  planningIt.effect("keeps a changed link a drift conflict while its name is a collision", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const home = path.join(root, "home");
        const skillDirectory = path.join(home, ".cursor", "skills");
        const elsewhere = path.join(root, "elsewhere");
        yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
        yield* fileSystem.makeDirectory(elsewhere, { recursive: true });
        const shared = catalogEntry("same", path.join(root, "shared", "same"));
        const owned = catalogEntry("same", path.join(root, "private", "same"), "private");
        yield* fileSystem.symlink(
          path.relative(skillDirectory, elsewhere),
          path.join(skillDirectory, "same"),
        );

        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("cursor")],
          catalogEntries: [shared, owned],
          managedLinks: [evidence("cursor", targetUser(home), shared)],
          namespaces: reconciliationNamespaces(
            [namespaceResolution(userNamespace, [shared.address, owned.address])],
            [targetUser(home)],
          ),
        });

        expect(plan.units[0]?.actions).toEqual([]);
        expect(plan.units[0]?.collisions).toHaveLength(1);
        expect(plan.units[0]?.conflicts).toMatchObject([{ _tag: "managed-link-drift" }]);
      }),
    ),
  );

  planningIt.effect("leaves out of a project what the same adapter links for the user", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fileSystem.realPath(
          yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-plan-test-" }),
        );
        const project = path.join(root, "project");
        const skillDirectory = path.join(project, ".claude", "skills");
        yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
        const [alpha, beta, lint, review, otherReview] = [
          catalogEntry("alpha", path.join(root, "shared", "alpha")),
          catalogEntry("beta", path.join(root, "shared", "beta")),
          catalogEntry("lint", path.join(root, "shared", "lint")),
          catalogEntry("review", path.join(root, "shared", "review")),
          catalogEntry("review", path.join(root, "private", "review"), "private"),
        ];
        const entries = [alpha, beta, lint, review, otherReview];
        for (const entry of entries)
          yield* fileSystem.makeDirectory(entry.directoryPath, { recursive: true });
        // The project linked beta before the user picked it.
        yield* fileSystem.symlink(
          path.relative(skillDirectory, beta.directoryPath),
          path.join(skillDirectory, "beta"),
        );

        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("claude"), adapterDescriptor("codex")],
          catalogEntries: entries,
          managedLinks: [evidence("claude", targetProject(project), beta)],
          namespaces: reconciliationNamespaces(
            [
              namespaceResolution(
                { _tag: "project", projectName: "project" },
                entries.map((entry) => entry.address),
              ),
            ],
            [targetProject(project)],
          ),
          // Only Claude links them for the user; a review of another source keeps its collision,
          // and the user's lint of another source leaves the project's own lint linked.
          userLinks: [alpha.address, beta.address, review.address, address("lint", "private")].map(
            (linked) => ({ adapter: "claude", address: linked }),
          ),
        });

        const [claude, codex] = plan.units;
        expect(claude?.linkedForUser).toEqual([alpha.address, beta.address]);
        expect(claude?.actions).toMatchObject([
          {
            _tag: "link-remove",
            evidence: { address: { name: "beta" } },
            reason: "linked-for-user",
          },
          { _tag: "link-create", evidence: { address: { name: "lint" } } },
        ]);
        expect(claude?.collisions).toMatchObject([{ name: "review" }]);
        expect(codex).not.toHaveProperty("linkedForUser");
        expect(
          codex?.actions.flatMap((action) =>
            action._tag === "link-create" ? [action.evidence.address.name] : [],
          ),
        ).toEqual(["alpha", "beta", "lint"]);
      }),
    ),
  );

  planningIt.effect("links a namespace's generated skill into each of its targets only", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fileSystem.realPath(
          yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-plan-test-" }),
        );
        const [main, worktree, other] = ["main", "worktree", "other"].map((name) =>
          path.join(root, name),
        );
        const generated = catalogEntry(
          "team-guidance-tk",
          path.join(root, "state", "team-guidance-tk"),
        );
        yield* fileSystem.makeDirectory(generated.directoryPath, { recursive: true });
        const project = { _tag: "project", projectName: "shop" } as const;

        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("claude")],
          catalogEntries: [],
          managedLinks: [],
          namespaces: reconciliationNamespaces(
            [
              { ...namespaceResolution(project, []), generated: [generated] },
              namespaceResolution({ _tag: "project", projectName: "other" }, []),
            ],
            [
              targetProject(main!, "shop"),
              targetProject(worktree!, "shop"),
              targetProject(other!, "other"),
            ],
          ),
          // The user's link of the same address never takes the project's generated skill away.
          userLinks: [{ adapter: "claude", address: generated.address }],
        });

        expect(
          plan.units.map((unit) => [
            unit.target.canonicalPath,
            unit.actions.flatMap((action) =>
              action._tag === "link-create" ? [action.evidence.address.name] : [],
            ),
          ]),
        ).toEqual([
          [other, []],
          [main, ["team-guidance-tk"]],
          [worktree, ["team-guidance-tk"]],
        ]);
        expect(plan.namespaceResolutions).not.toContainEqual(
          expect.objectContaining({ generated: expect.anything() }),
        );
      }),
    ),
  );

  planningIt.effect.each(["deselected", "removed from its source"] as const)(
    "releases the three adapter links of a skill moved into the repository once it is %s",
    (change) =>
      Effect.scoped(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "tack-plan-test-",
          });
          const root = yield* fileSystem.realPath(temporaryRoot);
          const repository = path.join(root, "repository");
          const target = targetProject(repository, "tack");
          const tackGit = catalogEntry(
            "tack-git",
            path.join(root, "personal-brain", "skills", "tack-git"),
          );
          yield* fileSystem.makeDirectory(tackGit.directoryPath, { recursive: true });
          yield* fileSystem.makeDirectory(path.join(repository, ".ai", "skills", "tack-git"), {
            recursive: true,
          });
          const adapters = ["claude", "codex", "cursor"] as const;
          const links = [".claude", ".agents", ".cursor"].map((directory) =>
            path.join(repository, directory, "skills", "tack-git"),
          );
          for (const link of links) {
            yield* fileSystem.makeDirectory(path.dirname(link), { recursive: true });
            yield* fileSystem.symlink("../../.ai/skills/tack-git", link);
          }

          const plan = yield* planReconciliation({
            adapters: adapters.map(adapterDescriptor),
            catalogEntries: change === "deselected" ? [tackGit] : [],
            managedLinks: adapters.map((adapter) => evidence(adapter, target, tackGit)),
            namespaces: reconciliationNamespaces(
              [namespaceResolution({ _tag: "project", projectName: "tack" }, [])],
              [target],
            ),
          });

          expect(plan.units.map((unit) => [unit.actions, unit.conflicts])).toEqual(
            links.map((destinationPath, index) => [
              [
                {
                  _tag: "evidence-retire",
                  destinationPath,
                  evidence: evidence(adapters[index]!, target, tackGit),
                  reason: "released",
                },
              ],
              [],
            ]),
          );
        }),
      ),
  );

  planningIt.effect("preserves real file and directory destinations", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const home = path.join(root, "home");
        const skillDirectory = path.join(home, ".cursor", "skills");
        const source = path.join(root, "source");
        yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
        yield* fileSystem.makeDirectory(source, { recursive: true });
        yield* fileSystem.writeFileString(path.join(skillDirectory, "file"), "operator-owned");
        yield* fileSystem.makeDirectory(path.join(skillDirectory, "directory"));
        const fileEntry = catalogEntry("file", source);
        const directoryEntry = catalogEntry("directory", source);

        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("cursor")],
          catalogEntries: [fileEntry, directoryEntry],
          managedLinks: [],
          namespaces: reconciliationNamespaces(
            [namespaceResolution(userNamespace, [fileEntry.address, directoryEntry.address])],
            [targetUser(home)],
          ),
        });

        expect(plan.units[0]?.actions).toEqual([]);
        expect(plan.units[0]?.conflicts).toMatchObject([
          { _tag: "foreign-destination", observation: { entryType: "directory" } },
          { _tag: "foreign-destination", observation: { entryType: "file" } },
        ]);
        expect(yield* fileSystem.readFileString(path.join(skillDirectory, "file"))).toBe(
          "operator-owned",
        );
      }),
    ),
  );

  planningIt.effect("states which selected kinds each adapter delivers", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const home = path.join(root, "home");
        const agentFile = path.join(root, "source", "agents", "ship.md");
        yield* fileSystem.makeDirectory(home, { recursive: true });
        const agent = {
          activation: "default",
          address: { kind: "agent", name: "ship", sourceRegistrationId: registrationId },
          dependencies: [],
          description: "Ship it",
          directoryPath: path.dirname(agentFile),
          filePath: agentFile,
          frontmatter: { name: "ship", description: "Ship it" },
          projects: [],
          sourcePath: path.join(root, "source"),
          sourceRegistrationId: registrationId,
        } satisfies CatalogEntryOf<"agent">;
        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("claude"), adapterDescriptor("cursor")],
          catalogEntries: [agent],
          managedLinks: [],
          namespaces: [
            {
              namespace: userNamespace,
              resolution: {
                groups: [{ _tag: "selected", members: [agent.address] }],
                requestBlockers: [],
              },
              targets: [targetUser(home)],
            },
          ],
        });

        expect(plan.units).toMatchObject([
          {
            actions: [
              { _tag: "directory-create", directoryPath: path.join(home, ".claude", "agents") },
              {
                _tag: "link-create",
                destinationPath: path.join(home, ".claude", "agents", "ship.md"),
              },
            ],
            adapter: "claude",
            delivery: { agent: "delivered", skill: "delivered" },
          },
          {
            actions: [],
            adapter: "cursor",
            delivery: { agent: "unsupported", hook: "unsupported", skill: "delivered" },
          },
        ]);
      }),
    ),
  );

  planningIt.effect(
    "blocks a link when the platform cannot derive a non-empty relative target",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "tack-plan-test-",
          });
          const root = yield* fileSystem.realPath(temporaryRoot);
          const home = path.join(root, "home");
          const skillDirectory = path.join(home, ".cursor", "skills");
          const entry = catalogEntry("self", skillDirectory);
          const plan = yield* planReconciliation({
            adapters: [adapterDescriptor("cursor")],
            catalogEntries: [entry],
            managedLinks: [],
            namespaces: reconciliationNamespaces(
              [namespaceResolution(userNamespace, [entry.address])],
              [targetUser(home)],
            ),
          });

          expect(plan.units[0]).toMatchObject({
            actions: [],
            conflicts: [{ _tag: "relative-target-unavailable" }],
          });
        }),
      ),
  );

  planningIt.effect("cleans a verified collision while planning unrelated skills", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const home = path.join(root, "home");
        const skillDirectory = path.join(home, ".cursor", "skills");
        const sharedSource = path.join(root, "source", "shared-same");
        const privateSource = path.join(root, "source", "private-same");
        const healthySource = path.join(root, "source", "healthy");
        yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
        yield* fileSystem.makeDirectory(sharedSource, { recursive: true });
        yield* fileSystem.makeDirectory(privateSource, { recursive: true });
        yield* fileSystem.makeDirectory(healthySource, { recursive: true });
        const shared = catalogEntry("same", sharedSource);
        const privateEntry = catalogEntry("same", privateSource, "private");
        const healthy = catalogEntry("healthy", healthySource);
        yield* fileSystem.symlink(
          path.relative(skillDirectory, sharedSource),
          path.join(skillDirectory, "same"),
        );

        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("cursor")],
          catalogEntries: [privateEntry, healthy, shared],
          managedLinks: [evidence("cursor", targetUser(home), shared)],
          namespaces: reconciliationNamespaces(
            [
              namespaceResolution(userNamespace, [
                shared.address,
                privateEntry.address,
                healthy.address,
              ]),
            ],
            [targetUser(home)],
          ),
        });

        expect(plan.units[0]?.collisions).toEqual([
          { addresses: [shared.address, privateEntry.address], name: "same" },
        ]);
        expect(plan.units[0]?.actions.map((action) => action._tag)).toEqual([
          "link-remove",
          "link-create",
        ]);
        expect(plan.units[0]?.actions[1]).toMatchObject({
          _tag: "link-create",
          evidence: { address: { name: "healthy" } },
        });
      }),
    ),
  );

  planningIt.effect("reports every name collision of a unit in name order", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fileSystem.realPath(
          yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-plan-test-" }),
        );
        const home = path.join(root, "home");
        yield* fileSystem.makeDirectory(path.join(home, ".cursor", "skills"), { recursive: true });
        const entries = (["zeta", "alpha"] as const).flatMap((name) => [
          catalogEntry(name, path.join(root, "shared", name)),
          catalogEntry(name, path.join(root, "private", name), "private"),
        ]);
        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("cursor")],
          catalogEntries: entries,
          managedLinks: [],
          namespaces: reconciliationNamespaces(
            [
              namespaceResolution(
                userNamespace,
                entries.map((entry) => entry.address),
              ),
            ],
            [targetUser(home)],
          ),
        });

        expect(plan.units[0]?.collisions.map((collision) => collision.name)).toEqual([
          "alpha",
          "zeta",
        ]);
        expect(plan.units[0]?.actions.filter((action) => action._tag === "link-create")).toEqual(
          [],
        );
      }),
    ),
  );

  planningIt.effect(
    "names an unhealthy source or a quarantine as the reason a link is removed",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fileSystem.realPath(
            yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-plan-test-" }),
          );
          const home = path.join(root, "home");
          const skillDirectory = path.join(home, ".cursor", "skills");
          const unhealthyId = "00000000-0000-4000-8000-000000000002";
          const broken = {
            ...catalogEntry("broken", path.join(root, "source", "broken"), "private"),
            sourceRegistrationId: unhealthyId,
          };
          const dropped = catalogEntry("dropped", path.join(root, "source", "dropped"));
          const faulty = catalogEntry("faulty", path.join(root, "source", "faulty"));
          yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
          for (const entry of [broken, dropped, faulty]) {
            yield* fileSystem.makeDirectory(entry.directoryPath, { recursive: true });
            yield* fileSystem.symlink(
              path.relative(skillDirectory, entry.directoryPath),
              path.join(skillDirectory, entry.address.name),
            );
          }

          const plan = yield* planReconciliation({
            adapters: [adapterDescriptor("cursor")],
            catalogEntries: [dropped],
            managedLinks: [broken, dropped, faulty].map((entry) =>
              evidence("cursor", targetUser(home), entry),
            ),
            namespaces: reconciliationNamespaces(
              [namespaceResolution(userNamespace, [])],
              [targetUser(home)],
            ),
            quarantinedAddresses: [faulty.address],
            unhealthySourceIds: [unhealthyId],
          });

          expect(plan.units[0]?.actions).toMatchObject([
            {
              _tag: "link-remove",
              evidence: { address: { name: "broken" } },
              reason: "source-unhealthy",
            },
            {
              _tag: "link-remove",
              evidence: { address: { name: "dropped" } },
              reason: "deselected",
            },
            {
              _tag: "link-remove",
              evidence: { address: { name: "faulty" } },
              reason: "quarantined",
            },
          ]);
          expect(Schema.decodeUnknownSync(ReconciliationPlanSchema)(plan)).toEqual(plan);
        }),
      ),
  );

  planningIt.effect("names the blocker of a link removed because its dependency is blocked", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const home = path.join(root, "home");
        const skillDirectory = path.join(home, ".cursor", "skills");
        const requesterSource = path.join(root, "source", "requester");
        const healthySource = path.join(root, "source", "healthy");
        yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
        yield* fileSystem.makeDirectory(requesterSource, { recursive: true });
        yield* fileSystem.makeDirectory(healthySource, { recursive: true });
        const requester = catalogEntry("requester", requesterSource);
        const healthy = catalogEntry("healthy", healthySource);
        yield* fileSystem.symlink(
          path.relative(skillDirectory, requesterSource),
          path.join(skillDirectory, "requester"),
        );
        const blocker = {
          _tag: "required-missing",
          dependency: { kind: "skill", name: "missing", source: "source" },
          requester: requester.address,
        } as const;

        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("cursor")],
          catalogEntries: [requester, healthy],
          managedLinks: [evidence("cursor", targetUser(home), requester)],
          namespaces: reconciliationNamespaces(
            [
              {
                namespace: userNamespace,
                resolution: {
                  groups: [
                    { _tag: "blocked", blockers: [blocker], members: [requester.address] },
                    { _tag: "selected", members: [healthy.address] },
                  ],
                  requestBlockers: [],
                },
              },
            ],
            [targetUser(home)],
          ),
        });

        expect(plan.units[0]?.actions).toContainEqual(
          expect.objectContaining({
            _tag: "link-remove",
            blockers: [blocker],
            reason: "blocked",
          }),
        );
        expect(plan.units[0]?.summary).toEqual({
          adopt: 0,
          blocked: 1,
          collision: 0,
          conflict: 0,
          create: 1,
          release: 0,
          remove: 1,
          retire: 0,
        });
        expect(Schema.decodeUnknownSync(ReconciliationPlanSchema)(plan)).toEqual(plan);
      }),
    ),
  );

  planningIt.effect("keeps empty namespaces inert", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const plan = yield* planReconciliation({
          adapters: [adapterDescriptor("codex")],
          catalogEntries: [],
          managedLinks: [],
          namespaces: reconciliationNamespaces(
            [namespaceResolution({ _tag: "project", projectName: "project" }, [])],
            [targetProject(path.join(root, "project")), targetUser(path.join(root, "home"))],
          ),
        });

        expect(plan.units).toMatchObject([{ actions: [], conflicts: [] }]);
      }),
    ),
  );

  planningIt.effect("normalizes permutations and isolates destination observation failures", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
          prefix: "tack-plan-test-",
        });
        const root = yield* fileSystem.realPath(temporaryRoot);
        const home = path.join(root, "home");
        const project = path.join(root, "project");
        const source = path.join(root, "source", "alpha");
        yield* fileSystem.makeDirectory(home, { recursive: true });
        yield* fileSystem.makeDirectory(project, { recursive: true });
        yield* fileSystem.makeDirectory(source, { recursive: true });
        const entry = catalogEntry("alpha", source);
        const resolutions = [
          namespaceResolution(userNamespace, [entry.address]),
          namespaceResolution({ _tag: "project", projectName: "project" }, [entry.address]),
        ];
        const targets = [targetUser(home), targetProject(project)];
        const input = {
          adapters: adapterDescriptors,
          catalogEntries: [entry],
          managedLinks: [],
          namespaces: reconciliationNamespaces(resolutions, targets),
        } as const;
        const cursorDirectory = path.join(home, ".cursor", "skills");
        const platformError = PlatformError.badArgument({ module: "test", method: "readLink" });
        const withFailure = <A, E>(
          effect: Effect.Effect<A, E, Destination | FileSystem.FileSystem | Path.Path>,
        ) =>
          effect.pipe(
            Effect.provideService(
              Destination,
              makeDestinationService(
                {
                  ...fileSystem,
                  readLink: (candidate) =>
                    candidate === cursorDirectory
                      ? Effect.fail(platformError)
                      : fileSystem.readLink(candidate),
                  stat: (candidate) =>
                    candidate === cursorDirectory
                      ? Effect.fail(platformError)
                      : fileSystem.stat(candidate),
                },
                path,
              ),
            ),
            Effect.provideService(FileSystem.FileSystem, {
              ...fileSystem,
              readLink: (candidate) =>
                candidate === cursorDirectory
                  ? Effect.fail(platformError)
                  : fileSystem.readLink(candidate),
              stat: (candidate) =>
                candidate === cursorDirectory
                  ? Effect.fail(platformError)
                  : fileSystem.stat(candidate),
            }),
          );

        const forward = yield* withFailure(planReconciliation(input));
        const reversed = yield* withFailure(
          planReconciliation({
            ...input,
            adapters: [...input.adapters].reverse(),
            catalogEntries: [...input.catalogEntries].reverse(),
            namespaces: reconciliationNamespaces(
              [...resolutions].reverse(),
              [...targets].reverse(),
            ),
          }),
        );

        expect(reversed).toEqual(forward);
        expect(
          forward.units.find(
            (unit) => unit.adapter === "cursor" && unit.target.canonicalPath === home,
          )?.conflicts,
        ).toMatchObject([{ _tag: "destination-directory-conflict" }]);
        // Every user and project unit plans its links except the one whose observation failed.
        expect(forward.units.filter((unit) => unit.actions.length > 0)).toHaveLength(
          adapterDescriptors.length * targets.length - 1,
        );
      }),
    ),
  );

  planningIt.effect(
    "plans only one source's destinations, and the generated skills, when a source is named",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporaryRoot = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "tack-plan-test-",
          });
          const root = yield* fileSystem.realPath(temporaryRoot);
          const home = path.join(root, "home");
          const skillDirectory = path.join(home, ".cursor", "skills");
          yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
          const directory = (name: string) => path.join(root, "source", name);
          for (const name of ["alpha", "beta", "gamma", "gamma-private", "kept", "left", "held"])
            yield* fileSystem.makeDirectory(directory(name), { recursive: true });
          // The shared source is the one named; the private source is another.
          const alpha = catalogEntry("alpha", directory("alpha"));
          const beta = catalogEntry("beta", directory("beta"), "private");
          const gamma = catalogEntry("gamma", directory("gamma"));
          const gammaPrivate = catalogEntry("gamma", directory("gamma-private"), "private");
          const kept = catalogEntry("kept", directory("kept"));
          const left = catalogEntry("left", directory("left"), "private");
          const held = catalogEntry("held", directory("held"), "private");
          const generated = {
            ...catalogEntry("team-guidance-tk", directory("kept")),
            address: {
              kind: "skill",
              name: "team-guidance-tk",
              sourceRegistrationId: generatedSkillRegistrationId,
            },
          } satisfies SkillCatalogEntry;
          const blocker = {
            _tag: "required-missing",
            dependency: { kind: "skill", name: "missing", source: "source" },
            requester: held.address,
          } as const;
          const input = {
            adapters: [adapterDescriptor("cursor")],
            catalogEntries: [alpha, beta, gamma, gammaPrivate, kept, left, held],
            // Each source has a link whose resource is no longer selected.
            managedLinks: [
              evidence("cursor", targetUser(home), kept),
              evidence("cursor", targetUser(home), left),
            ],
            namespaces: reconciliationNamespaces(
              [
                {
                  namespace: userNamespace,
                  generated: [generated],
                  resolution: {
                    groups: [
                      ...[alpha, beta, gamma, gammaPrivate].map(
                        (entry): DependencyResolution["groups"][number] => ({
                          _tag: "selected",
                          members: [entry.address],
                        }),
                      ),
                      { _tag: "blocked", blockers: [blocker], members: [held.address] } as const,
                    ],
                    requestBlockers: [],
                  },
                },
              ],
              [targetUser(home)],
            ),
          };

          const whole = yield* planReconciliation(input);
          const plan = yield* planReconciliation({
            ...input,
            sourceRegistrationId: registrationId,
          });

          const names = (unit: (typeof plan.units)[number] | undefined) =>
            unit?.actions.map((action) =>
              action._tag === "directory-create"
                ? action._tag
                : `${action._tag} ${action.evidence.address.name}`,
            );
          expect(names(whole.units[0])).toEqual([
            "evidence-retire kept",
            "evidence-retire left",
            "link-create alpha",
            "link-create beta",
            "link-create team-guidance-tk",
          ]);
          // The other source's resources are left as they are, whether linked, selected or blocked;
          // a name both sources want still collides.
          expect(names(plan.units[0])).toEqual([
            "evidence-retire kept",
            "link-create alpha",
            "link-create team-guidance-tk",
          ]);
          expect(plan.units[0]?.collisions).toEqual(whole.units[0]?.collisions);
          expect(plan.units[0]?.summary).toEqual({
            adopt: 0,
            blocked: 0,
            collision: 1,
            conflict: 0,
            create: 2,
            release: 0,
            remove: 0,
            retire: 1,
          });
          expect(whole.units[0]?.summary.blocked).toBe(1);
          // A plan for the other source holds only its own work.
          const other = yield* planReconciliation({
            ...input,
            sourceRegistrationId: beta.address.sourceRegistrationId,
          });
          expect(names(other.units[0])).toEqual([
            "evidence-retire left",
            "link-create beta",
            "link-create team-guidance-tk",
          ]);
          expect(other.units[0]?.summary.blocked).toBe(1);

          // A namespace given no sources skill keeps the one it links when a source is named.
          const withoutSkill = {
            ...input,
            managedLinks: [...input.managedLinks, evidence("cursor", targetUser(home), generated)],
            namespaces: input.namespaces.map(
              ({ generated: _generated, ...namespace }) => namespace,
            ),
          };
          const retired = (result: typeof whole) =>
            result.units[0]?.actions.some(
              (action) =>
                action._tag === "evidence-retire" &&
                action.evidence.address.name === "team-guidance-tk",
            );
          expect(retired(yield* planReconciliation(withoutSkill))).toBe(true);
          expect(
            retired(
              yield* planReconciliation({ ...withoutSkill, sourceRegistrationId: registrationId }),
            ),
          ).toBe(false);
          // A namespace whose generated skills are planned, none of them, loses the one it links.
          expect(
            retired(
              yield* planReconciliation({
                ...withoutSkill,
                namespaces: withoutSkill.namespaces.map((namespace) => ({
                  ...namespace,
                  generated: [],
                })),
                sourceRegistrationId: registrationId,
              }),
            ),
          ).toBe(true);
        }),
      ),
  );
});
