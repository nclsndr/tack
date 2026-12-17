import {
  commandPathOf,
  ExtensionIdSchema,
  extensionIds,
  extensionManifests,
  extensionSpecs,
  type ExtensionId,
  type NextCommand,
} from "@tackup/definitions";
import { Effect, Schema } from "effect";
import type { DoctorCheck } from "../../domain/doctor/doctor-schema.ts";
import { extensionInstallRefusal } from "../../domain/extensions/extension-install.ts";
import {
  type DeclaredKind,
  extensionNeedText,
  extensionNeeds,
} from "../../domain/extensions/extension-need.ts";
import { NextCommandsSchema } from "../../domain/hints/next-commands.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { Installation } from "../../services/installation.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { currentVersionReport } from "../../version.ts";
import { readInvocationSnapshot, resolveInvocationCatalog } from "../snapshot/command-snapshot.ts";

/** Why an extension could not be enabled, with the command that fixes it when there is one. */
export class ExtensionError extends Schema.TaggedError<ExtensionError>()("ExtensionError", {
  code: Schema.Literals(["extension-package-missing", "extension-package-version-mismatch"]),
  message: Schema.String,
  extension: ExtensionIdSchema,
  /** The command that installs what the extension needs, as argv. */
  command: Schema.Array(Schema.String),
  /** The package manager that cannot hold the package, when Tack was installed with one. */
  installer: Schema.optionalKey(Schema.Literals(["pnpm", "volta"])),
  next: NextCommandsSchema,
}) {}

/**
 * What this run finds of one extension's payload package: part of a checkout or a release,
 * installed beside Tack at a version, or missing.
 */
const PayloadStateSchema = Schema.Union([
  Schema.Struct({ name: Schema.String, state: Schema.Literals(["included", "missing"]) }),
  Schema.Struct({
    name: Schema.String,
    state: Schema.Literal("installed"),
    version: Schema.String,
  }),
]);

/**
 * The `extension` payload: every extension, whether it is enabled, the package it needs, the sources
 * that need it, and what it brings.
 */
export const ExtensionListPayloadSchema = Schema.Struct({
  kind: Schema.Literal("extensions"),
  extensions: Schema.Array(
    Schema.Struct({
      id: ExtensionIdSchema,
      title: Schema.String,
      summary: Schema.String,
      enabled: Schema.Boolean,
      payloadPackage: Schema.optionalKey(PayloadStateSchema),
      /** The registered sources that declare what it handles, by label, sorted. */
      sources: Schema.Array(Schema.String),
      /** Its commands, as the words after `tack`. */
      commands: Schema.Array(Schema.String),
      /** Its built-in skills, linked for the user while it is on. */
      skills: Schema.Array(Schema.String),
    }),
  ),
});
type ExtensionListPayload = typeof ExtensionListPayloadSchema.Type;

/** The links one project keeps of the guidance skills a switch left it, until its next sync. */
const GuidanceLinksLeftSchema = Schema.Struct({
  project: Schema.String,
  /** The guidance skills, by name, sorted. */
  skills: Schema.Array(Schema.String),
  /** How many links of them the project holds, one per adapter folder and root. */
  links: Schema.Number,
});
export type GuidanceLinksLeft = typeof GuidanceLinksLeftSchema.Type;

/** The `extension enable` and `extension disable` payload: the switches after the command. */
export const ExtensionChangeSchema = Schema.Struct({
  kind: Schema.Literal("extension-change"),
  /** The extensions the command named, in Tack's order. */
  extensions: Schema.Array(ExtensionIdSchema),
  /** Those whose switch it changed; the others already were as asked, or stay after a failure. */
  changed: Schema.Array(ExtensionIdSchema),
  enabledExtensions: Schema.Array(ExtensionIdSchema),
  /** The links of the extensions' built-in skills that switching them on made, sorted. */
  linked: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The links of the extensions' built-in skills that switching them off removed, sorted. */
  unlinked: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The links it could not make or remove, each with the reason; the same command tries again. */
  failures: Schema.optionalKey(
    Schema.Array(Schema.Struct({ path: Schema.String, message: Schema.String })),
  ),
  /** The mounts the extensions keep while they are off, sorted. */
  kept: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The projects a sync has yet to bring in line with the switches, sorted. */
  projects: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * The guidance skills a project no longer needs once the extensions are off, such as that of a
   * source it reached only through a docs mount, whose links stay until that project's sync, by
   * project, sorted.
   */
  guidanceLeft: Schema.optionalKey(Schema.Array(GuidanceLinksLeftSchema)),
});
export type ExtensionChange = typeof ExtensionChangeSchema.Type;

/** The extensions a state enables, in the extensions' order. */
export const enabledExtensionsOf = (state: State): ReadonlyArray<ExtensionId> =>
  state.data.enabledExtensions ?? [];

/** The payload package an extension needs, or `undefined` when it needs none. */
const payloadPackageOf = (extension: ExtensionId): string | undefined => {
  const manifest = extensionManifests[extension];
  return "payloadPackage" in manifest ? manifest.payloadPackage : undefined;
};

/**
 * Why this run cannot reach the payload package of `extension`, with the command to run again once
 * it is installed; `undefined` when it can, or needs none.
 */
export const payloadRefusal = (extension: ExtensionId, retry?: string) =>
  Effect.gen(function* () {
    const installation = yield* Installation;
    const packageName = payloadPackageOf(extension);
    return extensionInstallRefusal(
      extensionManifests[extension],
      {
        install: installation.kind,
        unsupportedManager: installation.unsupportedManager,
        payload:
          packageName === undefined ? undefined : yield* installation.payloadPackage(packageName),
        version: currentVersionReport().version,
      },
      retry,
    );
  });

