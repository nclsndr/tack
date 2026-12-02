import { defineCommand, defineGroup, type HelpRow, previewApply } from "@tackup/definitions";
import { Effect, Option } from "effect";
import { Argument, Flag } from "effect/cli";
import { PortableNameSchema } from "../../domain/identity/identity-schema.ts";
import { BundleApplyPlanSchema } from "../../features/profiles/bundle-apply.ts";
import {
  BundleExportedSchema,
  BundleExportPlanSchema,
} from "../../features/profiles/bundle-export.ts";
import { BundleInspectionPayloadSchema } from "../../features/profiles/bundle-read.ts";
import {
  ProfileApplyPlanSchema,
  ProfileDeliveryApplicationSchema,
} from "../../features/profiles/profile-apply.ts";
import { ProfileLayerChangeSchema } from "../../features/profiles/profile-layer.ts";
import { ProfileListPayloadSchema } from "../../features/profiles/profile-list.ts";
import {
  ProfileAdoptedSchema,
  ProfileAdoptPlanSchema,
  ProfileSavedSchema,
  ProfileSavePlanSchema,
} from "../../features/profiles/profile-copy.ts";
import { booleanFlag, optionalFlag, optionalStringFlag } from "./flag-utils.ts";
import { namespaceFrom, projectFlag, userFlag } from "./target-selector.ts";

/** The `profile` group: turning profiles on and off, authoring, copying and applying them. */
const profileGroup = defineGroup({ name: "profile", owner: "core", shared: {} });

/** `tack profile`: the declared profiles, by the SOURCE:PROFILE reference that enable and apply take. */
export const profileList = defineCommand({
  tag: "profile-list",
  owner: "core",
  grammar: {},
  writes: "nothing",
  payloads: { result: ProfileListPayloadSchema },
  help: {
    row: {
      group: "inspect",
      usage: "profile",
      summary: "bare, list the declared profiles by the SOURCE:PROFILE that enable and apply take",
    },
    description:
      "Turn declared profiles on and off, and author, copy, inspect and apply them; bare `profile` lists the profiles registered sources declare, with the SOURCE:PROFILE reference that enable and apply take, and where each is on. Use tack check for validation",
    examples: [{ command: "tack profile" }],
  },
});

/** The grammar of a command that changes one profile layer: a reference in one namespace. */
const layerGrammar = {
  reference: Argument.String("profile").pipe(
    Argument.withDescription("SOURCE:PROFILE, as tack profile lists it"),
  ),
  projectName: projectFlag,
  user: userFlag,
};

const layerRequest = ({
  reference,
  projectName,
  user,
}: {
  readonly reference: string;
  readonly projectName: string | undefined;
  readonly user: boolean;
}) =>
  namespaceFrom({ projectName, user }, true).pipe(
    Effect.map((namespace) => ({ reference, namespace })),
  );

/** The row `profile enable` and `profile disable` share. */
const layerRow: HelpRow = {
  group: "select-and-deliver",
  usage: "profile enable|disable <source:profile>",
  summary: "turn a declared profile on or off for one target; your picks stay as they are",
};

/** `tack profile enable`: turn a declared profile on as a layer of one namespace. */
export const profileEnable = defineCommand({
  tag: "profile-enable",
  owner: "core",
  group: profileGroup,
  grammar: layerGrammar,
  decode: layerRequest,
  operands: { profile: "free" },
  writes: "intent",
  inverse: "profile-disable",
  payloads: { applied: ProfileLayerChangeSchema },
  help: {
    row: layerRow,
    description:
      "Turn a declared SOURCE:PROFILE on for one project or the user: every sync selects its members as the file lists them then. Your excludes and includes win, and no pick changes. Sync previews the links.",
    examples: [
      { command: "tack profile enable tools:ci --project demo" },
      { command: "tack profile enable tools:toolbox --user" },
    ],
  },
});

