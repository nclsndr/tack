import { type DocsProject } from "@tackup/definitions";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Record, Schema } from "effect";
import { SyncApplicationSchema, SyncPlanSchema } from "../../domain/reconciliation/sync-schema.ts";
import { catalogAddressCandidates } from "../../features/choices/choice.ts";
import type { SetChoiceResult } from "../../features/choices/choice.ts";
import type { ProjectHooksChange } from "../../features/choices/project-hooks.ts";
import type { RegisterProjectResult } from "../../features/projects/project.ts";
import {
  ChoiceProjectNotFoundError,
  ChoiceProjectRemovingError,
} from "../../features/choices/choice.ts";
import { DocsError } from "@tackup/extension-docs/docs-error";
import { ProjectRegistrationConflictError } from "../../features/projects/project.ts";
import {
  ProjectFolderTakenError,
  ProjectNameTakenError,
} from "../../features/registration/project-rename.ts";
import {
  SourcePathConflictError,
  SourceRegistrationNotFoundError,
  SourceValidationError,
  type SourceMutationResult,
  type SourceRelocationResult,
} from "../../features/sources/source.ts";
import { StateNotInitializedError } from "../../services/state-store.ts";
import { SourceAddRequestError } from "../../features/sources/source-scaffold.ts";
import { outcomeForError, outcomeForReferenceErrors } from "../envelope/errors.ts";
import { ResourceReferenceError } from "../../features/sources/resource-reference.ts";
import { choiceSetOutcome, outcomeBuildersOf } from "../envelope/outcomes.ts";
import { pickExclude, pickInclude } from "../commands/pick.ts";
import { appliedAs, appliedOutcome } from "../envelope/outcomes.test-support.ts";
import {
  expectViewContract,
  flat,
  lines,
  renderView,
  styleOf,
  testHome,
} from "./human.test-support.ts";
import { views } from "#test/support/views.ts";
import { renderDedicated, renderHuman } from "./render.ts";
import { commandNameOf } from "../commands/index.ts";
import { createPublicEnvelope, type PublicEnvelope } from "../envelope/public-outcome.ts";
import { hintsIn, parseHintsIn } from "#test/support/hints.ts";
import { hostFailureOf } from "#test/support/extension-failures.ts";

/** The catalog the views read their shortest references from: `review` is unique, `reveiw` is not in it. */
const references = {
  entries: ["review", "reviw"].map((name) => ({
    address: { kind: "skill", name },
    sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
  })),
  sources: [
    {
      registration: { id: "00000000-0000-4000-8000-000000000001" },
      label: "skills",
      labelOrigin: "declared",
    },
  ],
};

const terminal = {
  homeDirectory: testHome,
  references,
  views,
} as const;

const view = (envelope: PublicEnvelope, width = 80) => renderView(envelope, { ...terminal, width });

const style = () => styleOf(terminal);

/** The envelope a mutation's route publishes for the given producer result. */
const applied = <Tag extends Parameters<typeof appliedAs>[0]>(
  tag: Tag,
  payload: Parameters<ReturnType<typeof appliedAs<Tag>>>[0],
) => createPublicEnvelope(commandNameOf(tag), appliedAs(tag)(payload));

const failed = (command: string, error: Parameters<typeof hostFailureOf>[0]) =>
  createPublicEnvelope(command, outcomeForError(hostFailureOf(error)));

const registrationId = "00000000-0000-4000-8000-000000000001";
const sourcePath = "/home/me/code/skills";

const userHome = { _tag: "user", canonicalPath: testHome } as const;

/** The link `source add` makes for the skill `review` through `adapter` at user level. */
const reviewLink = (adapter: "claude" | "codex") => ({
  _tag: "link-create",
  destinationPath: `${testHome}/.${adapter === "codex" ? "agents" : adapter}/skills/review`,
  evidence: {
    adapter,
    address: { kind: "skill", name: "review", sourceRegistrationId: registrationId },
    sourceDirectoryPath: `${sourcePath}/review`,
    sourceRegistrationId: registrationId,
    target: userHome,
  },
  relativeTarget: "../../code/skills/review",
});

/** The delivery a `source add` reports: one user unit per adapter, each linking what it is given. */
const deliveryOf = (units: Partial<Record<"claude" | "codex", ReadonlyArray<unknown>>>) => {
  const entries = Object.entries(units);
  return {
    delivery: Schema.decodeUnknownSync(SyncPlanSchema)({
      kind: "sync-plan",
      mounts: [],
      resources: {
        kind: "skill-reconciliation-plan",
        version: 1,
        namespaceResolutions: [],
        selection: { selector: { _tag: "all" }, targets: [userHome] },
        units: entries.map(([adapter, actions]) => ({
          adapter,
          target: userHome,
          actions,
          collisions: [],
          conflicts: [],
          delivery: {
            agent: adapter === "claude" ? "delivered" : "unsupported",
            command: "unsupported",
            hook: adapter === "claude" ? "delivered" : "unsupported",
            skill: "delivered",
          },
          summary: {
            adopt: 0,
            blocked: 0,
            collision: 0,
            conflict: 0,
            create: actions?.length ?? 0,
            release: 0,
            remove: 0,
            retire: 0,
          },
        })),
      },
    }),
    delivered: Schema.decodeUnknownSync(SyncApplicationSchema)({
      kind: "sync-application",
      mounts: [],
      resources: {
        kind: "skill-reconciliation-application",
        version: 1,
        units: entries.map(([adapter, actions]) => ({
          adapter,
          target: userHome,
          status: "success",
          actions: (actions ?? []).map((action) => ({ _tag: "applied", action })),
        })),
      },
    }),
  };
};

/** A registration `source add` reports, named `skills` unless `name` says otherwise. */
const sourceAdded = (
  alreadyRegistered: boolean,
  docs: SourceMutationResult["docs"] = [],
  extra: { readonly name?: string; readonly scaffolded?: string } = {},
  delivery = deliveryOf({}),
) =>
  applied("source-add", {
    ...({
      alreadyRegistered,
      docs,
      registration: { canonicalPath: sourcePath, id: registrationId },
    } satisfies SourceMutationResult),
    name: "skills",
    ...delivery,
    ...extra,
  });

