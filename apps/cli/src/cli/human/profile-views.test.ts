import { describe, expect, it } from "vitest";
import { bundleSourceLabel } from "../../domain/bundles/bundle-registration.ts";
import { envelopeOf, flat, plainStyle, styleOf, testHome } from "./human.test-support.ts";
import { profileCheckLines } from "./profile.ts";
import { views } from "#test/support/views.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import { renderDedicated as renderWith } from "./render.ts";
import type { Style } from "./style.ts";

/** Renders with every view, the profile views included, as the host does. */
const renderDedicated = (envelope: PublicEnvelope, style: Style) =>
  renderWith(envelope, style, views);

const sourceId = "00000000-0000-4000-8000-000000000001";
const skill = (name: string) => ({ kind: "skill", name, sourceRegistrationId: sourceId }) as const;
const agent = (name: string) => ({ kind: "agent", name, sourceRegistrationId: sourceId }) as const;
const digest = (character: string) => character.repeat(64);
/**
 * A terminal whose catalog holds the members and labels their source, so each reads by its shortest
 * reference and a link row by its source label.
 */
const labelled = styleOf({
  homeDirectory: testHome,
  width: 100,
  references: {
    entries: [
      { address: { kind: "skill", name: "review" }, sourceRegistrationId: sourceId },
      { address: { kind: "agent", name: "ship" }, sourceRegistrationId: sourceId },
    ],
    sources: [{ registration: { id: sourceId }, label: "personal-brain", labelOrigin: "declared" }],
  },
});

describe("profile check lines", () => {
  it("lists direct and required members, then each finding with its file, field and fix", () => {
    const lines = profileCheckLines(
      {
        kind: "profile-check",
        sourcePath: "/home/me/source",
        profileName: "daily",
        structural: "invalid",
        linkage: "incomplete",
        direct: [skill("review")],
        required: [agent("ship")],
        findings: [
          {
            code: "profile-member-missing",
            category: "linkage",
            severity: "error",
            message: "review is not in the catalog.",
            remedy: "Remove it.",
            file: "/home/me/source/profiles/daily.yaml",
            field: "members[0]",
          },
          {
            code: "profile-unused",
            category: "structure",
            severity: "warning",
            message: "Nothing uses it.",
            remedy: "Delete it.",
            file: "/elsewhere/daily.yaml",
          },
        ],
      },
      labelled,
    );
    expect(lines).toEqual([
      "Structure: invalid · Source linkage: incomplete",
      "Direct members (1)",
      "  skill review",
      "Required dependencies (1)",
      "  agent ship",
      "review is not in the catalog.",
      "error profile-member-missing",
      "  ~/source/profiles/daily.yaml · members[0]",
      "  Fix: Remove it.",
      "Nothing uses it.",
      "warning profile-unused",
      "  /elsewhere/daily.yaml",
      "  Fix: Delete it.",
    ]);
  });
});

const projectRoot = "/home/me/project";
const projectTarget = { _tag: "project-root", projectName: "demo", canonicalPath: projectRoot };
const linkCreate = (name: string, registrationId = sourceId) => ({
  _tag: "link-create",
  destinationPath: `${projectRoot}/.claude/skills/${name}`,
  evidence: {
    adapter: "claude",
    address: { kind: "skill", name, owner: "shared", sourceRegistrationId: registrationId },
    sourceDirectoryPath: `/home/me/source/skills/${name}`,
    sourceRegistrationId: registrationId,
    target: projectTarget,
  },
  relativeTarget: `../../../source/skills/${name}`,
});
const directoryCreate = {
  _tag: "directory-create",
  directoryPath: `${projectRoot}/.claude/skills`,
};
/**
 * The sync plan a profile application carries, as its payload publishes it: one claude unit, and
 * the project's docs plan, empty unless given.
 */
const syncOf = (
  actions: ReadonlyArray<unknown>,
  mounts: ReadonlyArray<unknown> = [
    { kind: "mount-plan", owner: "docs", actions: [], complete: true, issues: [] },
  ],
) => ({
  mounts,
  pendingRemovals: [],
  resources: {
    causes: [],
    projectNames: ["demo"],
    selection: { selector: { _tag: "project", projectName: "demo" }, targets: [projectTarget] },
    plan: {
      kind: "skill-reconciliation-plan",
      version: 1,
      namespaceResolutions: [],
      units: [
        {
          adapter: "claude",
          target: projectTarget,
          actions,
          collisions: [],
          conflicts: [],
          delivery: { agent: "delivered", hook: "delivered", skill: "delivered" },
          summary: {
            adopt: 0,
            blocked: 0,
            collision: 0,
            conflict: 0,
            create: actions.length,
            release: 0,
            remove: 0,
            retire: 0,
          },
        },
      ],
    },
  },
});

