import { Schema } from "effect";
import { projectHookAdaptersOf, type ProjectHooksIntent } from "../state/state-intent.ts";
import {
  adapterRunsHook,
  hookFolderKeptOut,
  sharedFileKeptOut,
  keepsHookFolderOut,
  selectedHookOf,
} from "../settings-entries/planning.ts";
import { adapterDescriptor } from "../adapters/adapter.ts";
import {
  deliversKindTo,
  deliversKind,
  hookSettingsPath,
  sharedHookSettingsPath,
  targetHookFileIssue,
  managedLinkDestinationPath,
} from "../adapters/adapter-layout.ts";
import { AdapterIdSchema, type AdapterId } from "../adapters/adapter-schema.ts";
import {
  resourceAddressIdentity,
  type HookCatalogEntry,
  type ResourceAddress,
} from "../sources/catalog-schema.ts";
import { kindIsOn } from "../extensions/extension-need.ts";
import { deliveryVerb, isHarnessKind, isLinkableKind, resourceKinds } from "../resources/kinds.ts";
import { type ExtensionId, profileParts } from "@tackup/definitions";
import type { ProfileApplication } from "../state/profile-application-schema.ts";

/**
 * A member one enabled adapter cannot take, such as a command for a harness Tack links no commands
 * for. The member still reaches every adapter that takes it, so a skip is not a failure.
 */
export const ProfileDeliverySkipSchema = Schema.Struct({
  member: Schema.String,
  adapter: AdapterIdSchema,
  reason: Schema.String,
});

export type ProfileDeliverySkip = typeof ProfileDeliverySkipSchema.Type;

/** Capability assessment shared by apply, retry and health consumers. */
export const ProfileDeliverySchema = Schema.Struct({
  notes: Schema.Array(Schema.String),
  issues: Schema.Array(Schema.String),
  skipped: Schema.Array(ProfileDeliverySkipSchema),
  incomplete: Schema.Boolean,
});

/** How a delivery note names its member: `skill <registration id>:review`. */
export const deliveryMemberName = (address: ResourceAddress) =>
  `${address.kind} ${address.sourceRegistrationId}:${address.name}`;

/** The delivery note of a skipped member, as `notes` lists it. */
export const skipNote = (skip: ProfileDeliverySkip) => `${skip.member}: ${skip.reason}`;

type DeliveryResult =
  | { readonly _tag: "note"; readonly text: string }
  | { readonly _tag: "issue"; readonly text: string }
  | { readonly _tag: "skipped"; readonly skip: ProfileDeliverySkip };

const resultText = (result: DeliveryResult) =>
  result._tag === "skipped" ? skipNote(result.skip) : result.text;

/** Each target type, the other one, and how a reason names where the type delivers. */
const targetTypes = {
  user: { other: "project-root", where: "for the user" },
  "project-root": { other: "user", where: "in a project" },
} as const;

/**
 * Explains each kind's real delivery role without executing or importing resource content. A
 * member an enabled adapter cannot take is skipped for that adapter; delivery is incomplete only when a
 * member cannot be delivered as the application asks, such as with no enabled adapter.
 */