const demoRegistration = (
  alreadyRegistered: boolean,
  handMade: RegisterProjectResult["handMade"] = [],
) =>
  ({
    alreadyRegistered,
    project: {
      gitCommonDirectory: "/home/me/code/demo/.git",
      name: "demo",
      roots: ["/home/me/code/demo", "/home/me/code/demo-wt"],
    },
    handMade,
  }) satisfies RegisterProjectResult;

/** What `project add --apply` reports: the registration, then the sync that linked `review`. */
const demoProject = (alreadyRegistered: boolean, handMade?: RegisterProjectResult["handMade"]) =>
  applied("project-add", {
    ...demoRegistration(alreadyRegistered, handMade),
    ...deliveryOf({ claude: [reviewLink("claude")] }),
  });

/** What a `project add` preview reports, with the `--apply` its route names next. */
const demoPreview = (alreadyRegistered: boolean, next: ReadonlyArray<ReadonlyArray<string>>) =>
  createPublicEnvelope("project add", {
    classification: "success",
    diagnostics: [],
    next,
    plan: {
      kind: "project-registration-plan",
      ...demoRegistration(alreadyRegistered),
      delivery: deliveryOf({ claude: [reviewLink("claude")] }).delivery,
    },
  });

const review = { kind: "skill", name: "review", sourceRegistrationId: registrationId } as const;
const typo = { kind: "skill", name: "reveiw", sourceRegistrationId: registrationId } as const;
const projectDemo = { _tag: "project", projectName: "demo" } as const;

const reviw = { kind: "skill", name: "reviw", sourceRegistrationId: registrationId } as const;

/** A `pick include` or `exclude` envelope with one change per address, each `changed`. */
const choiceSets = (
  changes: ReadonlyArray<
    readonly [changed: boolean, address: SetChoiceResult["choice"]["address"]]
  >,
  namespace: SetChoiceResult["choice"]["namespace"] = projectDemo,
  decision: "include" | "exclude" = "include",
) => {
  const catalog: Parameters<typeof catalogAddressCandidates>[0] = {
    entries: [
      { address: review },
      { address: reviw },
      { address: { kind: "script", name: "reveiw", sourceRegistrationId: registrationId } },
    ],
  };
  const tag = decision === "exclude" ? "pick-exclude" : "pick-include";
  return createPublicEnvelope(
    commandNameOf(tag),
    choiceSetOutcome(
      outcomeBuildersOf((decision === "exclude" ? pickExclude : pickInclude).payloads),
      changes.map(
        ([changed, address]) =>
          ({ changed, choice: { address, decision, namespace } }) satisfies SetChoiceResult,
      ),
      (address) => catalogAddressCandidates(catalog, address),
    ),
  );
};

const choiceSet = (
  changed: boolean,
  address: SetChoiceResult["choice"]["address"],
  namespace: SetChoiceResult["choice"]["namespace"] = projectDemo,
  decision: "include" | "exclude" = "include",
) => choiceSets([[changed, address]], namespace, decision);

const docsSettings = (settings: DocsProject) => settings;
const handbook = {
  name: "handbook",

  sourceRegistrationId: registrationId,
} as const;
const notes = {
  name: "notes",

  sourceRegistrationId: "00000000-0000-4000-8000-000000000002",
} as const;

describe("init", () => {
  it.effect("confirms a fresh initialization and points at tack init", () =>
    Effect.gen(function* () {
      const output = view(
        applied("state-init", {
          alreadyInitialized: false,
          stateDirectory: "/home/me/.tack",
        }),
      );
      expect(lines(output)[0]).toBe("tack state init · ✓ success");
      expect(lines(output)).toContain("Initialized Tack state in ~/.tack.");
      expect(hintsIn(output)).toEqual(["tack init"]);
      expect(yield* parseHintsIn(output)).toEqual(["init"]);
    }),
  );

  it("says an existing state was kept, and still points at tack init", () => {
    const output = view(
      applied("state-init", { alreadyInitialized: true, stateDirectory: "/home/me/.tack" }),
    );
    expect(lines(output)).toContain(
      "Tack was already initialized in ~/.tack; the existing state was kept.",
    );
    expect(hintsIn(output)).toEqual(["tack init"]);
  });
});