const applyPlan = (overrides: Record<string, unknown> = {}) => ({
  kind: "profile-apply",
  reference: "personal-brain:daily",
  refused: false,
  targets: [projectRoot],
  existing: [],
  direct: [skill("review")],
  required: [agent("ship")],
  findings: [],
  effects: [
    `directory-create: ${projectRoot}/.claude/skills`,
    `link-create: ${projectRoot}/.claude/skills/review`,
  ],
  sync: syncOf([directoryCreate, linkCreate("review")]),
  delivery: {
    notes: ["Cursor reads no agents."],
    skipped: [],
    incomplete: false,
  },
  ...overrides,
});

describe("profile apply view", () => {
  it("previews the fixed members, target and delivery effects", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "profile apply",
        plan: applyPlan({
          delivery: {
            notes: [
              "Cursor reads no agents.",
              `skill ${sourceId}:review: claude → .claude/skills/review`,
            ],
            skipped: [],
            incomplete: false,
          },
        }),
      }),
      labelled,
    );
    expect(text).toBe(
      [
        "tack profile apply · ✓ success",
        "",
        "Fixed profile personal-brain:daily · preview",
        "Target: ~/project",
        "Existing selection: none (computed defaults do not count)",
        "",
        "Direct members (1)",
        "  skill review",
        "Required dependencies (1)",
        "  agent ship",
        "",
        "Cursor reads no agents.",
        "skill review: claude → .claude/skills/review",
        "",
        "claude → demo · 2 to link",
        "  create  .claude/skills/        directory",
        "  create  .claude/skills/review  skill personal-brain:review",
        "",
        "Ambient user instructions and release-owned skills remain outside this target's profile control.",
        "",
      ].join("\n"),
    );
  });

  it.each([
    { command: "profile apply", kind: {} },
    {
      command: "bundle apply",
      kind: {
        kind: "bundle-apply",
        bundle: {
          ...manifest,
          identity: digest("d"),
          sources: manifest.sources.map(({ name: _name, ...source }) => source),
        },
        sources: [],
      },
    },
  ])(
    "$command previews the hook entries it writes, and what it wrote after",
    ({ command, kind }) => {
      const hook = { kind: "hook", name: "review-batches", sourceRegistrationId: sourceId };
      const settingsPath = `${projectRoot}/.claude/settings.local.json`;
      const plan = applyPlan({
        ...kind,
        direct: [hook],
        required: [],
        sync: {
          ...syncOf([]),
          settingsEntries: [
            {
              settingsPath,
              adapter: "claude",
              target: projectTarget,
              actions: [
                {
                  _tag: "entry-add",
                  resource: hook,
                  entries: [
                    {
                      event: "UserPromptSubmit",
                      group: { hooks: [{ type: "command", command: "tack-review" }] },
                    },
                  ],
                },
              ],
              conflicts: [],
              skipped: [],
            },
          ],
        },
      });
      const rendered = (applied?: Record<string, unknown>) =>
        flat(
          renderDedicated(
            envelopeOf({
              command,
              plan,
              ...(applied === undefined ? {} : { applied }),
            }),
            labelled,
          ) ?? "",
        );
      expect(rendered()).toContain(
        "Hook entries ~/project/.claude/settings.local.json · claude write review-batches",
      );
      expect(
        rendered({
          kind: "profile-apply-application",
          resources: { kind: "skill-reconciliation-application", units: [], version: 1 },
          mounts: [],
          settingsEntries: [{ _tag: "applied", settingsPath, target: projectTarget }],
        }),
      ).toContain(
        "Hook entries ~/project/.claude/settings.local.json · claude wrote review-batches",
      );
    },
  );

  it("lists each member an enabled adapter cannot take under that adapter, with the reason", () => {
    const skip = (adapter: string) => ({
      member: `agent ${sourceId}:ship`,
      adapter,
      reason: `Tack does not link agents for ${adapter}`,
    });
    const text = renderDedicated(
      envelopeOf({
        command: "profile apply",
        plan: applyPlan({
          delivery: {
            notes: [
              `skill ${sourceId}:review: claude → .claude/skills/review`,
              `agent ${sourceId}:ship: Tack does not link agents for cursor`,
              `agent ${sourceId}:ship: Tack does not link agents for codex`,
            ],
            skipped: [skip("cursor"), skip("codex")],
            incomplete: false,
          },
        }),
      }),
      labelled,
    );
    expect(text).toContain(
      [
        "skill review: claude → .claude/skills/review",
        "",
        "Skipped for cursor",
        "  agent ship: Tack does not link agents for cursor",
        "",
        "Skipped for codex",
        "  agent ship: Tack does not link agents for codex",
        "",
      ].join("\n"),
    );
  });

  it("names the verified bundle, its retained sources and the existing selection once applied", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "bundle apply",
        plan: applyPlan({
          kind: "bundle-apply",
          bundle: {
            ...manifest,
            identity: digest("b"),
            sources: manifest.sources.map(({ name: _name, ...source }) => source),
          },
          sources: [
            {
              sourceKey: "personal-brain",
              registrationId: sourceId,
              path: "/home/me/.tack/personal-brain",
            },
          ],
          existing: ["skill review", "skill audit"],
          findings: [{ code: "profile-drift", message: "Selection differs." }],
        }),
        applied: { kind: "profile-apply-application" },
      }),
      plainStyle,
    );
    expect(text).toContain("Fixed profile personal-brain:daily · intent retained\n");
    expect(text).toContain(`Verified bundle: ${digest("b")}\n`);
    expect(text).toContain(
      `Retained source ${bundleSourceLabel({ identity: digest("b"), sourceKey: "personal-brain" })} · from personal-brain · ~/.tack/personal-brain\n`,
    );
    expect(text).toContain("Existing selection: skill review, skill audit\n");
    expect(text).toContain("Selection differs.\nprofile-drift\n");
  });

  it("says a refused apply stopped before mutation, even without listed sources", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "bundle apply",
        classification: "domain",
        plan: applyPlan({
          kind: "bundle-apply",
          refused: true,
          bundle: { ...manifest, identity: digest("c") },
          sources: [],
        }),
      }),
      plainStyle,
    );
    expect(text).toContain("Fixed profile personal-brain:daily · refused before mutation\n");
    expect(text).toContain(`Verified bundle: ${digest("c")}\nTarget: ~/project\n`);
  });

  it("shows each delivery action's outcome once applied, never the raw effects", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "profile apply",
        plan: applyPlan(),
        applied: {
          mounts: [],
          pendingRemovals: [],
          resources: {
            kind: "skill-reconciliation-application",
            version: 1,
            units: [
              {
                adapter: "claude",
                target: projectTarget,
                status: "success",
                actions: [
                  { _tag: "applied", action: directoryCreate },
                  { _tag: "applied", action: linkCreate("review") },
                ],
              },
            ],
          },
        },
      }),
      labelled,
    );
    expect(text).toContain(
      [
        "claude → demo · 2 to link",
        "  applied  create  .claude/skills/        directory",
        "  applied  create  .claude/skills/review  skill personal-brain:review",
      ].join("\n"),
    );
    expect(text).not.toContain("link-create:");
    expect(text).not.toContain(projectRoot);
  });

  it.each([
    { targets: [projectRoot], shown: ".claude/skills/review" },
    { targets: [projectRoot, "/home/me/worktree"], shown: "~/project/.claude/skills/review" },
  ])(
    "shows a delivery note's destination relative to its one target: $targets",
    ({ targets, shown }) => {
      const text = renderDedicated(
        envelopeOf({
          command: "profile apply",
          plan: applyPlan({
            targets,
            delivery: {
              notes: [
                `skill ${sourceId}:review: claude → ${projectRoot}/.claude/skills/review`,
                "Cursor reads no agents.",
              ],
              skipped: [],
              incomplete: false,
            },
          }),
        }),
        labelled,
      );
      expect(text).toContain(`skill review: claude → ${shown}\nCursor reads no agents.\n`);
    },
  );

  const docsCreate = {
    action: "create",
    evidence: {
      destinationPath: `${projectRoot}/docs/guide`,
      projectName: "demo",
      owner: "docs",
      relativeTarget: "../../source/docs/guide",
      resource: { kind: "docs", name: "guide", sourceRegistrationId: sourceId },
      root: projectRoot,
      sourceDirectoryPath: "/home/me/source/docs/guide",
    },
  };
  it.each([
    { state: "planned", applied: null, row: "+ create ~/project/docs/guide" },
    {
      state: "applied",
      applied: {
        resources: { kind: "skill-reconciliation-application", version: 1, units: [] },
        mounts: [
          {
            kind: "mount-application",
            owner: "docs",
            actions: [{ _tag: "applied", action: docsCreate }],
            complete: true,
            issues: [],
          },
        ],
        pendingRemovals: [],
      },
      row: "✓ applied create ~/project/docs/guide",
    },
  ])(
    "lists the docs links a profile delivers beside its harness links, $state",
    ({ applied, row }) => {
      const text = renderDedicated(
        envelopeOf({
          command: "profile apply",
          plan: applyPlan({
            sync: syncOf(
              [],
              [
                {
                  kind: "mount-plan",
                  owner: "docs",
                  actions: [docsCreate],
                  complete: true,
                  issues: [],
                },
              ],
            ),
          }),
          applied,
        }),
        labelled,
      );
      expect(flat(text)).toContain(`Docs links ${row}`);
      expect(text).not.toContain("docs create:");
    },
  );

  const bundleId = "00000000-0000-4000-8000-0000000000b1";
  const label = bundleSourceLabel({ identity: digest("b"), sourceKey: "personal-brain" });
  it.each([
    {
      catalog: "does not hold the bundle yet",
      style: plainStyle,
      source: label,
      member: `${label}:review`,
    },
    {
      catalog: "already holds the bundle",
      style: styleOf({
        homeDirectory: testHome,
        width: 100,
        references: {
          entries: [{ address: { kind: "skill", name: "review" }, sourceRegistrationId: bundleId }],
          sources: [{ registration: { id: bundleId }, label: "kept" }],
        },
      }),
      source: "kept",
      member: "review",
    },
  ])(
    "names a bundle's members and sources by label when the catalog $catalog",
    ({ style, source, member }) => {
      const text = renderDedicated(
        envelopeOf({
          command: "bundle apply",
          plan: applyPlan({
            kind: "bundle-apply",
            reference: `${label}:daily`,
            bundle: {
              ...manifest,
              identity: digest("b"),
              sources: manifest.sources.map((sent) => ({ ...sent, name: "brain" })),
            },
            sources: [
              {
                sourceKey: "personal-brain",
                registrationId: bundleId,
                path: "/home/me/.tack/bundles/b/sources/personal-brain",
              },
            ],
            direct: [{ kind: "skill", name: "review", sourceRegistrationId: bundleId }],
            required: [],
            delivery: {
              notes: [`skill ${bundleId}:review: claude → .claude/skills/review`],
              skipped: [],
              incomplete: false,
            },
            sync: syncOf([linkCreate("review", bundleId)]),
          }),
        }),
        style,
      );
      expect(text).not.toContain(bundleId);
      expect(text).toContain(
        `Retained source ${source} · from brain · ~/.tack/bundles/b/sources/personal-brain\n`,
      );
      expect(text).toContain(`  skill ${member}\n`);
      expect(text).toContain(`skill ${member}: claude → .claude/skills/review\n`);
      // A link row names the source of its member, even when the bare name would do.
      expect(flat(text)).toContain(`create .claude/skills/review skill ${source}:review`);
    },
  );
});

