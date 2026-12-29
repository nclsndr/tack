import { ExtensionError } from "../../src/features/extensions/extensions.ts";
import { BundleError } from "../../src/domain/bundles/bundle-error.ts";
import { ProfileLayerError } from "../../src/features/profiles/profile-layer.ts";
import { ProjectHooksError } from "../../src/features/choices/project-hooks.ts";
import { FixedProfileError } from "../../src/domain/profiles/profile-application.ts";
import { describe, expect, it } from "@effect/vitest";
import { hostFailureOf } from "#test/support/extension-failures.ts";
import { InvocationError } from "../../src/cli/commands/index.ts";
import {
  errorRegistry,
  ExplorerInterruptedError,
  HostConfigurationError,
  outcomeForError,
} from "../../src/cli/envelope/errors.ts";
import {
  ChoiceProjectNotFoundError,
  ChoiceProjectRemovingError,
  ChoiceUserLinkedError,
} from "../../src/features/choices/choice.ts";
import { DocsError } from "@tackup/extension-docs/docs-error";
import { HistoryNotFoundError } from "@tackup/extension-scripts/execution";
import { ImportError } from "../../src/features/imports/import-error.ts";
import { ResourceReferenceError } from "../../src/features/sources/resource-reference.ts";
import { AdapterDisablementValidationError } from "../../src/features/removal/adapter-disablement.ts";
import {
  ProjectNotFoundError,
  ProjectRegistrationConflictError,
  ProjectRootOwnershipError,
  TargetSelectionError,
} from "../../src/features/projects/project.ts";
import {
  ProjectStorageError,
  ProjectValidationError,
} from "../../src/features/projects/project-observation.ts";
import { ProjectRefreshEvidenceError } from "../../src/features/refresh/project-refresh.ts";
import {
  ProjectFolderTakenError,
  ProjectNameTakenError,
} from "../../src/features/registration/project-rename.ts";
import {
  AdapterNotEnabledError,
  AdapterDisablementRequiredError,
} from "../../src/features/reconciliation/adapter.ts";
import {
  RemovalProjectNotFoundError,
  RemovalRootNotFoundError,
} from "../../src/domain/reconciliation/removal-schema.ts";
import {
  BuiltInCopyError,
  SourceNameTakenError,
  SourcePathConflictError,
  SourceRegistrationNotFoundError,
  SourceStorageError,
  SourceValidationError,
} from "../../src/features/sources/source.ts";
import { SourceRemovalError } from "../../src/features/removal/source-removal.ts";
import { SourceReferenceError } from "../../src/features/sources/source-reference.ts";
import { SourceAddRequestError } from "../../src/features/sources/source-scaffold.ts";
import { ResourceNameTakenError } from "../../src/features/sources/catalog.ts";

/** The skill `review` of the source `source`, in its folder under `/Users/ada`. */
const namedReview = (source: string) => ({
  kind: "skill" as const,
  name: "review",
  source,
  sourcePath: `/Users/ada/${source}`,
  sourceRegistrationId:
    source === "kit"
      ? "7d1c3b0e-4f5a-4c2b-9e8d-1a2b3c4d5e6f"
      : "2d6367a2-6fb0-435b-bf0b-c561c6ce0cf8",
  path: `/Users/ada/${source}/skills/review`,
});
import { ExecutionError } from "@tackup/extension-scripts/services/execution-platform";
import { GitCommandError, GitOutputParseError } from "../../src/services/git.ts";
import { ImportFetchError } from "../../src/services/import-remote.ts";
import { ReaderEngineStartError } from "@tackup/definitions";
import { ReaderSearchError } from "@tackup/extension-docs/services/reader-corpus";
import {
  StateBusyError,
  StateConfigurationError,
  StateCorruptError,
  StateFormatUnsupportedError,
  StateMutationError,
  StateNotInitializedError,
  StateStorageError,
} from "../../src/services/state-store.ts";

type Case = {
  readonly error: Parameters<typeof hostFailureOf>[0];
  readonly classification: string;
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
  readonly next?: unknown;
};

const notRegistered = (projectName: string) =>
  `Project "${projectName}" is not registered. Run \`tack project\` to list registered projects and roots.`;
const storageFailure = "Tack could not safely access persisted data.";