describe("source add", () => {
  it.effect("confirms a registration, lists declared docs and names where they go next", () =>
    Effect.gen(function* () {
      // The route names the next commands: a source with problems is checked, a project registered.
      const output = view({
        ...sourceAdded(false, [{ name: "handbook" }, { name: "notes" }]),
        next: ["tack source check skills", "tack project add demo"],
      });
      expect(lines(output)[0]).toBe("tack source add · ✓ success");
      expect(lines(output)[2]).toBe("Registered source skills (~/code/skills).");
      expect(lines(output)).toContain(`  id    ${registrationId}`);
      expect(lines(output)).toContain("  docs  handbook");
      expect(lines(output)).toContain("        notes");
      expect(lines(output)).toContain("Nothing was linked.");
      expect(hintsIn(output)).toEqual(["tack source check skills", "tack project add demo"]);
      expect(yield* parseHintsIn(output)).toEqual(["source check", "project add"]);
    }),
  );

  it("shows what a registration linked, leaving out each adapter that had nothing to do", () => {
    const envelope = sourceAdded(
      false,
      [],
      {},
      deliveryOf({ claude: [], codex: [reviewLink("codex")] }),
    );
    const output = view(envelope);
    expect(lines(output).slice(2)).toEqual([
      "Registered source skills (~/code/skills).",
      "",
      `  id  ${registrationId}`,
      "",
      "Delivery",
      "Linked for this source in every project and for the user:",
      "",
      "codex → user · 1 to link",
      "  applied  create  .agents/skills/review  skill skills:review",
      "",
    ]);
    expectViewContract(envelope, terminal);
  });

  it("previews what a registration links, naming the new source by the name it would take", () => {
    const otherSource = "00000000-0000-4000-8000-000000000002";
    // The ID a source not registered yet is planned with, which no catalog labels.
    const provisional = "00000000-0000-4000-8000-00000000000a";
    const delivery = Schema.decodeUnknownSync(SyncPlanSchema)(
      JSON.parse(
        JSON.stringify(deliveryOf({ codex: [reviewLink("codex")] }).delivery).replaceAll(
          registrationId,
          provisional,
        ),
      ),
    );
    const [unit] = delivery.resources?.units ?? [];
    const preview = (name: string | undefined, resources = delivery.resources) =>
      createPublicEnvelope("source add", {
        classification: "partial",
        // The collision row already says what the first warning says; the second has no row.
        diagnostics: [
          { code: "selection-collision", message: "Two sources want review.", severity: "warning" },
          { code: "pending-removal", message: "A removal is still owed.", severity: "warning" },
        ],
        next: [["tack", "source", "add", sourcePath, "--apply"]],
        plan: {
          kind: "source-registration-plan",
          sourcePath,
          ...(name === undefined ? {} : { name }),
          alreadyRegistered: false,
          inspection: {
            kind: "source-check",
            sourcePath,
            counts: { skill: 1, agent: 0, hook: 0, script: 0, docs: 0 },
            findings: [],
          },
          registrationId: provisional,
          delivery: {
            ...delivery,
            resources:
              resources === null || unit === undefined
                ? null
                : {
                    ...resources,
                    // A name the new source shares with another selected resource collides.
                    units: [
                      {
                        ...unit,
                        collisions: [
                          {
                            name: "review",
                            addresses: [
                              {
                                ...reviewLink("codex").evidence.address,
                                sourceRegistrationId: provisional,
                              },
                              {
                                ...reviewLink("codex").evidence.address,
                                sourceRegistrationId: otherSource,
                              },
                            ],
                          },
                        ],
                        summary: { ...unit.summary, collision: 1 },
                      },
                    ],
                  },
          },
        },
      });
    const output = view(preview("skills"), 120);
    expect(lines(output)).toContain("Would register source skills (~/code/skills).");
    expect(lines(output)).toContain("  create     .agents/skills/review  skill skills:review");
    // The other source keeps the label its catalog gives it, here none.
    expect(output).toContain(`needed by skill skills:review, skill ${otherSource}:review`);
    expect(hintsIn(output)).toEqual(["tack source add /home/me/code/skills --apply"]);
    // Without a name, a reference needs the registration ID.
    expect(view(preview(undefined), 120)).toContain(`skill ${provisional}:review`);
    expect(output).not.toContain("Two sources want review.");
    expect(output).toContain("A removal is still owed.");
    // A delivery without a harness-link plan links nothing.
    expect(lines(view(preview("skills", null), 120))).toContain(
      "Nothing to link: no enabled adapter or registered project takes a resource of this source.",
    );
  });

  it("previews the tack.yaml its config declares and what each entry finds", () => {
    const brain = `${testHome}/brain`;
    const envelope = {
      ...createPublicEnvelope("source add", {
        classification: "partial",
        diagnostics: [
          {
            code: "skill-name-mismatch",
            message: "The skill folder name must equal name.",
            severity: "error",
            details: { file: `${brain}/personal/skills/lint/SKILL.md`, field: "skills[0]" },
          },
        ],
        plan: {
          kind: "source-scaffold",
          sourcePath: brain,
          config: "argument",
          declarationPath: `${brain}/tack.yaml`,
          name: "brain",
          content:
            "version: 1\nskills:\n  - path: personal/skills\ndocs:\n  - name: documents\n    path: alpha/documents\n",
          entries: [
            {
              kind: "skill",
              path: "personal/skills",
              resources: ["code-review", "commit-message", "deploy", "release-notes"],
              findings: [
                {
                  code: "skill-name-mismatch",
                  message: "The skill folder name must equal name.",
                  severity: "error",
                  field: "skills[0]",
                  file: `${brain}/personal/skills/lint/SKILL.md`,
                },
              ],
            },
            {
              kind: "docs",
              path: "alpha/documents",
              name: "documents",
              resources: ["documents"],
              findings: [],
            },
            { kind: "agent", path: "agents", resources: [], findings: [] },
          ],
          findings: [
            {
              code: "collection-folder-not-skill",
              message: "A folder that is no skill.",
              severity: "warning",
              file: `${brain}/tack.yaml`,
            },
          ],
        },
      }),
      next: [],
    } satisfies PublicEnvelope;
    const output = view(envelope, 120);
    expect(lines(output)).toEqual([
      "tack source add · ! partial",
      "",
      "Would create ~/brain/tack.yaml and register source brain.",
      "No files or state changed.",
      "",
      "  version: 1",
      "  skills:",
      "    - path: personal/skills",
      "  docs:",
      "    - name: documents",
      "      path: alpha/documents",
      "",
      "skills personal/skills · 4 skills",
      "  code-review, commit-message, deploy, release-notes",
      "",
      "docs alpha/documents · 1 docs",
      "  documents",
      "",
      "agents agents · 0 agents",
      "",
      "A folder that is no skill.",
      "warning collection-folder-not-skill",
      "  ~/brain/tack.yaml",
      "",
      "Problems",
      "  ✗ The skill folder name must equal name.",
      "    error skill-name-mismatch · file ~/brain/personal/skills/lint/SKILL.md · field skills[0]",
      "",
      "Run the same command again with --apply to write tack.yaml and register the source.",
      "",
    ]);
    expect(hintsIn(output)).toEqual([]);
    expectViewContract(envelope, terminal);
  });

  it("says register the source when the preview has no name for it", () => {
    const output = view(
      createPublicEnvelope("source add", {
        classification: "success",
        diagnostics: [],
        plan: {
          kind: "source-scaffold",
          sourcePath: `${testHome}/tack`,
          config: "standard-input",
          declarationPath: `${testHome}/tack/tack.yaml`,
          content: "version: 1\nkind: skills\n",
          entries: [{ kind: "skill", collection: true, resources: ["review"], findings: [] }],
          findings: [],
        },
        next: [],
      }),
    );
    expect(lines(output)).toContain("Would create ~/tack/tack.yaml and register the source.");
  });

  it("names --config and the guide when a folder without tack.yaml has no config", () => {
    const output = view(
      failed(
        "source add",
        new SourceAddRequestError({
          code: "declaration-config-required",
          message: `${testHome}/brain has no tack.yaml. Write its tack.yaml as JSON and preview it with tack source add ${testHome}/brain --config 'JSON'.`,
          next: [["tack", "guide", "tack-yaml"]],
        }),
      ),
    );
    expect(flat(output)).toContain("declaration-config-required");
    expect(flat(output)).toContain("--config 'JSON'");
    expect(hintsIn(output)).toEqual(["tack guide tack-yaml"]);
  });

  it("shows the same registration when the path was already registered", () => {
    const first = view(sourceAdded(false));
    const second = view(sourceAdded(true));
    expect(lines(second)).toContain(
      "Source skills (~/code/skills) is already registered; nothing changed.",
    );
    expect(lines(second)).toContain(`  id  ${registrationId}`);
    expect(lines(first)).toContain(`  id  ${registrationId}`);
    expect(second).not.toContain("docs");
  });

  it.each([
    {
      case: "names the source it created tack.yaml for",
      extra: { scaffolded: `${sourcePath}/tack.yaml` },
      says: "Created ~/code/skills/tack.yaml. Registered source skills (~/code/skills).",
    },
    {
      case: "names a source without a usable label by its path alone",
      extra: { name: registrationId },
      says: "Registered source ~/code/skills.",
    },
  ])("$case", (row) => {
    expect(lines(view(sourceAdded(false, [], row.extra)))).toContain(row.says);
  });
});

