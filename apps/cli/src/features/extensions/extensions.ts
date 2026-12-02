import {
  ExtensionIdSchema,
  extensionIds,
  extensionManifests,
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
  code: Schema.Literals([
    "extension-install-unsupported",
    "extension-package-missing",
    "extension-package-version-mismatch",
  ]),
  message: Schema.String,
  extension: ExtensionIdSchema,
  /** The command that installs what the extension needs, as argv; absent when none exists. */
  command: Schema.optionalKey(Schema.Array(Schema.String)),
  next: Schema.optionalKey(NextCommandsSchema),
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

/** The `extension` payload: every extension, whether it is enabled, and the package it needs. */
export const ExtensionListPayloadSchema = Schema.Struct({
  kind: Schema.Literal("extensions"),
  extensions: Schema.Array(
    Schema.Struct({
      id: ExtensionIdSchema,
      title: Schema.String,
      summary: Schema.String,
      enabled: Schema.Boolean,
      payloadPackage: Schema.optionalKey(PayloadStateSchema),
    }),
  ),
});
type ExtensionListPayload = typeof ExtensionListPayloadSchema.Type;

/** The `extension enable` and `extension disable` payload: the switch after the command. */
export const ExtensionChangeSchema = Schema.Struct({
  kind: Schema.Literal("extension-change"),
  extension: ExtensionIdSchema,
  enabled: Schema.Boolean,
  /** Whether the command changed the switch; false when it already was as asked. */
  changed: Schema.Boolean,
  enabledExtensions: Schema.Array(ExtensionIdSchema),
  /** The links of the extension's built-in skills that switching it on made, sorted. */
  linked: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The links of the extension's built-in skills that switching it off removed, sorted. */
  unlinked: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The links it could not make or remove, each with the reason; the same command tries again. */
  failures: Schema.optionalKey(
    Schema.Array(Schema.Struct({ path: Schema.String, message: Schema.String })),
  ),
  /** The mounts an extension that is off keeps, sorted. */
  kept: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The projects a sync has yet to bring in line with the switch, sorted. */
  projects: Schema.optionalKey(Schema.Array(Schema.String)),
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

/** Why this run cannot enable `extension`, or `undefined` when enabling is only the switch. */
const installRefusal = (extension: ExtensionId, retry?: string) =>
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
 * Refuses to start the docs reader when its payload package went missing, or changed version, after
 * docs was turned on: the package manager can change it outside Tack, which observes it here.
 */
export class PayloadUnavailableError extends Schema.TaggedError<PayloadUnavailableError>()(
  "PayloadUnavailableError",
  {
    code: Schema.Literals(["reader-not-installed", "reader-version-mismatch"]),
    message: Schema.String,
    /** The command that installs the payload at Tack's version, as argv; absent when none exists. */
    command: Schema.optionalKey(Schema.Array(Schema.String)),
    next: Schema.optionalKey(NextCommandsSchema),
  },
) {}

/** Fails with `PayloadUnavailableError` unless this run can start the docs reader's payload. */
export const requireReaderPayload = Effect.fn("extensions.requireReaderPayload")(function* () {
  const refusal = yield* installRefusal("docs", "tack docs serve");
  if (refusal !== undefined)
    yield* new PayloadUnavailableError({
      code:
        refusal.code === "extension-package-version-mismatch"
          ? "reader-version-mismatch"
          : "reader-not-installed",
      message: refusal.message,
      ...(refusal.command === undefined
        ? {}
        : { command: refusal.command, next: [refusal.command] }),
    });
});

/** Lists every extension, whether it is enabled, and what this run finds of its payload package. */
export const listExtensions = Effect.fn("extensions.listExtensions")(function* (
  stateOptions: StateOptions,
) {
  const installation = yield* Installation;
  const enabled = enabledExtensionsOf((yield* readInvocationSnapshot(stateOptions)).state);
  const extensions = yield* Effect.forEach(extensionIds, (id) =>
    Effect.gen(function* () {
      const { title, summary } = extensionManifests[id];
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
      };
    }),
  );
  return { kind: "extensions" as const, extensions } satisfies ExtensionListPayload;
});

/** The state with one extension's switch set, keeping the others and every slice, and the change. */
export const switchedState = (state: State, extension: ExtensionId, enabled: boolean) => {
  const before = enabledExtensionsOf(state);
  const after = extensionIds.filter((id) => (id === extension ? enabled : before.includes(id)));
  const { enabledExtensions: _previous, ...data } = state.data;
  return {
    state: { ...state, data: after.length === 0 ? data : { ...data, enabledExtensions: after } },
    value: {
      kind: "extension-change",
      extension,
      enabled,
      changed: before.includes(extension) !== enabled,
      enabledExtensions: after,
    } satisfies ExtensionChange,
  };
};

/**
 * Refuses an extension whose payload package is out of this install's reach, naming the command
 * that installs it. It writes nothing.
 */
export const requireInstallable = Effect.fn("extensions.requireInstallable")(function* (
  extension: ExtensionId,
) {
  const refusal = yield* installRefusal(extension);
  if (refusal !== undefined)
    yield* new ExtensionError({
      ...refusal,
      extension,
      ...(refusal.command === undefined
        ? {}
        : { next: [refusal.command, ["tack", "extension", "enable", extension]] }),
    });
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
    installRefusal(extension).pipe(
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
      ...(first.refusal.command === undefined ? {} : { next: first.refusal.command }),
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
