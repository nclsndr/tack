import { Schema } from "effect";
import { dependencyTargetKinds } from "../resources/kinds.ts";
import { NextCommandsSchema } from "../hints/next-commands.ts";
import {
  RegisteredProviderSchema as RegisteredProvider,
  TransportSchema as Transport,
} from "./providers/provider-schema.ts";

const Count = Schema.Number.check(Schema.isInt()).check(Schema.isGreaterThanOrEqualTo(0));

/** Why a candidate cannot be imported: the catalog's own reason, or an import rule. */
const CandidateVerdictSchema = Schema.Union([
  Schema.Struct({ importable: Schema.Literal(true) }),
  Schema.Struct({
    importable: Schema.Literal(false),
    code: Schema.String,
    message: Schema.String,
  }),
]);

/** The activation an upstream `metadata.tack` block asks for; the copy follows it unchanged. */
const UpstreamTackSchema = Schema.Struct({
  activation: Schema.Literals(["default", "opt-in"]),
  userActivation: Schema.Literals(["default", "opt-in"]),
  projects: Schema.Array(Schema.String),
  dependencies: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(dependencyTargetKinds),
      name: Schema.String,
      source: Schema.optionalKey(Schema.String),
      optional: Schema.optionalKey(Schema.Literal(true)),
    }),
  ),
});

/** One skill folder found in a location, with its verdict and the facts an operator decides on. */
const ImportCandidateSchema = Schema.Struct({
  /** The skill name from its frontmatter; the folder name when the frontmatter has none. */
  name: Schema.String,
  /** The folder in the repository, empty for a skill at the repository root. */
  folder: Schema.String,
  /** The documented place it was found in. */
  place: Schema.String,
  description: Schema.optionalKey(Schema.String),
  /** An importable skill marked `metadata.internal`, listed only when it is named. */
  hidden: Schema.Boolean,
  verdict: CandidateVerdictSchema,
  files: Count,
  bytes: Count,
  executables: Count,
  nonText: Count,
  symlinks: Count,
  submodules: Count,
  /** Folders of nested `SKILL.md` files, relative to the skill: content under the leaf rule. */
  nestedSkills: Schema.Array(Schema.String),
  /** Present when the upstream `SKILL.md` carries Tack metadata. */
  upstreamTack: Schema.optionalKey(UpstreamTackSchema),
});

export type ImportCandidate = typeof ImportCandidateSchema.Type;

/** How a ref request was understood. A default or branch request is tracking. */
const ImportRefSchema = Schema.Struct({
  kind: Schema.Literals(["default", "branch", "tag", "commit"]),
  request: Schema.optionalKey(Schema.String),
  tracking: Schema.Boolean,
});

/** A registered source and the skills folders an import could use in it. */
const DestinationChoiceSchema = Schema.Struct({
  name: Schema.String,
  registrationId: Schema.String,
  folders: Schema.Array(Schema.String),
});

/** The destination an import writes into. */
const ImportDestinationSchema = Schema.Struct({
  source: Schema.String,
  registrationId: Schema.String,
  root: Schema.String,
  /** Where skills are written, relative to the source root. */
  folder: Schema.String,
  /** The declared skills folder that covers it. */
  declaredFolder: Schema.String,
  /** Group folders import creates, outermost first. */
  newFolders: Schema.Array(Schema.String),
});

/** What one selected skill writes. */
const ImportWriteSchema = Schema.Struct({
  name: Schema.String,
  /** The skill folder relative to the source root. */
  path: Schema.String,
  upstreamPath: Schema.String,
  files: Count,
  bytes: Count,
});

const ReachProjectSchema = Schema.Struct({
  project: Schema.String,
  receives: Schema.Boolean,
  reason: Schema.optionalKey(Schema.String),
});

const ReachClashSchema = Schema.Struct({
  namespace: Schema.String,
  /** The address of the other skill with the same name. */
  with: Schema.String,
});

/**
 * A project whose fixed profile holds its selection: sync delivers only the profile's retained
 * inventory there, so the imported skill does not reach it at the next sync.
 */
const ReachFixedProjectSchema = Schema.Struct({
  project: Schema.String,
  /** The applied profile, as `SOURCE:PROFILE`. */
  profile: Schema.String,
  /** The `tack` argv that re-applies the profile to every root, once its members name the skill. */
  deliver: Schema.Array(Schema.String),
});