describe("source relocate", () => {
  const relocated = (relocatedFlag: boolean) =>
    applied("source-relocate", {
      registration: { canonicalPath: "/home/me/code/moved", id: registrationId },
      relocated: relocatedFlag,
    } satisfies SourceRelocationResult);

  it("confirms the move and the unchanged repeat", () => {
    expect(flat(view(relocated(true)))).toContain(
      `Relocated source ${registrationId} to ~/code/moved.`,
    );
    expect(flat(view(relocated(false)))).toContain(
      `Source ${registrationId} already points at ~/code/moved; nothing changed.`,
    );
  });

  it("names the sync that brings the links of a moved source up to date", () => {
    expect(hintsIn(view(relocated(true)))).toEqual(["tack sync --all"]);
    expect(hintsIn(view(relocated(false)))).toEqual([]);
  });
});

describe("project hooks enable and disable", () => {
  const change = (fields: Partial<ProjectHooksChange>): ProjectHooksChange => ({
    projectName: "demo",
    adapter: "codex",
    enabled: true,
    changed: true,
    adapterEnabled: true,
    files: [
      `${testHome}/code/demo/.codex/hooks.json`,
      `${testHome}/code/demo-wt/.codex/hooks.json`,
    ],
    ...fields,
  });

  it.effect("names the file the team may commit, and the sync that previews it", () =>
    Effect.gen(function* () {
      const envelope = applied("project-hooks-enable", change({}));
      const output = view(envelope);
      expect(flat(output)).toContain(
        "Each sync of project demo now writes its hooks for codex into ~/code/demo/.codex/hooks.json and the same file in each other root.",
      );
      expect(flat(output)).toContain(
        "Your team may commit this file: the hooks Tack writes there reach every teammate who commits it. Tack writes only its own handlers there.",
      );
      expect(yield* parseHintsIn(output)).toEqual(["sync"]);
      expectViewContract(envelope, terminal);
    }),
  );

  it.each([
    [{ changed: false }, "The codex hooks of project demo are already on; nothing changed."],
    [
      { enabled: false },
      "Syncs of project demo no longer write its hooks for codex into ~/code/demo/.codex/hooks.json and the same file in each other root; the next sync takes out any entries Tack wrote there.",
    ],
    [
      { enabled: false, changed: false },
      "The codex hooks of project demo are already off; nothing changed.",
    ],
  ] as const)("confirms %o", (fields: Partial<ProjectHooksChange>, confirmation) => {
    const output = flat(view(applied("project-hooks-disable", change(fields))));
    expect(output).toContain(confirmation);
    expect(output.includes("Your team may commit")).toBe(fields.enabled !== false);
  });

  it.effect("says no sync writes the file until the adapter is enabled", () =>
    Effect.gen(function* () {
      const output = view(
        applied("project-hooks-enable", change({ adapterEnabled: false, files: [] })),
      );
      expect(flat(output)).toContain(
        "Each sync of project demo now writes its hooks for codex into its shared hook file.",
      );
      expect(flat(output)).toContain(
        "codex is not enabled, so no sync writes the file until you enable it.",
      );
      expect(yield* parseHintsIn(output)).toEqual(["adapter enable", "sync"]);
    }),
  );

  it.effect.each([
    [
      true,
      "Syncs of project demo no longer write its hooks for codex into ~/code/demo/.codex/hooks.json and the same file in each other root.",
      ["adapter enable", "sync"],
    ],
    // Hooks that were never on left no entry: nothing claims one, or suggests enabling Codex for it.
    [false, "The codex hooks of project demo are already off; nothing changed.", []],
  ] as const)(
    "claims no written entry when hooks are turned off with the adapter off (changed: %s)",
    ([changed, confirmation, hints]) =>
      Effect.gen(function* () {
        const output = view(
          applied(
            "project-hooks-disable",
            change({ enabled: false, changed, adapterEnabled: false }),
          ),
        );
        expect(flat(output)).toContain(confirmation);
        expect(flat(output)).toContain(
          "codex is not enabled, so any entries Tack wrote there stay until you enable it and sync.",
        );
        expect(flat(output)).not.toContain("the entries Tack wrote");
        expect(yield* parseHintsIn(output)).toEqual(hints);
      }),
  );
});