/**
 * Lists every extension: whether it is enabled, what this run finds of its payload package, the
 * registered sources that need it, and the commands and skills it brings.
 */
export const listExtensions = Effect.fn("extensions.listExtensions")(function* (
  stateOptions: StateOptions,
) {
  const installation = yield* Installation;
  const enabled = enabledExtensionsOf((yield* readInvocationSnapshot(stateOptions)).state);
  // Every declaration of an extension's kinds is a need, whether the extension is on or off.
  const needs = extensionNeeds(yield* resolveInvocationCatalog(stateOptions), []);
  const extensions = yield* Effect.forEach(extensionIds, (id) =>
    Effect.gen(function* () {
      const { title, summary, skills } = extensionManifests[id];
      const packageName = payloadPackageOf(id);
      const payload =
        packageName === undefined ? undefined : yield* installation.payloadPackage(packageName);
      return {
        id,
        title,
        summary,
        enabled: enabled.includes(id),
        ...(packageName === undefined || payload === undefined
          ? {}
          : {
              payloadPackage:
                payload._tag === "installed"
                  ? { name: packageName, state: payload._tag, version: payload.version }
                  : { name: packageName, state: payload._tag },
            }),
        sources: needs.flatMap((need) => (need.extension === id ? need.sources : [])),
        commands: extensionSpecs[id].map((spec) => commandPathOf(spec.tag).join(" ")),
        skills,
      };
    }),
  );
  return { kind: "extensions" as const, extensions } satisfies ExtensionListPayload;
});

/** The state with some switches set, keeping the others and every slice, and the change. */
export const switchedState = (
  state: State,
  extensions: ReadonlyArray<ExtensionId>,
  enabled: boolean,
) => {
  const before = enabledExtensionsOf(state);
  const after = extensionIds.filter((id) =>
    extensions.includes(id) ? enabled : before.includes(id),
  );
  const { enabledExtensions: _previous, ...data } = state.data;
  return {
    state: { ...state, data: after.length === 0 ? data : { ...data, enabledExtensions: after } },
    value: {
      kind: "extension-change",
      extensions,
      changed: extensions.filter((id) => before.includes(id) !== enabled),
      enabledExtensions: after,
    } satisfies ExtensionChange,
  };
};

/**
 * Refuses the first of some extensions whose payload package is out of this install's reach, naming
 * the command that installs it. It writes nothing.
 */
export const requireInstallable = Effect.fn("extensions.requireInstallable")(function* (
  extensions: ReadonlyArray<ExtensionId>,
) {
  const retry = ["tack", "extension", "enable", ...extensions];
  for (const extension of extensions) {
    const refusal = yield* payloadRefusal(extension, retry.join(" "));
    if (refusal !== undefined)
      yield* new ExtensionError({ ...refusal, extension, next: [refusal.command, retry] });
  }
});

/**
 * The `extensions` doctor check: an enabled extension whose payload package this install cannot
 * reach fails with the install command; otherwise it says which extensions are on.
 */
export const extensionsCheck = Effect.fn("extensions.extensionsCheck")(function* (
  stateOptions: StateOptions,
  next: NextCommand,
) {
  const enabled = enabledExtensionsOf((yield* readInvocationSnapshot(stateOptions)).state);
  const refusals = (yield* Effect.forEach(enabled, (extension) =>
    payloadRefusal(extension).pipe(
      Effect.map((refusal) => (refusal === undefined ? [] : [{ extension, refusal }])),
    ),
  )).flat();
  const [first] = refusals;
  if (first !== undefined)
    return {
      id: "extensions",
      outcome: "failed",
      message: refusals.map(({ refusal }) => refusal.message).join(" "),
      subjects: refusals.map(({ extension }) => extension),
      next: first.refusal.command,
    } satisfies DoctorCheck;
  // Doctor has resolved the catalog for its status already, so this reads it from the snapshot.
  const needs = yield* readExtensionNeeds(stateOptions);
  const [needed] = needs;
  if (needed !== undefined)
    return {
      id: "extensions",
      outcome: "warning",
      message: needs.map(extensionNeedText).join(" "),
      subjects: needs.map(({ extension }) => extension),
      next: next(["tack", "extension", "enable", needed.extension]),
    } satisfies DoctorCheck;
  return {
    id: "extensions",
    outcome: "ok",
    message: enabled.length === 0 ? "No extension is enabled." : `Enabled: ${enabled.join(", ")}.`,
  } satisfies DoctorCheck;
});

/**
 * The inferred need of each off extension, from the invocation's snapshot: the state's switches and
 * the catalog the command resolves anyway, so reading it costs no second resolution. `also` names
 * resources of sources the command would register.
 */
export const readExtensionNeeds = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  also: ReadonlyArray<DeclaredKind> = [],
) {
  const { state } = yield* readInvocationSnapshot(stateOptions);
  return extensionNeeds(
    yield* resolveInvocationCatalog(stateOptions),
    enabledExtensionsOf(state),
    also,
  );
});

/** The extensions the state enables, or none when there is no state yet. */
export const enabledExtensionsOrNone = (stateOptions: StateOptions) =>
  readInvocationSnapshot(stateOptions).pipe(
    Effect.map(({ state }) => enabledExtensionsOf(state)),
    Effect.orElseSucceed((): ReadonlyArray<ExtensionId> => []),
  );