/** One case per registered tag: the specific code, the feature's message and its safe fields. */
/** A skill of the source vendor-kit named `name`, which Tack generates for `generatedFor`. */
const generatedNameTaken = (name: string, generatedFor: string) => ({
  resource: {
    kind: "skill" as const,
    name,
    source: "vendor-kit",
    sourcePath: "/Users/ada/src/vendor-kit",
    sourceRegistrationId: "7d1c3b0e-4f5a-4c2b-9e8d-1a2b3c4d5e6f",
    path: `/Users/ada/src/vendor-kit/skills/${name}`,
  },
  holder: { _tag: "generated" as const, generatedFor },
});

const cases: ReadonlyArray<Case> = [
  {
    error: new BuiltInCopyError({
      code: "builtin-copy-failed",
      message: "Tack could not copy its built-in skills into /home/.tack/builtins.",
      path: "/home/.tack/builtins",
    }),
    classification: "persistence",
    code: "builtin-copy-failed",
    message: "Tack could not copy its built-in skills into /home/.tack/builtins.",
    details: { path: "/home/.tack/builtins" },
  },
  {
    error: new BundleError({ code: "profile-bundle-invalid", message: "Repair the artifact." }),
    classification: "domain",
    code: "profile-bundle-invalid",
    message: "Repair the artifact.",
  },
  {
    error: new BundleError({
      code: "profile-bundle-file-access-failed",
      message: "Bundle file /ci.tgz cannot be read: it does not exist.",
      path: "/ci.tgz",
      reason: "NotFound",
      operation: "stat",
      next: [["tack", "bundle", "export", "--help"]],
    }),
    classification: "domain",
    code: "profile-bundle-file-access-failed",
    message: "Bundle file /ci.tgz cannot be read: it does not exist.",
    details: { path: "/ci.tgz", reason: "NotFound", operation: "stat" },
    next: [["tack", "bundle", "export", "--help"]],
  },
  {
    error: new FixedProfileError({
      code: "profile-fixed-context",
      message: "Use a separate daily context.",
    }),
    classification: "domain",
    code: "profile-fixed-context",
    message: "Use a separate daily context.",
  },
  {
    error: new ProfileLayerError({
      code: "profile-undeclared",
      message: "tools:gone is not declared.",
      findings: [{ code: "profile-undeclared", message: "tools:gone is not declared." }],
    }),
    classification: "domain",
    code: "profile-undeclared",
    message: "tools:gone is not declared.",
    details: {
      findings: [{ code: "profile-undeclared", message: "tools:gone is not declared." }],
    },
  },
  {
    error: new ProjectHooksError({
      code: "project-hooks-unsupported",
      message: "claude has no hook file a team commits that Tack writes.",
    }),
    classification: "invalid-invocation",
    code: "project-hooks-unsupported",
    message: "claude has no hook file a team commits that Tack writes.",
  },
  {
    error: new ResourceReferenceError({
      code: "resource-ambiguous",
      message: "Review matches two resources.",
      candidates: ["tack script run team:review", "tack script run me:review"],
    }),
    classification: "invalid-configuration",
    code: "resource-ambiguous",
    message: "Review matches two resources.",
    details: { candidates: ["tack script run team:review", "tack script run me:review"] },
  },
  {
    error: new ResourceReferenceError({
      code: "resource-not-found",
      message: "No healthy resource matches review.",
      candidates: [],
      next: [["tack", "catalog"]],
    }),
    classification: "invalid-configuration",
    code: "resource-not-found",
    message: "No healthy resource matches review.",
    details: { candidates: [] },
    next: [["tack", "catalog"]],
  },
  {
    error: new ExplorerInterruptedError({
      code: "interrupted",
      message: "The command was interrupted.",
    }),
    classification: "interruption",
    code: "interrupted",
    message: "The command was interrupted.",
  },
  {
    error: new AdapterDisablementValidationError({ message: "Plan shape is invalid." }),
    classification: "internal",
    code: "adapter-disablement-plan-invalid",
    message: "Plan shape is invalid.",
  },
  {
    error: new AdapterNotEnabledError({
      adapters: ["codex"],
      code: "adapter-not-enabled",
      enabledAdapters: ["cursor"],
      message: "Adapters codex are not enabled.",
    }),
    classification: "invalid-configuration",
    code: "adapter-not-enabled",
    message:
      "Adapter codex is not enabled, so sync does not link for it. Run `tack adapter enable codex` to preview enabling it and linking it on every target.",
    details: { adapters: ["codex"], enabledAdapters: ["cursor"] },
    next: [["tack", "adapter", "enable", "codex"]],
  },
  {
    error: new ExtensionError({
      code: "extension-package-missing",
      extension: "docs",
      command: ["npm", "install", "--global", "@tackup/docs@0.1.0"],
      message: "The docs extension needs @tackup/docs.",
      next: [
        ["npm", "install", "--global", "@tackup/docs@0.1.0"],
        ["tack", "extension", "enable", "docs"],
      ],
    }),
    classification: "invalid-configuration",
    code: "extension-package-missing",
    message: "The docs extension needs @tackup/docs.",
    details: {
      extension: "docs",
      command: ["npm", "install", "--global", "@tackup/docs@0.1.0"],
    },
    next: [
      ["npm", "install", "--global", "@tackup/docs@0.1.0"],
      ["tack", "extension", "enable", "docs"],
    ],
  },
  {
    error: new SourceNameTakenError({
      code: "source-name-taken",
      message: "The label tack-docs is declared by two sources.",
      next: [["tack", "extension", "enable", "docs"]],
    }),
    classification: "invalid-configuration",
    code: "source-name-taken",
    message: "The label tack-docs is declared by two sources.",
    next: [["tack", "extension", "enable", "docs"]],
  },
  {
    error: new AdapterDisablementRequiredError({
      adapters: ["claude", "cursor"],
      code: "adapter-reenablement-blocked",
      message: "Adapters cannot be enabled until their pending disablement cleanup settles.",
    }),
    classification: "domain",
    code: "adapter-reenablement-blocked",
    message: "Adapters cannot be enabled until their pending disablement cleanup settles.",
    details: { adapters: ["claude", "cursor"] },
  },
  {
    error: new ChoiceProjectNotFoundError({
      code: "choice-project-not-found",
      projectName: "nope",
    }),
    classification: "invalid-configuration",
    code: "project-not-found",
    message: notRegistered("nope"),
    details: { projectName: "nope" },
    next: [["tack", "project"]],
  },
  {
    error: new ChoiceProjectRemovingError({ code: "choice-project-removing", projectName: "old" }),
    classification: "domain",
    code: "choice-project-removing",
    message: 'Project "old" is being removed, so its choices cannot change.',
    details: { projectName: "old" },
  },
  {
    error: new ChoiceUserLinkedError({
      code: "project-exclude-refused",
      address: {
        kind: "skill",
        name: "review",
        sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
      },
      projectName: "app",
      message: "Project app cannot hide skill review.",
      next: [["tack", "pick", "exclude", "tools:skill:review", "--user"]],
    }),
    classification: "invalid-invocation",
    code: "project-exclude-refused",
    message: "Project app cannot hide skill review.",
    details: {
      subject: {
        address: {
          kind: "skill",
          name: "review",
          sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
        },
        projectName: "app",
      },
    },
    next: [["tack", "pick", "exclude", "tools:skill:review", "--user"]],
  },
  {
    error: new DocsError({ code: "docs-default-unset", message: "Configure a default." }),
    classification: "invalid-configuration",
    code: "docs-default-unset",
    message: "Configure a default.",
  },
  {
    error: new DocsError({
      code: "docs-mount-unavailable",
      message: "The mount is absent.",
      next: [["tack", "sync", "--no-adapters", "--project", "demo", "--apply"]],
    }),
    classification: "domain",
    code: "docs-mount-unavailable",
    message: "The mount is absent.",
    next: [["tack", "sync", "--no-adapters", "--project", "demo", "--apply"]],
  },
  {
    error: new DocsError({ code: "docs-destination-changed", message: "The destination changed." }),
    classification: "domain",
    code: "docs-destination-changed",
    message: "The destination changed.",
  },
  {
    error: new DocsError({ code: "docs-future-code", message: "Not yet registered." }),
    classification: "invalid-configuration",
    code: "docs-future-code",
    message: "Not yet registered.",
  },
  {
    error: new ExecutionError({
      classification: "invalid-configuration",
      code: "run_project_not_registered",
      details: { projectName: "nope" },
      message: "Project is not registered.",
      stage: "resolution",
    }),
    classification: "invalid-configuration",
    code: "run_project_not_registered",
    message: "Project is not registered.",
    details: { outcome: { projectName: "nope" }, stage: "resolution" },
  },
  {
    error: new GitCommandError({
      args: ["rev-parse", "--git-common-dir"],
      code: "git-process-failed",
      command: "git",
      cwd: "/outside",
      exitCode: 128,
      message: "Git exited with code 128.",
      phase: "exit",
      stderr: "fatal: not a git repository\n",
    }),
    classification: "domain",
    code: "git-process-failed",
    message: "Git exited with code 128.",
    details: {
      args: ["rev-parse", "--git-common-dir"],
      command: "git",
      cwd: "/outside",
      exitCode: 128,
      phase: "exit",
      stderr: "fatal: not a git repository\n",
    },
  },
  {
    error: new GitOutputParseError({ command: "git worktree list", message: "Malformed." }),
    classification: "domain",
    code: "git-output-invalid",
    message: "Malformed.",
    details: { command: "git worktree list" },
  },
  {
    error: new HistoryNotFoundError({ runId: "00000000-0000-4000-8000-000000000000" }),
    classification: "domain",
    code: "history-not-found",
    message: "No retained run has this identifier.",
    details: { runId: "00000000-0000-4000-8000-000000000000" },
  },
  {
    error: new HostConfigurationError({
      code: "home-directory-unavailable",
      message: "The operator home directory is unavailable.",
    }),
    classification: "invalid-configuration",
    code: "home-directory-unavailable",
    message: "The operator home directory is unavailable.",
  },
  {
    error: new ImportError({
      code: "import-selection-unknown",
      message: "The location has no skill named x.",
      details: { available: ["pdf"] },
    }),
    classification: "invalid-configuration",
    code: "import-selection-unknown",
    message: "The location has no skill named x.",
    details: { available: ["pdf"] },
  },
  {
    error: new ImportError({ code: "import-write-failed", message: "Nothing was changed." }),
    classification: "domain",
    code: "import-write-failed",
    message: "Nothing was changed.",
  },
  {
    error: new ImportError({
      code: "import-not-found",
      message: "Nothing has been imported.",
      details: { imported: [] },
      next: [["tack", "import"]],
    }),
    classification: "invalid-configuration",
    code: "import-not-found",
    message: "Nothing has been imported.",
    details: { imported: [] },
    next: [["tack", "import"]],
  },
  {
    error: new ImportFetchError({
      code: "import-network-failed",
      message: "Git could not reach the remote.",
    }),
    classification: "domain",
    code: "import-network-failed",
    message: "Git could not reach the remote.",
  },
  {
    error: new InvocationError({ code: "invalid-flag", command: "sync", message: "No --apply." }),
    classification: "invalid-invocation",
    code: "invalid-flag",
    message: "No --apply.",
  },
  {
    error: new InvocationError({
      code: "invalid-selector",
      command: "sync",
      message: "--project takes a project name.",
      next: [["tack", "project"]],
    }),
    classification: "invalid-invocation",
    code: "invalid-selector",
    message: "--project takes a project name.",
    next: [["tack", "project"]],
  },
  {
    error: new ProjectNotFoundError({ code: "project-not-found", projectName: "nope" }),
    classification: "invalid-configuration",
    code: "project-not-found",
    message: notRegistered("nope"),
    details: { projectName: "nope" },
    next: [["tack", "project"]],
  },
  {
    error: new ProjectNameTakenError({
      code: "project-name-taken",
      projectName: "demo",
      newName: "app",
    }),
    classification: "domain",
    code: "project-name-taken",
    message:
      'Project "app" is already registered. Choose another name, or remove that project first.',
    details: { projectName: "demo", newName: "app" },
    next: [["tack", "project"]],
  },
  {
    error: new ProjectFolderTakenError({
      code: "project-folder-taken",
      projectName: "demo",
      newName: "app",
      path: "/state/extensions/docs/reviews/app",
    }),
    classification: "domain",
    code: "project-folder-taken",
    message:
      'The folder /state/extensions/docs/reviews/app already holds files of a project named "app", so project "demo" keeps its name. Move that folder away, then rename again.',
    details: { projectName: "demo", newName: "app", path: "/state/extensions/docs/reviews/app" },
  },
  {
    error: new ProjectRefreshEvidenceError({
      code: "project-refresh-evidence-unaccounted",
      projectName: "demo",
      roots: ["/gone/a", "/gone/b"],
    }),
    classification: "domain",
    code: "project-refresh-evidence-unaccounted",
    message:
      'Project "demo" cannot be removed by refresh while managed links or cleanup obligations remain under roots refresh cannot account for: /gone/a, /gone/b.',
    details: { projectName: "demo", roots: ["/gone/a", "/gone/b"] },
  },
  {
    error: new ProjectRegistrationConflictError({
      code: "project-registration-conflict",
      existingAnchor: "/repo/.git",
      existingRoots: ["/repo"],
      observedAnchor: "/repo/.git",
      observedRoots: ["/repo", "/repo-feature"],
      projectName: "demo",
    }),
    classification: "domain",
    code: "project-registration-conflict",
    message:
      'Project "demo" is already registered for this repository with different roots or a pending removal. Run `tack project refresh --project demo --apply` to update its registration.',
    details: {
      existingAnchor: "/repo/.git",
      existingRoots: ["/repo"],
      observedAnchor: "/repo/.git",
      observedRoots: ["/repo", "/repo-feature"],
      projectName: "demo",
    },
    next: [["tack", "project", "refresh", "--project", "demo", "--apply"]],
  },
  {
    error: new ProjectRegistrationConflictError({
      code: "project-registration-conflict",
      existingAnchor: "/other/.git",
      existingRoots: ["/other"],
      observedAnchor: "/repo/.git",
      observedRoots: ["/repo"],
      projectName: "demo",
    }),
    classification: "domain",
    code: "project-registration-conflict",
    message:
      'Project "demo" is already registered for a different repository (/other/.git). Choose another project name.',
    details: {
      existingAnchor: "/other/.git",
      existingRoots: ["/other"],
      observedAnchor: "/repo/.git",
      observedRoots: ["/repo"],
      projectName: "demo",
    },
  },
  {
    error: new ProjectRootOwnershipError({
      canonicalRoot: "/repo",
      code: "root-already-registered",
      conflictingProjectName: "first",
      projectName: "second",
    }),
    classification: "domain",
    code: "root-already-registered",
    message: 'Root /repo is already registered to project "first".',
    details: { canonicalRoot: "/repo", conflictingProjectName: "first", projectName: "second" },
  },
  {
    error: new ProjectStorageError({
      code: "project-access-failed",
      message: "EACCES: raw platform text",
      operation: "realPath",
      path: "/repo",
    }),
    classification: "persistence",
    code: "project-access-failed",
    message: storageFailure,
    details: { operation: "realPath", path: "/repo" },
  },
  {
    error: new ProjectValidationError({
      code: "repository-cwd-missing",
      message: "The repository directory does not exist.",
      path: "/missing",
    }),
    classification: "invalid-configuration",
    code: "repository-cwd-missing",
    message: "The repository directory does not exist.",
    details: { path: "/missing" },
  },
  {
    error: new ReaderSearchError({ kind: "read", message: "Corpus unreadable." }),
    classification: "internal",
    code: "reader-search-read",
    message: "Corpus unreadable.",
  },
  {
    error: new ReaderEngineStartError({ kind: "port-in-use", message: "Port 4321 is in use." }),
    classification: "domain",
    code: "reader-port-in-use",
    message: "Port 4321 is in use.",
  },
  {
    error: new RemovalProjectNotFoundError({ projectName: "nope" }),
    classification: "invalid-configuration",
    code: "project-not-found",
    message: notRegistered("nope"),
    details: { projectName: "nope" },
    next: [["tack", "project"]],
  },
  {
    error: new RemovalRootNotFoundError({ canonicalRoot: "/repo", projectName: "demo" }),
    classification: "invalid-configuration",
    code: "project-root-not-found",
    message: 'Root /repo is not registered to project "demo".',
    details: { canonicalRoot: "/repo", projectName: "demo" },
  },
  {
    error: new ResourceNameTakenError({
      code: "resource-name-taken",
      uses: [
        {
          resource: namedReview("kit"),
          holder: { _tag: "resource", resource: namedReview("tools") },
        },
      ],
    }),
    classification: "invalid-configuration",
    code: "resource-name-taken",
    message:
      "The skill review of the source kit at /Users/ada/kit/skills/review has the name of the skill review of the source tools at /Users/ada/tools/skills/review. Each skill or agent name is unique across Tack's sources and the skills Tack generates. Rename one of them.",
    details: {
      subject: namedReview("kit"),
      holder: { _tag: "resource", resource: namedReview("tools") },
    },
  },
  {
    error: new ResourceNameTakenError({
      code: "resource-name-taken",
      uses: [generatedNameTaken("tack-guidance-tk", "the guidance of the source tack")],
    }),
    classification: "invalid-configuration",
    code: "resource-name-taken",
    message:
      "The skill tack-guidance-tk of the source vendor-kit at /Users/ada/src/vendor-kit/skills/tack-guidance-tk has the name of the skill Tack generates for the guidance of the source tack. Each skill or agent name is unique across Tack's sources and the skills Tack generates. Rename that skill: its folder and the name in its SKILL.md.",
    details: {
      subject: generatedNameTaken("tack-guidance-tk", "the guidance of the source tack").resource,
      holder: { _tag: "generated", generatedFor: "the guidance of the source tack" },
    },
    next: [["tack", "source", "check", "/Users/ada/src/vendor-kit"]],
  },
  {
    error: new SourceAddRequestError({
      code: "declaration-config-required",
      message: "/brain has no tack.yaml. Write its tack.yaml as JSON.",
      next: [["tack", "guide", "tack-yaml"]],
    }),
    classification: "invalid-invocation",
    code: "declaration-config-required",
    message: "/brain has no tack.yaml. Write its tack.yaml as JSON.",
    next: [["tack", "guide", "tack-yaml"]],
  },
  {
    error: new SourcePathConflictError({
      code: "source-path-already-registered",
      conflictingRegistrationId: "id-1",
      registrationId: "id-2",
      sourcePath: "/source",
    }),
    classification: "domain",
    code: "source-path-already-registered",
    message: "Source path /source is already registered as source id-1.",
    details: { conflictingRegistrationId: "id-1", registrationId: "id-2", sourcePath: "/source" },
  },
  {
    error: new SourceReferenceError({
      code: "source-not-found",
      message: "No registered source has the label or registration ID gone.",
    }),
    classification: "invalid-configuration",
    code: "source-not-found",
    message: "No registered source has the label or registration ID gone.",
    next: [["tack", "source"]],
  },
  {
    error: new SourceRemovalError({
      code: "source-builtin",
      message: "The built-in source ships with Tack and cannot be removed.",
    }),
    classification: "domain",
    code: "source-builtin",
    message: "The built-in source ships with Tack and cannot be removed.",
  },
  {
    error: new SourceRegistrationNotFoundError({
      code: "registration-not-found",
      registrationId: "id-9",
    }),
    classification: "domain",
    code: "registration-not-found",
    message: "No source registration has id id-9. Run `tack source` to list registered sources.",
    details: { registrationId: "id-9" },
    next: [["tack", "source"]],
  },
  {
    error: new SourceStorageError({
      code: "source-access-failed",
      message: "EACCES: raw platform text",
      operation: "readFile",
      path: "/source/tack.yaml",
    }),
    classification: "persistence",
    code: "source-access-failed",
    message: storageFailure,
    details: { operation: "readFile", path: "/source/tack.yaml" },
  },
  {
    error: new SourceValidationError({
      code: "source-missing",
      message: "The source path does not exist.",
      sourcePath: "/missing",
    }),
    classification: "invalid-configuration",
    code: "source-missing",
    message: "The source path does not exist.",
    details: { sourcePath: "/missing" },
  },
  {
    error: new StateBusyError({ lockPath: "/state/lock" }),
    classification: "domain",
    code: "state-busy",
    message:
      "The state writer lock at /state/lock has no known owner. Remove it only after confirming no writer is running.",
    details: { lockPath: "/state/lock" },
  },
  {
    error: new StateBusyError({ lockPath: "/state/lock", ownerPid: 123 }),
    classification: "domain",
    code: "state-busy",
    message: "The state writer lock at /state/lock records process 123 as its owner.",
    details: { lockPath: "/state/lock", ownerPid: 123 },
  },
  {
    error: new StateConfigurationError({ message: "TACK_STATE_DIR must not be empty." }),
    classification: "invalid-configuration",
    code: "state-configuration-invalid",
    message: "TACK_STATE_DIR must not be empty.",
  },
  {
    error: new StateCorruptError({
      message: 'Expected no excess property\n  at ["data"]["x"]',
      statePath: "/state/s.json",
    }),
    classification: "persistence",
    code: "state-corrupt",
    message:
      'The state file /state/s.json is corrupt: Expected no excess property at ["data"]["x"]. Tack changed nothing in it. Repair the file by hand, or move it aside and run `tack --state-dir /state state init` to start empty: links it recorded stay on disk, and `tack sync` reports them as foreign-destination until you remove them.',
    details: { statePath: "/state/s.json" },
  },
  {
    error: new StateCorruptError({
      message: 'Expected no excess property\n  at ["extension"]',
      statePath: "/state/s.json",
      writtenByNewerTack: true,
    }),
    classification: "persistence",
    code: "state-corrupt",
    message:
      'The state file /state/s.json holds fields this release does not know, so a newer tack most likely wrote it: Expected no excess property at ["extension"]. Tack changed nothing in it. Run `tack upgrade`.',
    details: { statePath: "/state/s.json", writtenByNewerTack: true },
    next: [["tack", "upgrade"]],
  },
  {
    error: new StateFormatUnsupportedError({ foundFormat: 5, statePath: "/state/s.json" }),
    classification: "persistence",
    code: "state-format-unsupported",
    message:
      "State format 5 at /state/s.json was written by a newer tack. This release reads format 1. Run `tack upgrade`.",
    details: { foundFormat: 5, statePath: "/state/s.json" },
    next: [["tack", "upgrade"]],
  },
  {
    error: new StateMutationError({ message: "raw", statePath: "/state/s.json" }),
    classification: "persistence",
    code: "state-mutation-failed",
    message: storageFailure,
    details: { statePath: "/state/s.json" },
  },
  {
    error: new StateNotInitializedError({ statePath: "/state/s.json", explicitDirectory: true }),
    classification: "invalid-configuration",
    code: "state-not-initialized",
    message:
      "Tack state is absent at /state/s.json. Run `tack --state-dir /state state init` to initialize this exact directory.",
    details: { statePath: "/state/s.json" },
    next: [["tack", "--state-dir", "/state", "state", "init"]],
  },
  {
    error: new StateNotInitializedError({
      statePath: "/home/.tack/state.json",
      explicitDirectory: false,
    }),
    classification: "invalid-configuration",
    code: "state-not-initialized",
    message:
      "Tack is not set up on this machine: there is no state at /home/.tack/state.json. Run `tack init` to set it up.",
    details: { statePath: "/home/.tack/state.json" },
    next: [["tack", "init"]],
  },
  {
    error: new StateStorageError({ message: "raw", operation: "rename", path: "/state/s.json" }),
    classification: "persistence",
    code: "state-storage-failed",
    message: storageFailure,
    details: { operation: "rename", path: "/state/s.json" },
  },
  {
    error: new TargetSelectionError({
      code: "bare-target-requires-registered-root",
      message: "Bare target selection requires a cwd inside a registered active root.",
      path: "/outside",
    }),
    classification: "invalid-configuration",
    code: "bare-target-requires-registered-root",
    message: "Bare target selection requires a cwd inside a registered active root.",
    details: { path: "/outside" },
  },
];

