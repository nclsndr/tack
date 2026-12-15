import { filledSlots } from "../slots/extension-slots.ts";
import { extensionsCheck } from "../extensions/extensions.ts";
import { profileDefinitionsCheck } from "./profile-definitions.ts";
import { skipNote } from "../../domain/profiles/profile-delivery.ts";
import { Effect, Path } from "effect";
import { runStatus } from "../status/status.ts";
import { currentVersionReport } from "../../version.ts";
import { stateFormat } from "../../domain/state/state-format.ts";
import { ImportRemote } from "../../services/import-remote.ts";
import { resolveStateDirectory, type StateOptions } from "../../services/state-store.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { observeImportsDisplay } from "../imports/import-display.ts";
import { observeCheckout } from "../projects/checkout.ts";
import {
  adaptersCheck,
  identityChecks,
  importsCheck,
  type GitProbe,
  linksCheck,
  nameClashWarnings,
  projectHooksCheck,
  projectsCheck,
  settingsEntriesCheck,
  setupChecks,
  sourcesCheck,
} from "./doctor-observations.ts";
import { statusWarnings } from "../status/status-warnings.ts";
import { setupWarningCodes } from "../../domain/hints/setup-warnings.ts";
import { rootSourceWarnings } from "../projects/root-source.ts";
import { projectLifecycle } from "../../domain/projects/project-schema.ts";
import type { DoctorCheck, DoctorReport } from "../../domain/doctor/doctor-schema.ts";
import { skippedCheck } from "@tackup/definitions";

/** Carries `--state-dir` into a suggested command when the operator chose the state directory. */
const withStateDirectory = (stateOptions: StateOptions, argv: ReadonlyArray<string>) => {
  const explicit = stateOptions.stateDirectory;
  return explicit === undefined ? argv : [...argv, "--state-dir", explicit];
};

/** The running version. Tack never upgrades itself, so there is no update state to report. */
const releaseCheck = (): DoctorCheck => ({
  id: "release",
  outcome: "ok",
  message: `Tack ${currentVersionReport().stamp} is running; tack upgrade names the command that upgrades it.`,
});

/** The imports check: the imports of every source, offline, and whether `git` can fetch. */
const importsObservation = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  next: (argv: ReadonlyArray<string>) => ReadonlyArray<string>,
) {
  const snapshot = yield* readInvocationSnapshot(stateOptions);
  const display = yield* observeImportsDisplay(
    yield* snapshot.sourceInspections,
    yield* snapshot.catalog,
  );
  const remote = yield* ImportRemote;
  const git = yield* remote.probe.pipe(
    Effect.map((probed): GitProbe => ({ available: true, version: probed.version })),
    Effect.catch((error) => Effect.succeed<GitProbe>({ available: false, message: error.message })),
  );
  return importsCheck(display, git, next);
});

type StateProbe = {
  readonly stateDirectory: string;
  /** Whether the state can be read, so the checks that depend on it can run. */
  readonly readable: boolean;
  readonly check: DoctorCheck;
};

const probe = (stateDirectory: string, readable: boolean, check: DoctorCheck): StateProbe => ({
  stateDirectory,
  readable,
  check,
});

/**
 * The state check, and whether the state is readable so dependent checks can run. It reads the
 * state the way every command does: a missing state and one a newer Tack wrote are checks, and a
 * corrupt or unreadable document fails the run, since the report could not be trusted.
 */
const stateCheck = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  const stateDirectory = yield* resolveStateDirectory(stateOptions);
  return yield* readInvocationSnapshot(stateOptions).pipe(
    Effect.as(
      probe(stateDirectory, true, {
        id: "state",
        outcome: "ok",
        message: `State format ${stateFormat} at ${stateDirectory} is readable.`,
      }),
    ),
    Effect.catchTag("StateNotInitializedError", () =>
      Effect.succeed(
        probe(stateDirectory, false, {
          id: "state",
          outcome: "warning",
          message: `No Tack state exists at ${stateDirectory}. tack init sets up this machine: the state, the adapters and the built-in skills.`,
          next: withStateDirectory(stateOptions, ["tack", "init"]),
        }),
      ),
    ),
    Effect.catchTag("StateFormatUnsupportedError", ({ foundFormat, statePath }) =>
      Effect.succeed(
        probe(stateDirectory, false, {
          id: "state",
          outcome: "failed",
          message: `State format ${foundFormat} at ${statePath} was written by a newer Tack; this release reads format ${stateFormat}.`,
          next: ["tack", "upgrade"],
        }),
      ),
    ),
  );
});

/**
 * Reads the machine's health without changing it: the release, the state, and, when the state is
 * readable, everything the status, source, project and docs observations report. It never
 * initializes state, prompts, fetches or repairs; each problem names the command that addresses it.
 */