describe("project rename", () => {
  const reviews = `${testHome}/.tack/extensions/docs/reviews`;
  const renaming = (isRenamed: boolean) => ({
    previousName: "demo",
    renamed: isRenamed,
    project: {
      name: isRenamed ? "app" : "demo",
      gitCommonDirectory: `${testHome}/code/demo/.git`,
      roots: [`${testHome}/code/demo`, `${testHome}/code/demo-wt`],
    },
    movedFolders: isRenamed ? [{ from: `${reviews}/demo`, to: `${reviews}/app` }] : [],
  });
  const renamed = (isRenamed: boolean) =>
    applied("project-rename", { ...renaming(isRenamed), ...deliveryOf({}) });

  it.effect("confirms the new name, the roots it keeps and the folders that moved", () =>
    Effect.gen(function* () {
      const envelope = renamed(true);
      const output = view(envelope);
      expect(lines(output)[0]).toBe("tack project rename · project app · ✓ success");
      expect(lines(output)).toContain(
        "Renamed project demo to app; its picks, settings and links stay.",
      );
      expect(lines(output)).toContain("  roots  ~/code/demo");
      expect(lines(output)).toContain("         ~/code/demo-wt");
      expect(lines(output)).toContain("  moved  ~/.tack/extensions/docs/reviews/app");
      expect(yield* parseHintsIn(output)).toEqual(["status"]);
      expectViewContract(envelope, terminal);
    }),
  );

  it("says the name is unchanged when it is the same", () => {
    const output = view(renamed(false));
    expect(lines(output)).toContain("Project demo already has that name.");
    expect(output).not.toContain("moved");
  });

  it.effect("previews the rename and the sync of the project, and names the --apply", () =>
    Effect.gen(function* () {
      const envelope = createPublicEnvelope("project rename", {
        classification: "success",
        diagnostics: [],
        next: [["tack", "project", "rename", "demo", "app", "--apply"]],
        plan: {
          kind: "project-rename-plan",
          ...renaming(true),
          delivery: deliveryOf({ codex: [reviewLink("codex")] }).delivery,
        },
      });
      const output = view(envelope);
      expect(flat(output)).toContain(
        "Would rename project demo to app; its picks, settings and links stay. No files or state changed.",
      );
      expect(lines(output)).toContain("  moves  ~/.tack/extensions/docs/reviews/app");
      expect(yield* parseHintsIn(output)).toEqual(["project rename"]);
      expectViewContract(envelope, terminal);
      const unchanged = view(
        createPublicEnvelope("project rename", {
          classification: "success",
          diagnostics: [],
          next: [],
          plan: {
            kind: "project-rename-plan",
            ...renaming(false),
            delivery: deliveryOf({}).delivery,
          },
        }),
      );
      expect(flat(unchanged)).toContain(
        "Project demo already has that name. No files or state changed.",
      );
    }),
  );

  it.effect("a taken name names the project list; a taken folder names the folder", () =>
    Effect.gen(function* () {
      const name = view(
        failed(
          "project rename",
          new ProjectNameTakenError({
            code: "project-name-taken",
            projectName: "demo",
            newName: "app",
          }),
        ),
      );
      expect(lines(name)[0]).toBe("tack project rename · ✗ domain");
      expect(flat(name)).toContain('Project "app" is already registered.');
      expect(yield* parseHintsIn(name)).toEqual(["project"]);
      const folder = view(
        failed(
          "project rename",
          new ProjectFolderTakenError({
            code: "project-folder-taken",
            projectName: "demo",
            newName: "app",
            path: `${reviews}/app`,
          }),
        ),
      );
      expect(flat(folder)).toContain(
        "The folder ~/.tack/extensions/docs/reviews/app already holds files",
      );
      expect(hintsIn(folder)).toEqual([]);
    }),
  );
});

describe("project add", () => {
  it.effect(
    "confirms the project, shows anchor, roots and what it linked, and hints at the catalog",
    () =>
      Effect.gen(function* () {
        const output = view(demoProject(false));
        expect(lines(output)[0]).toBe("tack project add · demo · ✓ success");
        expect(lines(output)).toContain("Registered project demo.");
        expect(lines(output)).toContain("  anchor  ~/code/demo/.git");
        expect(lines(output)).toContain("  roots   ~/code/demo");
        expect(lines(output)).toContain("          ~/code/demo-wt");
        expect(lines(output)).toContain("Linked in this project:");
        expect(hintsIn(output)).toEqual(["tack catalog"]);
        expect(yield* parseHintsIn(output)).toEqual(["catalog"]);
        expect(output).not.toContain("Hand-made");
      }),
  );

  it.effect("previews the registration and the links of its sync, and names the --apply", () =>
    Effect.gen(function* () {
      const output = view(demoPreview(false, [["tack", "project", "add", "demo", "--apply"]]));
      expect(lines(output)).toContain("Would register project demo. No files or state changed.");
      expect(lines(output)).toContain("What --apply links in this project:");
      expect(yield* parseHintsIn(output)).toEqual(["project add"]);
    }),
  );

  it("previews a registered project with no hint when its route names no --apply", () => {
    const output = view(demoPreview(true, []));
    expect(lines(output)).toContain(
      "Project demo is already registered. No files or state changed.",
    );
    expect(hintsIn(output)).toEqual([]);
  });

  it("lists the hand-made entries in the harness folders and keeps the same hints", () => {
    const output = view(
      demoProject(false, [
        {
          adapter: "claude",
          kind: "skill",
          path: "/home/me/code/demo/.claude/skills/code-review",
          entry: "directory",
        },
        {
          adapter: "claude",
          kind: "agent",
          path: "/home/me/code/demo-wt/.claude/agents/ship.md",
          entry: "file",
        },
      ]),
    );
    const shown = lines(output);
    const heading = shown.indexOf("Hand-made, left untouched");
    expect(heading).toBeGreaterThan(shown.indexOf("Registered project demo."));
    expect(shown.slice(heading + 1, heading + 3)).toEqual([
      "  ~/code/demo/.claude/skills/code-review  folder · claude skill",
      "  ~/code/demo-wt/.claude/agents/ship.md   file · claude agent",
    ]);
    expect(heading).toBeLessThan(shown.indexOf("Next"));
    expect(hintsIn(output)).toEqual(["tack catalog"]);
  });

  it("confirms a repeated registration, whose sync still runs", () => {
    expect(lines(view(demoProject(true)))).toContain("Project demo is already registered.");
  });
});