/** Where one imported skill will be delivered at the next `sync`; information, never a verdict. */
const ImportReachSchema = Schema.Struct({
  name: Schema.String,
  /** The registered projects that follow daily selection, or whose fixed profile retains the skill. */
  projects: Schema.Array(ReachProjectSchema),
  /** The registered projects a fixed profile holds without the skill. */
  fixedProfileProjects: Schema.Array(ReachFixedProjectSchema),
  user: Schema.Struct({ receives: Schema.Boolean, reason: Schema.String }),
  collisions: Schema.Array(ReachClashSchema),
  /** Dependencies on other sources that the destination does not declare in `depends-on`. */
  undeclaredDependencies: Schema.Array(Schema.String),
});

export type ImportReach = typeof ImportReachSchema.Type;

/** What `import add` would do, and what the location offers. Nothing here is stored. */
export const ImportPlanSchema = Schema.Struct({
  kind: Schema.Literal("import-plan"),
  /** The canonical location text, including a typed ref. */
  location: Schema.String,
  /** A provider this release registers. */
  provider: RegisteredProvider,
  /** How the location was reached; its values belong to the provider. */
  transport: Transport,
  /** Present when the operator typed a URL instead of the shorthand, and which form. */
  urlForm: Schema.optionalKey(Schema.Literals(["https", "ssh"])),
  ref: ImportRefSchema,
  /** For a tree or blob URL, where the remote split the ref from the folder. */
  split: Schema.optionalKey(
    Schema.Struct({
      ref: Schema.String,
      scope: Schema.optionalKey(Schema.String),
      /** The same location in the explicit `<provider>:<text>#ref` form. */
      explicit: Schema.String,
    }),
  ),
  /** The commit the ref request resolved to. */
  revision: Schema.String,
  candidates: Schema.Array(ImportCandidateSchema),
  /** How many importable internal skills are not listed. */
  hiddenInternal: Count,
  /** The skills an apply would import now, by name. */
  selected: Schema.Array(Schema.String),
  /** Present with `--into`, and the destination resolved. */
  destination: Schema.optionalKey(ImportDestinationSchema),
  /** Without `--into`: the registered sources that can receive imports. */
  destinations: Schema.optionalKey(Schema.Array(DestinationChoiceSchema)),
  /** With `--into` that cannot be used: why, and the fix. */
  refusal: Schema.optionalKey(Schema.Struct({ code: Schema.String, message: Schema.String })),
  writes: Schema.Array(ImportWriteSchema),
  reach: Schema.Array(ImportReachSchema),
  outcome: Schema.Literals([
    "needs-selection",
    "needs-destination",
    "refused",
    "ready",
    "nothing-importable",
  ]),
});

export type ImportPlan = typeof ImportPlanSchema.Type;

/** What `import add --apply` did. Nothing is delivered. */
export const ImportApplicationSchema = Schema.Struct({
  kind: Schema.Literal("import-application"),
  location: Schema.String,
  ref: ImportRefSchema,
  revision: Schema.String,
  destination: ImportDestinationSchema,
  imported: Schema.Array(ImportWriteSchema),
  /** Candidates that were skipped, each with the reason it cannot be imported. */
  rejected: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      folder: Schema.String,
      code: Schema.String,
      message: Schema.String,
    }),
  ),
  /** Paths written, relative to the source root. */
  written: Schema.Array(Schema.String),
  /** An interrupted earlier write that this command finished or rolled back first. */
  recovered: Schema.Array(Schema.String),
});

export type ImportApplication = typeof ImportApplicationSchema.Type;

/** The files that differ from a record: by path, by bytes, or by executable bit only. */
const FileChangesFields = {
  added: Schema.Array(Schema.String),
  removed: Schema.Array(Schema.String),
  changed: Schema.Array(Schema.String),
  executable: Schema.Array(Schema.String),
};

/** How an imported skill folder compares with its record. */
const ImportStateSchema = Schema.Struct({
  state: Schema.Literals(["unchanged", "changed", "missing"]),
  ...FileChangesFields,
  special: Schema.Array(Schema.String),
});

export type ImportState = typeof ImportStateSchema.Type;

/** A condition found offline about an imported skill, each with its next command. */
const ImportConditionSchema = Schema.Struct({
  code: Schema.Literals([
    "import-folder-missing",
    "import-folder-not-cataloged",
    "import-locally-changed",
  ]),
  message: Schema.String,
});

/** One imported skill as `import`, `source` and `catalog` show it. */
const ImportSummarySchema = Schema.Struct({
  /** `source:name`, the reference `import remove` accepts. */
  reference: Schema.String,
  name: Schema.String,
  source: Schema.String,
  registrationId: Schema.String,
  path: Schema.String,
  location: Schema.String,
  transport: Transport,
  ref: ImportRefSchema,
  revision: Schema.String,
  upstreamPath: Schema.String,
  importedAt: Schema.String,
  local: ImportStateSchema,
  conditions: Schema.Array(ImportConditionSchema),
});