/** `tack profile disable`: turn a profile layer off, back to the namespace's own selection. */
export const profileDisable = defineCommand({
  tag: "profile-disable",
  owner: "core",
  group: profileGroup,
  grammar: layerGrammar,
  decode: layerRequest,
  operands: { profile: "free" },
  writes: "intent",
  inverse: "profile-enable",
  payloads: { applied: ProfileLayerChangeSchema },
  help: {
    row: layerRow,
    description:
      "Turn an enabled profile off for one project or the user. The next sync returns to your picks, the defaults and the profiles still on. No pick changes.",
    examples: [
      { command: "tack profile disable tools:ci --project demo" },
      { command: "tack profile disable tools:toolbox --user" },
    ],
  },
});

/** The flags of a command that applies a fixed inventory at one complete explicit target. */
const explicitTargetFlags = {
  projectName: projectFlag,
  user: userFlag,
  targetRoots: Flag.String("target-root").pipe(
    Flag.atLeast(0),
    Flag.optional,
    Flag.map((value) => Option.getOrUndefined(value) ?? []),
  ),
  targetHome: optionalStringFlag(
    "target-home",
    "Bind an isolated user HOME and its contained state directory",
  ),
  force: booleanFlag(
    "force",
    "Replace existing target intent; preserve isolation and foreign content",
  ),
  ...previewApply,
};

const profileArgument = Argument.String("profile");

/** The row `profile save`, `profile adopt` and `profile export` share. */
const copyRow: HelpRow = {
  group: "select-and-deliver",
  usage: "profile save|adopt|export",
  summary:
    "copy daily membership to a profile or profile members to ordinary intent; --apply confirms",
};

/** The row `profile apply` and `profile apply-bundle` share. */
const applyRow: HelpRow = {
  group: "select-and-deliver",
  usage: "profile apply|apply-bundle",
  summary: "preview fixed inventory at a complete target; --apply writes, --force replaces intent",
};

/** `tack profile apply`: preview a registered profile's exact inventory at one explicit target. */
export const profileApply = defineCommand({
  tag: "profile-apply",
  owner: "core",
  group: profileGroup,
  grammar: { reference: profileArgument, ...explicitTargetFlags },
  decode: ({ projectName, user, targetHome, ...request }) =>
    namespaceFrom({ projectName, user }, true).pipe(
      Effect.map((namespace) => ({
        ...request,
        ...(targetHome === undefined ? {} : { targetHome }),
        namespace,
      })),
    ),
  operands: { profile: "free" },
  writes: "files",
  userTarget: "selected",
  payloads: { plan: ProfileApplyPlanSchema, applied: ProfileDeliveryApplicationSchema },
  help: {
    row: applyRow,
    description:
      "Preview a registered SOURCE:PROFILE's exact inventory at one complete explicit target. List every project root with --target-root, or bind --user --target-home to an isolated HOME/context. --apply writes; --force replaces existing intent only.",
    examples: [
      { command: "tack profile apply tools:ci --project ci --target-root /work/repo" },
      { command: "tack profile apply tools:ci --user --target-home /isolated/home" },
    ],
  },
});

/** `tack profile save`: preview copying daily membership into a source profile. */
export const profileSave = defineCommand({
  tag: "profile-save",
  owner: "core",
  group: profileGroup,
  grammar: {
    sourcePath: Argument.String("source-path"),
    name: Argument.String("profile-name").pipe(Argument.withSchema(PortableNameSchema)),
    input: optionalFlag(
      Flag.Literals("input", ["user+project", "user", "project"]),
      "Choose user+project (default), user or project; never every project",
    ),
    projectName: projectFlag,
    edit: booleanFlag(
      "edit",
      "Explicitly edit an existing profile after reviewing its membership diff",
    ),
    ...previewApply,
  },
  decode: ({ input, projectName, ...request }) =>
    Effect.succeed({
      ...request,
      input: input ?? "user+project",
      ...(projectName === undefined ? {} : { projectName }),
    }),
  operands: { "source-path": "directories", "profile-name": "free" },
  writes: "files",
  payloads: { plan: ProfileSavePlanSchema, applied: ProfileSavedSchema },
  help: {
    row: copyRow,
    description:
      "Copy effective daily membership into a source profile. Defaults to user + one named/containing project; preview file/declaration changes. --apply saves only the profile. Use tack explore to adjust membership before source/name choice.",
    examples: [
      { command: "tack profile save /path/to/source ci --project demo" },
      { command: "tack profile save /path/to/source toolbox --input user --apply" },
    ],
  },
});