describe("pick include", () => {
  it.effect("confirms a change for a known address without a warning", () =>
    Effect.gen(function* () {
      const output = view(choiceSet(true, review));
      expect(lines(output)[0]).toBe("tack pick include · project demo · ✓ success");
      expect(lines(output)).toContain("Set skills:skill:review to include for project demo.");
      expect(output).not.toMatch(/^(Problems|Warnings|Notes)$/m);
      expect(hintsIn(output)).toEqual(["tack sync --project demo"]);
      expect(yield* parseHintsIn(output)).toEqual(["sync"]);
    }),
  );

  it("says nothing changed when the choice already held", () => {
    expect(lines(view(choiceSet(false, review, projectDemo, "exclude")))).toContain(
      "skills:skill:review is already set to exclude for project demo; nothing changed.",
    );
  });

  it.effect("confirms, warns and lists the candidate addresses for an unknown address", () =>
    Effect.gen(function* () {
      const output = view(choiceSet(true, typo));
      const all = lines(output);
      expect(all).toContain("Set skills:skill:reveiw to include for project demo.");
      expect(all).toContain("Warnings");
      expect(all).toContain("    warning choice-address-not-in-catalog · skill skills:reveiw");
      expect(all.indexOf("Warnings")).toBeLessThan(all.indexOf("Closest catalog addresses"));
      expect(all).toContain("Closest catalog addresses");
      expect(all).toContain("  skills:skill:review");
      expect(all).toContain("  skills:skill:reviw");
      expect(all).not.toContain("  shared:script:reveiw");
      expect(all.indexOf("Closest catalog addresses")).toBeLessThan(all.indexOf("Next"));
      expect(hintsIn(output)).toEqual([
        "tack pick include skills:skill:reviw --project demo",
        "tack pick remove skills:skill:reveiw --project demo",
        "tack sync --project demo",
      ]);
      expect(yield* parseHintsIn(output)).toEqual(["pick include", "pick remove", "sync"]);
    }),
  );

  it("states that no catalog address is close when the candidates are empty", () => {
    const far = { kind: "skill", name: "zzzzzz", sourceRegistrationId: registrationId } as const;
    const output = view(choiceSet(true, far));
    expect(lines(output)).toContain("  none; no catalog address is close to it");
    expect(hintsIn(output)).toEqual(["tack sync --project demo"]);
  });

  it.effect("addresses the user namespace", () =>
    Effect.gen(function* () {
      const output = view(choiceSet(true, review, { _tag: "user" }, "exclude"));
      expect(lines(output)[0]).toBe("tack pick exclude · user · ✓ success");
      expect(lines(output)).toContain("Set skills:skill:review to exclude for the user namespace.");
      expect(hintsIn(output)).toEqual(["tack sync --user"]);
      expect(yield* parseHintsIn(output)).toEqual(["sync"]);
    }),
  );

  it("prints one line per resource of several, in order, and one sync hint", () => {
    const all = lines(
      view(
        choiceSets(
          [
            [true, review],
            [false, reviw],
          ],
          { _tag: "user" },
        ),
      ),
    );
    const first = all.indexOf("Set skills:skill:review to include for the user namespace.");
    expect(first).toBeGreaterThan(0);
    // The confirmation wraps at the view's width.
    expect(all.slice(first + 1, first + 3).join(" ")).toBe(
      "skills:skill:reviw is already set to include for the user namespace; nothing changed.",
    );
    expect(
      hintsIn(
        view(
          choiceSets([
            [true, review],
            [true, reviw],
          ]),
        ),
      ),
    ).toEqual(["tack sync --project demo"]);
  });

  it("heads the closest addresses of each unknown address with it when several are unknown", () => {
    const far = { kind: "skill", name: "zzzzzz", sourceRegistrationId: registrationId } as const;
    const all = lines(
      view(
        choiceSets([
          [true, typo],
          [true, far],
        ]),
      ),
    );
    expect(all).toContain("Closest catalog addresses to skills:skill:reveiw");
    expect(all).toContain("Closest catalog addresses to skills:skill:zzzzzz");
    expect(all).not.toContain("Closest catalog addresses");
  });

  it("renders a payload that names no resource without a scope", () => {
    const output = view(choiceSets([]));
    expect(lines(output)[0]).toBe("tack pick include · ✓ success");
    expect(hintsIn(output)).toEqual(["tack sync"]);
  });

  it("warns for the unknown address among several, and hints at its closest address", () => {
    const output = view(
      choiceSets([
        [true, review],
        [true, typo],
      ]),
    );
    const all = lines(output);
    expect(all).toContain("Set skills:skill:review to include for project demo.");
    expect(all).toContain("Set skills:skill:reveiw to include for project demo.");
    expect(all.filter((line) => line.includes("choice-address-not-in-catalog"))).toEqual([
      "    warning choice-address-not-in-catalog · skill skills:reveiw",
    ]);
    expect(hintsIn(output)).toEqual([
      "tack pick include skills:skill:reviw --project demo",
      "tack pick remove skills:skill:reveiw --project demo",
      "tack sync --project demo",
    ]);
  });
});

