import { defineCommand, defineGroup, type HelpRow, previewApply } from "@tackup/definitions";
import { Effect, Option } from "effect";
import { Argument, Flag } from "effect/cli";
import { PortableNameSchema } from "../../domain/identity/identity-schema.ts";
import {
  ProfileApplyPlanSchema,
  ProfileDeliveryApplicationSchema,
} from "../../features/profiles/profile-apply.ts";
import { ProfileLayerChangeSchema } from "../../features/profiles/profile-layer.ts";
import { ProfileListPayloadSchema } from "../../features/profiles/profile-list.ts";
import { ProfileSavedSchema, ProfileSavePlanSchema } from "../../features/profiles/profile-copy.ts";
import { booleanFlag, optionalFlag, optionalStringFlag } from "./flag-utils.ts";
import { namespaceFrom, projectFlag, userFlag } from "./target-selector.ts";

/** The `profile` group: turning profiles on and off, authoring, checking and applying them. */
export const profileGroup = defineGroup({ name: "profile", owner: "core", shared: {} });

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
      "Turn declared profiles on and off, and author, check, save and apply them; bare `profile` lists the profiles registered sources declare, with the SOURCE:PROFILE reference that enable, check and apply take, and where each is on. tack bundle exports one to a content bundle",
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
export const explicitTargetFlags = {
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

/** The row `profile save` and `bundle export` share. */
export const copyRow: HelpRow = {
  group: "select-and-deliver",
  usage: "profile save | bundle export",
  summary: "copy daily membership to a profile, or a profile to a bundle; --apply confirms",
};

/** The row `profile apply` and `bundle apply` share. */
export const applyRow: HelpRow = {
  group: "select-and-deliver",
  usage: "profile apply | bundle apply",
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
    source: Argument.String("source").pipe(
      Argument.withDescription(
        "The source that holds the profile: its folder path, registration ID or label",
      ),
    ),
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
  operands: { source: "source-targets", "profile-name": "free" },
  writes: "files",
  payloads: { plan: ProfileSavePlanSchema, applied: ProfileSavedSchema },
  help: {
    row: copyRow,
    description:
      "Copy effective daily membership into a source profile. Defaults to user + one named/containing project; preview file/declaration changes. --apply saves only the profile. Use tack explore to adjust membership before source/name choice.",
    examples: [
      { command: "tack profile save tools ci --project demo" },
      { command: "tack profile save ./agent-setup toolbox --input user --apply" },
    ],
  },
});