export const runDoctor = Effect.fn("doctor.runDoctor")(function* (
  stateOptions: StateOptions,
  home: string,
) {
  const version = currentVersionReport();
  const release = releaseCheck();
  const state = yield* stateCheck(stateOptions);
  const nextWith = (argv: ReadonlyArray<string>) => withStateDirectory(stateOptions, argv);
  const unreadable = `Not observed: ${state.check.id === "state" && state.check.outcome === "failed" ? "this release cannot read the state." : "there is no state to read."}`;
  const rest: ReadonlyArray<DoctorCheck> = state.readable
    ? yield* Effect.gen(function* () {
        const cwd = (yield* Path.Path).resolve(".");
        const status = yield* runStatus(stateOptions, {
          cwd,
          selector: { _tag: "all" },
          userTarget: home,
        });
        const snapshot = yield* readInvocationSnapshot(stateOptions);
        const profiles = status.namespaces.flatMap((entry) => [
          ...(entry.profile === undefined
            ? []
            : [...entry.profile.issues, ...entry.profile.delivery.issues]),
          ...(entry.layers ?? []).flatMap(({ issues, profileName, reference, resolution }) =>
            issues.map(({ message }) =>
              // The issue of a profile that cannot be read names it already.
              resolution === "unavailable"
                ? message
                : `Enabled profile ${reference ?? profileName}: ${message}`,
            ),
          ),
        ]);
        // Each broken layer by the SOURCE:PROFILE that names it, or its source folder without one.
        const brokenLayerSources = [
          ...new Set(
            status.namespaces.flatMap((entry) =>
              (entry.layers ?? []).flatMap(({ issues, reference, sourcePath }) => {
                const target = reference ?? sourcePath;
                return issues.length === 0 || target === undefined ? [] : [target];
              }),
            ),
          ),
        ];
        // A member an enabled adapter cannot take is a note, not a failure.
        const skipped = [
          ...new Set(
            status.namespaces.flatMap((entry) =>
              (entry.profile?.delivery.skipped ?? []).map(skipNote),
            ),
          ),
        ];
        const inspections = yield* snapshot.sourceInspections;
        const builtIns = new Set(
          inspections.flatMap(({ origin, registration }) =>
            origin === "builtin" ? [registration.id] : [],
          ),
        );
        const setup = [
          ...(yield* statusWarnings(snapshot, status)),
          ...nameClashWarnings(yield* snapshot.catalog),
          ...(yield* rootSourceWarnings(
            snapshot.state.data.projects.filter(
              (project) => projectLifecycle(project) === "active",
            ),
            inspections,
          )),
        ];
        return [
          {
            id: "profiles" as const,
            outcome: profiles.length === 0 ? ("ok" as const) : ("failed" as const),
            message:
              profiles.length > 0
                ? profiles.join(" ")
                : skipped.length === 0
                  ? "Enabled profiles and retained profile inventories are resolved."
                  : `Enabled profiles and retained profile inventories are resolved. Skipped where an adapter cannot take them: ${skipped.join("; ")}.`,
            ...(brokenLayerSources.length === 0
              ? {}
              : { next: ["tack", "profile", "check", ...brokenLayerSources] }),
          },
          yield* profileDefinitionsCheck(snapshot),
          adaptersCheck(status, nextWith),
          sourcesCheck(status, builtIns, nextWith),
          yield* importsObservation(stateOptions, nextWith),
          ...identityChecks(status, nextWith),
          projectsCheck(status, yield* observeCheckout(snapshot.state, cwd), nextWith),
          projectHooksCheck(status),
          linksCheck(status, nextWith),
          settingsEntriesCheck(status, nextWith),
          ...setupChecks(setup, nextWith),
          ...(yield* Effect.forEach(
            yield* filledSlots(snapshot.state.data.enabledExtensions, "doctorChecks"),
            ({ fill }) => fill(stateOptions, status, nextWith),
          )).flat(),
          yield* extensionsCheck(stateOptions, nextWith),
        ];
      })
    : [
        skippedCheck("adapters", unreadable),
        skippedCheck("sources", unreadable),
        skippedCheck("imports", unreadable),
        skippedCheck("profiles", unreadable),
        skippedCheck("profile-definitions", unreadable),
        skippedCheck("unregistered-dependency-source", unreadable),
        skippedCheck("projects", unreadable),
        skippedCheck("project-hooks", unreadable),
        skippedCheck("links", unreadable),
        skippedCheck("settings-entries", unreadable),
        ...setupWarningCodes.map((id) => skippedCheck(id, unreadable)),
        skippedCheck("extensions", unreadable),
      ];
  const checks = [release, state.check, ...rest];
  const count = (outcome: DoctorCheck["outcome"]) =>
    checks.filter((check) => check.outcome === outcome).length;
  return {
    kind: "doctor-report",
    release: { stamp: version.stamp, sourceRun: version.sourceRun },
    stateDirectory: state.stateDirectory,
    summary: {
      ok: count("ok"),
      warning: count("warning"),
      failed: count("failed"),
      skipped: count("skipped"),
      total: checks.length,
    },
    checks,
  } satisfies DoctorReport;
});