describe("pick remove", () => {
  const removals = (
    removed: ReadonlyArray<readonly [removed: boolean, address: typeof review | typeof reviw]>,
    namespace: SetChoiceResult["choice"]["namespace"],
  ) =>
    applied("pick-remove", {
      removals: removed.map(([wasRemoved, address]) => ({
        address,
        namespace,
        removed: wasRemoved,
      })),
    });
  const removal = (removed: boolean, namespace: SetChoiceResult["choice"]["namespace"]) =>
    removals([[removed, review]], namespace);

  it("prints one line per resource of several, in order", () => {
    const output = view(
      removals(
        [
          [true, review],
          [false, reviw],
        ],
        projectDemo,
      ),
    );
    const all = lines(output);
    const first = all.indexOf("Removed the choice for skills:skill:review from project demo.");
    expect(first).toBeGreaterThan(0);
    expect(all[first + 1]).toBe(
      "No choice for skills:skill:reviw exists in project demo; nothing changed.",
    );
    expect(hintsIn(output)).toEqual(["tack sync --project demo"]);
  });

  it("renders a payload that names no resource without a scope or hint", () => {
    const output = view(removals([], projectDemo));
    expect(lines(output)[0]).toBe("tack pick remove · ✓ success");
    expect(hintsIn(output)).toEqual([]);
  });

  it.effect("confirms the removal and hints at plan", () =>
    Effect.gen(function* () {
      const output = view(removal(true, projectDemo));
      expect(lines(output)).toContain(
        "Removed the choice for skills:skill:review from project demo.",
      );
      expect(hintsIn(output)).toEqual(["tack sync --project demo"]);
      expect(yield* parseHintsIn(output)).toEqual(["sync"]);
    }),
  );

  it("says nothing changed when there was no such choice", () => {
    const output = view(removal(false, { _tag: "user" }));
    expect(lines(output)).toContain(
      "No choice for skills:skill:review exists in the user namespace; nothing changed.",
    );
    expect(hintsIn(output)).toEqual([]);
  });
});

describe("docs attach, detach and configure", () => {
  const settings = docsSettings({
    attachments: [handbook, notes],
    defaultWritingResource: handbook,
    destination: "knowledge",
    projectName: "demo",
  });

  it.effect("attach lists the attachments and hints at sync for the project", () =>
    Effect.gen(function* () {
      const output = view(applied("docs-attach", settings));
      expect(lines(output)[0]).toBe("tack docs attach · demo · ✓ success");
      expect(lines(output)).toContain(
        "Docs attach saved for project demo; it has 2 attached resources.",
      );
      expect(lines(output)).toContain("  attached     skills:handbook");
      expect(lines(output)).toContain("  destination  knowledge");
      expect(lines(output)).toContain("  default      skills:handbook");
      // A full project sync, which also links the guidance skill of a source it reaches only
      // through its docs.
      expect(hintsIn(output)).toEqual(["tack sync --project demo"]);
      expect(yield* parseHintsIn(output)).toEqual(["sync"]);
    }),
  );

  it.effect("detach reports what remains attached", () =>
    Effect.gen(function* () {
      const output = view(
        applied("docs-detach", { attachments: [notes], projectName: "demo" } satisfies DocsProject),
      );
      expect(lines(output)).toContain(
        "Docs detach saved for project demo; 1 attached resource remains.",
      );
      expect(lines(output)).not.toContain("  destination");
      expect(yield* parseHintsIn(output)).toEqual(["sync"]);
    }),
  );

  it("detach of the last attachment says none remain", () => {
    const output = view(
      applied("docs-detach", { attachments: [], projectName: "demo" } satisfies DocsProject),
    );
    expect(lines(output)).toContain(
      "Docs detach saved for project demo; the project itself attaches no resources.",
    );
    expect(lines(output)).toContain("  attached  none");
  });

  it("configure shows the settings and offers no hint", () => {
    const output = view(applied("docs-configure", settings));
    expect(lines(output)).toContain("Docs settings saved for project demo.");
    expect(lines(output)).toContain("  destination  knowledge");
    expect(hintsIn(output)).toEqual([]);
  });
});