const savePlan = (overrides: Record<string, unknown> = {}) => ({
  kind: "profile-save",
  input: { user: true, projectName: "demo" },
  file: "/home/me/source/profiles/daily.yaml",
  members: [{ address: skill("review"), origins: ["project demo", "user"] }],
  notes: ["Copied from the daily selection."],
  profileBefore: "",
  profileAfter: "members: [review]",
  declarationBefore: "profiles: []",
  declarationAfter: "profiles: [daily]",
  added: [skill("review")],
  removed: [agent("ship")],
  findings: [{ code: "profile-copy-note", severity: "warning", message: "One member is opt-in." }],
  ...overrides,
});

describe("profile save view", () => {
  it("previews the new profile file and the declaration change", () => {
    expect(
      renderDedicated(envelopeOf({ command: "profile save", plan: savePlan() }), labelled),
    ).toBe(
      [
        "tack profile save · ✓ success",
        "",
        "Copy daily selection → profile · preview",
        "~/source/profiles/daily.yaml",
        "",
        "Copied from the daily selection.",
        "",
        "skill review · project demo, user",
        "",
        "+ skill review",
        "- agent ship",
        "",
        "--- profile before",
        "(new file)",
        "+++ profile after",
        "members: [review]",
        "",
        "--- tack.yaml before",
        "profiles: []",
        "+++ tack.yaml after",
        "profiles: [daily]",
        "",
        "One member is opt-in.",
        "warning profile-copy-note",
        "",
        "Save changes only the source profile/declaration. Daily choices and links remain independent.",
        "",
      ].join("\n"),
    );
  });

  it("shows the old profile and an unchanged declaration once saved", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "profile save",
        plan: savePlan({
          profileBefore: "members: []",
          declarationAfter: "profiles: []",
        }),
        applied: { kind: "profile-save-application" },
      }),
      plainStyle,
    );
    expect(text).toContain("Copy daily selection → profile · saved\n");
    expect(text).toContain("--- profile before\nmembers: []\n");
    expect(text).toContain("\nDeclaration unchanged.\n");
    expect(text).not.toContain("tack.yaml before");
  });
});