export type ImportSummary = typeof ImportSummarySchema.Type;

/** A source whose imports cannot be read, or whose staging folder holds an interrupted write. */
const ImportProblemSchema = Schema.Struct({
  source: Schema.String,
  registrationId: Schema.String,
  code: Schema.Literals(["imports-invalid", "staging-left-over"]),
  message: Schema.String,
});

export type ImportProblem = typeof ImportProblemSchema.Type;

/** The `import` result: every imported skill in every registered source, and the offline facts. */
export const ImportListSchema = Schema.Struct({
  kind: Schema.Literal("import-list"),
  imports: Schema.Array(ImportSummarySchema),
  problems: Schema.Array(ImportProblemSchema),
});

export type ImportList = typeof ImportListSchema.Type;

/** One upstream file's change as unified diff lines, or a note that it is not text. */
const UpstreamFileDiffSchema = Schema.Struct({
  path: Schema.String,
  /** `@@` headers, then lines led by a space, `-` or `+`; empty for a file that is not text. */
  lines: Schema.Array(Schema.String),
  text: Schema.Boolean,
});

/**
 * How an imported skill's upstream folder, at the revision its ref names now, compares with the
 * files its import record lists. A tag or commit ref is pinned, so only a moved tag changes.
 */
const UpstreamChangeSchema = Schema.Union([
  Schema.Struct({ state: Schema.Literal("unchanged"), revision: Schema.String }),
  Schema.Struct({
    state: Schema.Literal("changed"),
    revision: Schema.String,
    /** Empty when a refusal stopped the files from being read. */
    ...FileChangesFields,
    /**
     * Why Tack prints no command to take the new version: `import add` would refuse it, or the
     * printed commands could not reach it as it was imported.
     */
    refusal: Schema.optionalKey(Schema.Struct({ code: Schema.String, message: Schema.String })),
    /** Present with `--diff` when the recorded revision can still be fetched. */
    diff: Schema.optionalKey(Schema.Array(UpstreamFileDiffSchema)),
  }),
  Schema.Struct({ state: Schema.Literal("folder-gone"), revision: Schema.String }),
  /** The upstream was not compared: offline, no access, the ref is gone, or a fetch limit. */
  Schema.Struct({
    state: Schema.Literal("not-checked"),
    code: Schema.String,
    message: Schema.String,
  }),
]);

export type UpstreamChange = typeof UpstreamChangeSchema.Type;

/** One imported skill, as `import` shows it, with its upstream change. */
const ImportCheckEntrySchema = Schema.Struct({
  ...ImportSummarySchema.fields,
  upstream: UpstreamChangeSchema,
  /** The commands that take the new version, in order; empty when there is nothing to take. */
  next: NextCommandsSchema,
});

export type ImportCheckEntry = typeof ImportCheckEntrySchema.Type;

/** The `import check` result: each imported skill against its upstream, read-only. */
export const ImportCheckSchema = Schema.Struct({
  kind: Schema.Literal("import-check"),
  imports: Schema.Array(ImportCheckEntrySchema),
  problems: Schema.Array(ImportProblemSchema),
});

export type ImportCheck = typeof ImportCheckSchema.Type;

const PickSchema = Schema.Struct({ namespace: Schema.String, address: Schema.String });

/** What `import remove` would delete, or deleted. */
export const ImportRemovalPlanSchema = Schema.Struct({
  kind: Schema.Literal("import-removal-plan"),
  reference: Schema.String,
  source: Schema.String,
  registrationId: Schema.String,
  name: Schema.String,
  path: Schema.String,
  location: Schema.String,
  revision: Schema.String,
  /** Whether the folder exists; without it only the record goes. */
  folderPresent: Schema.Boolean,
  files: Count,
  local: ImportStateSchema,
  /** Namespaces where the skill is delivered now, from link records. */
  delivered: Schema.Array(Schema.String),
  /** Picks that name the skill; they stay as unresolved picks until `pick remove`. */
  picks: Schema.Array(PickSchema),
  /** Whether `--force` was given, which overrides every local change. */
  force: Schema.Boolean,
});

export type ImportRemovalPlan = typeof ImportRemovalPlanSchema.Type;

export const ImportRemovalApplicationSchema = Schema.Struct({
  kind: Schema.Literal("import-removal-application"),
  reference: Schema.String,
  /** Paths removed, relative to the source root. */
  removed: Schema.Array(Schema.String),
  recovered: Schema.Array(Schema.String),
});

export type ImportRemovalApplication = typeof ImportRemovalApplicationSchema.Type;