describe("failures", () => {
  it.effect.each([
    { explicitDirectory: false, hint: "tack init", parsed: "init" },
    { explicitDirectory: true, hint: "tack --state-dir / state init", parsed: "state init" },
  ])("an uninitialized state names $hint", ({ explicitDirectory, hint, parsed }) =>
    Effect.gen(function* () {
      const error = new StateNotInitializedError({ statePath: "/x", explicitDirectory });
      const output = view(failed("source add", error));
      expect(lines(output)[0]).toBe("tack source add · ✗ invalid-configuration");
      expect(lines(output)).toContain("    error state-not-initialized · statePath /x");
      expect(hintsIn(output)).toEqual([hint]);
      expect(yield* parseHintsIn(output)).toEqual([parsed]);
    }),
  );

  it.effect("an unknown registration names source", () =>
    Effect.gen(function* () {
      const output = view(
        failed(
          "source relocate",
          new SourceRegistrationNotFoundError({
            code: "registration-not-found",
            registrationId,
          }),
        ),
      );
      expect(lines(output)[0]).toBe("tack source relocate · ✗ domain");
      expect(yield* parseHintsIn(output)).toEqual(["source"]);
    }),
  );

  it("renders a source validation or path conflict as header and diagnostics only", () => {
    const invalid = view(
      failed(
        "source add",
        new SourceValidationError({
          code: "declaration-missing",
          message: "No tack.yaml here.",
          sourcePath: "/x",
        }),
      ),
    );
    expect(invalid).toContain("No tack.yaml here.");
    expect(hintsIn(invalid)).toEqual([]);
    const conflict = view(
      failed(
        "source relocate",
        new SourcePathConflictError({
          code: "source-path-already-registered",
          conflictingRegistrationId: "00000000-0000-4000-8000-000000000009",
          registrationId,
          sourcePath: "/home/me/code/skills",
        }),
      ),
    );
    expect(conflict).toContain("source-path-already-registered");
    expect(hintsIn(conflict)).toEqual([]);
  });

  it.effect("a project registration conflict for the same repository names project refresh", () =>
    Effect.gen(function* () {
      const output = view(
        failed(
          "project add",
          new ProjectRegistrationConflictError({
            code: "project-registration-conflict",
            existingAnchor: "/a/.git",
            existingRoots: ["/a"],
            observedAnchor: "/a/.git",
            observedRoots: ["/a", "/a-wt"],
            projectName: "demo",
          }),
        ),
      );
      expect(output).toContain("project-registration-conflict");
      expect(hintsIn(output)).toEqual(["tack project refresh --project demo"]);
      expect(yield* parseHintsIn(output)).toEqual(["project refresh"]);
    }),
  );

  it("a project registration conflict for another repository has no hint", () => {
    const output = view(
      failed(
        "project add",
        new ProjectRegistrationConflictError({
          code: "project-registration-conflict",
          existingAnchor: "/a/.git",
          existingRoots: ["/a"],
          observedAnchor: "/b/.git",
          observedRoots: ["/b"],
          projectName: "demo",
        }),
      ),
    );
    expect(hintsIn(output)).toEqual([]);
  });

  it.effect("an unregistered choice project names project", () =>
    Effect.gen(function* () {
      const output = view(
        failed(
          "pick include",
          new ChoiceProjectNotFoundError({ code: "choice-project-not-found", projectName: "nope" }),
        ),
      );
      expect(output).toContain('Project "nope" is not registered.');
      expect(yield* parseHintsIn(output)).toEqual(["project"]);
    }),
  );

  it.effect("several failing references are named one by one, with each fix", () =>
    Effect.gen(function* () {
      const output = view(
        createPublicEnvelope(
          "pick include",
          outcomeForReferenceErrors([
            {
              reference: "tools:skill:missing",
              error: new ResourceReferenceError({
                code: "resource-not-found",
                message:
                  "No healthy resource matches tools:skill:missing. Run tack catalog to inspect.",
                candidates: [],
                next: [["tack", "catalog"]],
              }),
            },
            {
              reference: "review",
              error: new ResourceReferenceError({
                code: "resource-reference-invalid",
                message: "review is not a resource reference. Did you mean tools:skill:review?",
                candidates: ["tools:skill:review"],
                next: [["tack", "catalog"]],
              }),
            },
          ]),
        ),
      );
      const all = lines(output);
      expect(all[0]).toBe("tack pick include · ✗ invalid-configuration");
      expect(all).toContain("    error resource-not-found · tools:skill:missing");
      expect(all).toContain("    error resource-reference-invalid · review");
      expect(yield* parseHintsIn(output)).toEqual(["catalog"]);
    }),
  );

  it("a removing project is a domain failure without a hint", () => {
    const output = view(
      failed(
        "pick remove",
        new ChoiceProjectRemovingError({ code: "choice-project-removing", projectName: "demo" }),
      ),
    );
    expect(lines(output)[0]).toBe("tack pick remove · ✗ domain");
    expect(hintsIn(output)).toEqual([]);
  });

  it.effect("an unavailable docs resource names the catalog", () =>
    Effect.gen(function* () {
      const output = view(
        failed(
          "docs attach",
          new DocsError({
            code: "docs-resource-unavailable",
            message: "Choose a healthy declared docs resource from tack catalog.",
            details: { resource: handbook },
          }),
        ),
      );
      expect(lines(output)[0]).toBe("tack docs attach · ✗ domain");
      expect(output).toContain("docs-resource-unavailable");
      expect(yield* parseHintsIn(output)).toEqual(["catalog"]);
    }),
  );
});

describe("layout", () => {
  const longPath = `/home/me/${"プロジェクト".repeat(4)}/${"segment-".repeat(10)}source`;
  const envelopes = {
    "source add": applied("source-add", {
      ...({
        alreadyRegistered: false,
        docs: [{ name: "handbook-with-a-rather-long-name" }],
        registration: { canonicalPath: longPath, id: registrationId },
      } satisfies SourceMutationResult),
      // A source without a label: the confirmation names it by its long path alone.
      name: registrationId,
      ...deliveryOf({ codex: [reviewLink("codex")] }),
    }),
    "pick include": choiceSet(true, typo),
    "project add": applied("project-add", {
      ...deliveryOf({ claude: [reviewLink("claude")] }),
      alreadyRegistered: false,
      project: {
        gitCommonDirectory: `${longPath}/.git`,
        name: "long-project",
        roots: [longPath, `${longPath}-wt`],
      },
      handMade: [
        {
          adapter: "claude",
          kind: "skill",
          path: `${longPath}/.claude/skills/a-hand-made-skill-with-a-long-name`,
          entry: "symlink",
        },
      ],
    } satisfies RegisterProjectResult),
    "docs attach": applied("docs-attach", {
      attachments: [handbook, notes],
      destination: "knowledge/ドキュメント",
      projectName: "demo",
    } satisfies DocsProject),
  } as const;

  it("holds long and wide-character values to the view contract", () => {
    for (const envelope of Object.values(envelopes)) expectViewContract(envelope, terminal);
  });

  it("keeps long values whole on their own lines at width 40", () => {
    const output = view(envelopes["source add"], 40);
    expect(lines(output)).toContain(`~${longPath.slice("/home/me".length)}.`);
    expect(lines(output)).toContain(`    ${registrationId}`);
  });
});

describe("undecodable payloads", () => {
  it("returns undefined so the generic view is used", () => {
    for (const tag of [
      "state-init",
      "project-add",
      "source-add",
      "source-relocate",
      "project-rename",
      "pick-include",
      "pick-exclude",
      "pick-remove",
    ] as const) {
      const command = commandNameOf(tag);
      const envelope = createPublicEnvelope(command, appliedOutcome({ unexpected: true }));
      expect(renderDedicated(envelope, style(), views)).toBeUndefined();
      expect(renderHuman(envelope, style(), views)).toContain(`tack ${command}`);
      const empty = createPublicEnvelope(command, { classification: "success", diagnostics: [] });
      expect(renderDedicated(empty, style(), views)).toBeUndefined();
    }
  });
});