describe("profile enable and disable view", () => {
  const change = {
    kind: "profile-layer-change",
    enabled: true,
    changed: true,
    namespace: { _tag: "project", projectName: "demo" },
    sourceRegistrationId: sourceId,
    profileName: "daily",
    members: [
      { address: skill("review"), outcome: "added" },
      { address: skill("lint"), outcome: "kept", by: "default" },
      { address: skill("notes"), outcome: "superseded" },
      { address: agent("ship"), outcome: "blocked" },
      {
        address: { kind: "docs", name: "guide", sourceRegistrationId: sourceId },
        outcome: "needs-project",
      },
      {
        address: { kind: "script", name: "run", sourceRegistrationId: sourceId },
        outcome: "by-reference",
      },
    ],
    picks: { include: 1, exclude: 2 },
    redundantPicks: [],
  };
  const view = (applied: Record<string, unknown>) =>
    renderDedicated(
      envelopeOf({
        command: "profile enable",
        applied: { ...change, ...applied },
      }),
      labelled,
    );

  it("says what the profile does to each member and leaves the picks as they are", () => {
    expect(flat(view({})).trim()).toBe(
      flat(
        [
          "tack profile enable · project demo · ✓ success",
          "Enabled profile personal-brain/daily for project demo.",
          "+ skill review from personal-brain/daily",
          "· skill personal-brain:lint from personal-brain/daily (already selected by default)",
          "○ skill personal-brain:notes kept out by your include of the same name",
          "! agent ship blocked by a required dependency",
          "! docs personal-brain:guide needs a project, so a user profile skips it",
          "· script personal-brain:run runs by reference, whatever is enabled",
          "Your picks are unchanged: 1 include, 2 excludes.",
          "Next",
          "tack sync --project demo",
        ].join(" "),
      ),
    );
  });

  it.each([
    [{ changed: false }, "is already enabled for project demo; nothing changed."],
    [{ enabled: false }, "Disabled profile personal-brain/daily for project demo."],
    [{ enabled: false, changed: false }, "is not enabled for project demo; nothing changed."],
    [
      { enabled: false, members: [{ address: skill("lint"), outcome: "kept", by: "include" }] },
      "stays: included by you",
    ],
    [
      {
        members: [
          {
            address: { kind: "docs", name: "guide", sourceRegistrationId: sourceId },
            outcome: "extension-off",
          },
        ],
      },
      "· docs personal-brain:guide unused while the docs extension is off",
    ],
    [
      { enabled: false, members: [{ address: skill("lint"), outcome: "removed" }] },
      "leaves the selection",
    ],
  ])("words %j", (applied, expected) => {
    expect(flat(view(applied))).toContain(expected);
  });
});