export const profileDelivery = (
  application: ProfileApplication,
  {
    enabledAdapters: adapters,
    enabledExtensions,
    projects = [],
    hooks = [],
    home,
  }: {
    readonly enabledAdapters: ReadonlyArray<AdapterId>;
    readonly enabledExtensions?: ReadonlyArray<ExtensionId> | undefined;
    /** The registered projects, whose project hooks settings decide where a project's hooks go. */
    readonly projects?: ReadonlyArray<ProjectHooksIntent>;
    /** The catalog's hooks, so a hook a harness cannot run whole is listed as skipped for it. */
    readonly hooks?: ReadonlyArray<HookCatalogEntry>;
    /** The operator's canonical home folder, whose hook files no project takes. */
    readonly home: string | undefined;
  },
) => {
  const { namespace } = application;
  const projectHookAdapters = projectHookAdaptersOf(
    { projects },
    namespace._tag === "user"
      ? namespace
      : { _tag: "project-root", projectName: namespace.projectName },
  );
  const results = application.inventory.flatMap((address): ReadonlyArray<DeliveryResult> => {
    const name = deliveryMemberName(address);
    const kind = address.kind;
    // Every kind an adapter does not deliver belongs to an extension, whose part says how it arrives.
    if (isHarnessKind(kind) === false) {
      const { owner } = resourceKinds[kind];
      const part = profileParts[owner];
      if (part.projectOnly !== undefined && application.namespace._tag === "user")
        return [{ _tag: "issue", text: `${name}: ${part.projectOnly.delivery}` }];
      if (kindIsOn(kind, enabledExtensions) === false)
        return [
          {
            _tag: "note",
            text: `${name}: kept in the profile, unused while the ${owner} extension is off`,
          },
        ];
      return [{ _tag: "note", text: `${name}: ${part.delivery}` }];
    }
    if (adapters.length === 0) return [{ _tag: "issue", text: `${name}: no enabled adapter` }];
    return adapters.flatMap((adapter) =>
      application.targets.map((canonicalPath): DeliveryResult => {
        const target = {
          _tag:
            application.namespace._tag === "user" ? ("user" as const) : ("project-root" as const),
          canonicalPath,
        };
        const descriptor = adapterDescriptor(adapter);
        if (deliversKindTo(adapter, target, kind, projectHookAdapters) === false) {
          // An adapter that takes the kind for the other target type, as Codex takes hooks for
          // the user only, is skipped only where it misses it.
          const { other, where } = targetTypes[target._tag];
          const only = deliversKind(descriptor, { _tag: other }, kind) ? ` ${where}` : "";
          // The operator can turn this project's hooks on for an adapter with a shared hook file.
          const turnedOff =
            kind === "hook" && sharedHookSettingsPath(adapter, target) !== undefined
              ? " whose project hooks are off"
              : "";
          return {
            _tag: "skipped",
            skip: {
              member: name,
              adapter,
              reason: `Tack does not ${deliveryVerb(kind)} ${kind}s for ${adapter}${only}${turnedOff}`,
            },
          };
        }
        // A hook goes to a harness whole or not at all: one it cannot run is skipped there.
        const [hook] = hooks
          .filter(
            (entry) => resourceAddressIdentity(entry.address) === resourceAddressIdentity(address),
          )
          .map(selectedHookOf);
        if (hook !== undefined && adapterRunsHook(adapter, hook) === false)
          return {
            _tag: "skipped",
            skip: {
              member: name,
              adapter,
              reason: `${adapter} cannot run all of it, so Tack writes none of it`,
            },
          };
        const destination = isLinkableKind(kind)
          ? managedLinkDestinationPath({ adapter, address: { kind, name: address.name }, target })
          : hookSettingsPath(adapter, target, projectHookAdapters);
        const isShared =
          isLinkableKind(kind) === false && destination === sharedHookSettingsPath(adapter, target);
        const issue =
          isShared && destination !== undefined
            ? targetHookFileIssue({ adapter, target, settingsPath: destination }, home)
            : undefined;
        if (issue !== undefined)
          return {
            _tag: "skipped",
            skip: { member: name, adapter, reason: `${adapter} ${sharedFileKeptOut[issue]}` },
          };
        if (
          hook !== undefined &&
          destination !== undefined &&
          keepsHookFolderOut({ settingsPath: destination, adapter, target }, hook)
        )
          return {
            _tag: "skipped",
            skip: { member: name, adapter, reason: `${adapter} ${hookFolderKeptOut}` },
          };
        const shared = isShared ? ", a file your team may commit" : "";
        return { _tag: "note", text: `${name}: ${adapter} → ${destination}${shared}` };
      }),
    );
  });
  const issues = results.flatMap((result) => (result._tag === "issue" ? [result.text] : []));
  // One entry per member and adapter, however many targets the application has.
  const skipped = [
    ...new Map(
      results.flatMap((result) =>
        result._tag === "skipped" ? [[skipNote(result.skip), result.skip] as const] : [],
      ),
    ).values(),
  ];
  return {
    issues,
    notes: [...new Set(results.map(resultText))],
    skipped,
    incomplete: issues.length > 0,
  } satisfies typeof ProfileDeliverySchema.Type;
};