/** `tack profile adopt`: preview copying a profile into ordinary picks and docs attachments. */
export const profileAdopt = defineCommand({
  tag: "profile-adopt",
  owner: "core",
  group: profileGroup,
  grammar: {
    reference: profileArgument,
    projectName: projectFlag,
    user: userFlag,
    ...previewApply,
  },
  decode: ({ projectName, user, ...request }) =>
    namespaceFrom({ projectName, user }, true).pipe(
      Effect.map((namespace) => ({ ...request, namespace })),
    ),
  // It writes only intent, yet keeps its preview: the copy is reviewed before any pick is written.
  operands: { profile: "free" },
  writes: "files",
  userTarget: "selected",
  payloads: { plan: ProfileAdoptPlanSchema, applied: ProfileAdoptedSchema },
  help: {
    row: copyRow,
    description:
      "Copy a registered profile into ordinary positive picks and project attachments. Preview only by default; --apply writes choices without sync. Unrelated picks and organic defaults remain. Fixed contexts refuse.",
    examples: [
      { command: "tack profile adopt tools:ci --project demo" },
      { command: "tack profile adopt tools:toolbox --user --apply" },
    ],
  },
});

/** `tack profile export`: preview a profile's content bundle, and write it with `--apply`. */
export const profileExport = defineCommand({
  tag: "profile-export",
  owner: "core",
  group: profileGroup,
  grammar: { reference: profileArgument, output: Argument.String("output"), ...previewApply },
  operands: { profile: "free", output: "paths" },
  writes: "files",
  payloads: { plan: BundleExportPlanSchema, applied: BundleExportedSchema },
  help: {
    row: copyRow,
    description:
      "Preview exact direct/required content, support, prerequisites and sensitive-path findings. --apply writes a new tar.gz artifact. No code, hook or installer runs.",
    examples: [{ command: "tack profile export tools:ci /artifacts/ci.tar.gz" }],
  },
});

/** `tack profile inspect-bundle`: read a content bundle offline. */
export const profileInspectBundle = defineCommand({
  tag: "profile-inspect-bundle",
  owner: "core",
  group: profileGroup,
  path: ["profile", "inspect-bundle"],
  grammar: { file: Argument.String("file") },
  operands: { file: "paths" },
  writes: "nothing",
  payloads: { result: BundleInspectionPayloadSchema },
  help: {
    row: {
      group: "inspect",
      usage: "profile inspect-bundle <file>",
      summary: "read the content bundle inventory; use tack check to validate",
    },
    description:
      "Read a content bundle's manifest, files, inventory and setup requirements offline. Run tack check FILE for complete validation. No state, original source, fetch or execution.",
    examples: [{ command: "tack profile inspect-bundle /artifacts/ci.tar.gz" }],
  },
});

/** `tack profile apply-bundle`: preview a verified bundle's content at one dedicated target. */
export const profileApplyBundle = defineCommand({
  tag: "profile-apply-bundle",
  owner: "core",
  group: profileGroup,
  path: ["profile", "apply-bundle"],
  grammar: { file: Argument.String("file"), ...explicitTargetFlags },
  decode: ({ projectName, user, targetHome, ...request }) =>
    namespaceFrom({ projectName, user }, true).pipe(
      Effect.map((namespace) => ({
        ...request,
        ...(targetHome === undefined ? {} : { targetHome }),
        namespace,
      })),
    ),
  operands: { file: "paths" },
  writes: "files",
  userTarget: "selected",
  payloads: { plan: BundleApplyPlanSchema, applied: ProfileDeliveryApplicationSchema },
  help: {
    row: applyRow,
    description:
      "Preview verified content at one complete dedicated target. --apply retains payloads, registers fresh bundle-provided sources and applies fixed inventory; originals remain independent. --force replaces existing intent only.",
    examples: [
      {
        command:
          "tack profile apply-bundle /artifacts/ci.tar.gz --project ci --target-root /work/repo",
      },
    ],
  },
});