const manifest = {
  version: 1,
  identity: digest("a"),
  profile: { sourceKey: "personal-brain", name: "daily", path: "profiles/daily.yaml" },
  sources: [
    {
      key: "personal-brain",
      name: "personal-brain",
      bindings: { helpers: "helpers" },
      resources: [
        {
          kind: "skill",
          name: "review",
          path: "skills/review",
          direct: true,
          provenance: {
            location: "https://example.test/repo.git",
            revision: "abc123",
            upstreamPath: "skills/review",
            importedDigest: digest("d"),
            currentDigest: digest("e"),
          },
        },
      ],
      prerequisites: ["Install ripgrep."],
    },
    {
      key: "helpers",
      bindings: {},
      resources: [{ kind: "agent", name: "ship", path: "agents/ship.md", direct: false }],
      prerequisites: [],
    },
  ],
  files: [
    { path: "skills", kind: "directory", size: 0, mode: 0o755, sha256: digest("0") },
    { path: "skills/review/SKILL.md", kind: "file", size: 12, mode: 0o644, sha256: digest("1") },
  ],
};
const inventory = [
  `Bundle version 1 · ${digest("a")}`,
  "Profile daily · defining source personal-brain",
  "Source personal-brain · personal-brain",
  "  source requirement helpers → helpers",
  `  direct skill review · skills/review · imported from https://example.test/repo.git @ abc123; current bytes ${digest("e")}`,
  "  Setup: Install ripgrep.",
  "Source helpers",
  "  required agent ship · agents/ship.md",
].join("\n");
const payload = [
  "Exact payload (2 files/directories)",
  `  dir  755 0 B skills · sha256 ${digest("0")}`,
  `  file 644 12 B skills/review/SKILL.md · sha256 ${digest("1")}`,
].join("\n");