describe("CLI error registry", () => {
  it("reports one error per skill that takes a generated skill's name, and checks each source once", () => {
    const outcome = outcomeForError(
      new ResourceNameTakenError({
        code: "resource-name-taken",
        uses: [
          generatedNameTaken("tack-user-resources", "the skills and agents linked for the user"),
          generatedNameTaken("tack-guidance-tk", "the guidance of the source tack"),
        ],
      }),
    );
    expect(outcome.diagnostics.map(({ code, severity }) => `${severity}:${code}`)).toEqual([
      "error:resource-name-taken",
      "error:resource-name-taken",
    ]);
    expect(outcome.next).toEqual([["tack", "source", "check", "/Users/ada/src/vendor-kit"]]);
  });

  it("covers every registered failure tag with a pinned case", () => {
    expect(new Set(cases.map((entry) => hostFailureOf(entry.error)._tag))).toEqual(
      new Set(Object.keys(errorRegistry)),
    );
  });

  it.each(cases)("maps $error._tag to $code", (entry) => {
    expect(outcomeForError(hostFailureOf(entry.error))).toEqual({
      classification: entry.classification,
      diagnostics: [
        {
          code: entry.code,
          ...(entry.details === undefined ? {} : { details: entry.details }),
          message: entry.message,
          severity: "error",
        },
      ],
      ...(entry.next === undefined ? {} : { next: entry.next }),
    });
  });
});