describe("bundle export view", () => {
  it("previews the inventory and exact payload of the snapshot", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "bundle export",
        plan: {
          kind: "bundle-export",
          reference: "personal-brain:daily",
          output: "/home/me/daily.tackbundle",
          manifest,
          files: manifest.files,
          findings: [],
          refused: false,
        },
      }),
      plainStyle,
    );
    expect(text).toContain("Content snapshot personal-brain:daily · preview\n~/daily.tackbundle\n");
    expect(text).toContain(`\n${inventory}\n\n${payload}\n`);
  });

  it("shows refusals without an inventory when no manifest could be built", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "bundle export",
        classification: "domain",
        plan: {
          kind: "bundle-export",
          reference: "personal-brain:daily",
          output: "/tmp/daily.tackbundle",
          files: [],
          findings: [{ code: "bundle-sensitive-path", message: ".env is refused." }],
          refused: true,
        },
        applied: { exported: true },
      }),
      plainStyle,
    );
    expect(text).toContain(
      "Content snapshot personal-brain:daily · exported\n/tmp/daily.tackbundle\n",
    );
    expect(text).not.toContain("Bundle version");
    expect(text).toContain(
      "Exact payload (0 files/directories)\n\n.env is refused.\nbundle-sensitive-path\n",
    );
  });
});

describe("bundle inspect view", () => {
  it("reads out the inventory and payload without validating them", () => {
    const text = renderDedicated(
      envelopeOf({
        command: "bundle inspect",
        result: { kind: "profile-bundle-inspection", file: "/home/me/daily.tackbundle", manifest },
      }),
      plainStyle,
    );
    expect(text).toContain(
      `Content bundle inventory · ~/daily.tackbundle\n\n${inventory}\n\n${payload}\n`,
    );
    expect(text).toContain("Inventory read-out only.");
  });
});

describe("profile views", () => {
  it("decline a payload their producer's schema does not decode", () => {
    const commandPaths = [
      "profile apply",
      "bundle apply",
      "profile save",
      "bundle export",
      "bundle inspect",
    ];
    for (const commandPath of commandPaths) {
      // An inspection with no payload at all is a failure, which its own view shows.
      const candidates =
        commandPath === "bundle inspect"
          ? [{ unexpected: true }, { kind: "other" }, []]
          : [{ unexpected: true }, { kind: "other" }, [], null];
      for (const candidate of candidates) {
        const envelope = envelopeOf({ command: commandPath, plan: candidate, result: candidate });
        expect(renderDedicated(envelope, plainStyle), commandPath).toBeUndefined();
      }
    }
  });

  it("ends a bundle that cannot be inspected with the command its failure names", () => {
    const failure = envelopeOf({
      command: "bundle inspect",
      classification: "domain",
      diagnostics: [
        {
          code: "profile-bundle-file-access-failed",
          severity: "error",
          message: "Bundle file /ci.tgz cannot be read: it does not exist.",
        },
      ],
    });
    const text = renderDedicated({ ...failure, next: ["tack bundle export --help"] }, plainStyle);
    expect(text?.trimEnd().split("\n").slice(-2)).toEqual(["Next", "  tack bundle export --help"]);
  });
});
