import { Effect, FileSystem, Path } from "effect";
import type { HandMadeEntry } from "../../domain/adapters/hand-made-entry.ts";
import { adapterIds } from "../../domain/adapters/adapter.ts";
import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import type { HarnessDetection } from "../../domain/setup/machine-init-schema.ts";
import { homeUnavailableMessage } from "../../domain/setup/operator-home.ts";
import {
  initializeState,
  resolveStateDirectory,
  StateConfigurationError,
  type StateOptions,
} from "../../services/state-store.ts";
import { observeHandMadeEntries } from "../hand-made/hand-made-entries.ts";
import { enableAdaptersIn } from "../reconciliation/adapter.ts";
import {
  applySyncPlan,
  planSync,
  type SyncApplication,
  type SyncPlan,
} from "../reconciliation/sync-command.ts";
import { makeCommandSnapshot, type CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { withCommandWriter } from "../writer/recovered-writer.ts";

/**
 * The folders in the operator home that show a harness is used there, the first one the folder its
 * detection names when none exists. They are the folders Tack links into, whatever
 * `CLAUDE_CONFIG_DIR`, `CLINE_DIR`, `CODEX_HOME`, `COPILOT_HOME`, `GEMINI_CLI_HOME`,
 * `XDG_CONFIG_HOME` or `PI_CODING_AGENT_DIR` say, so detection reads the same ones. The Cline
 * extension keeps its workflows and rules under `Documents/Cline` and may never create `.cline`.
 */
export const harnessHomes = {
  claude: [".claude"],
  cline: [".cline", "Documents/Cline"],
  codex: [".codex", ".agents"],
  copilot: [".copilot"],
  cursor: [".cursor"],
  gemini: [".gemini"],
  opencode: [".config/opencode"],
  pi: [".pi"],
} as const satisfies Record<AdapterId, readonly [string, ...Array<string>]>;

/** Reports, for every adapter, whether its harness's home folder exists in `home`. */
const detectHarnesses = Effect.fnUntraced(function* (home: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.forEach(adapterIds, (adapter) =>
    Effect.gen(function* () {
      const candidates = harnessHomes[adapter].map((folder) => path.join(home, folder));
      const found = yield* Effect.forEach(candidates, (candidate) =>
        fileSystem.exists(candidate).pipe(Effect.catch(() => Effect.succeed(false))),
      );
      const index = found.indexOf(true);
      return {
        adapter,
        home: candidates[Math.max(index, 0)] ?? path.join(home, harnessHomes[adapter][0]),
        found: index !== -1,
      } satisfies HarnessDetection;
    }),
  );
});

/** The adapters a detection found, in canonical order. */
const foundAdapters = (detection: ReadonlyArray<HarnessDetection>) =>
  detection.flatMap(({ adapter, found }) => (found === true ? [adapter] : []));

/**
 * The adapters whose harness folder exists in `home`, as `tack init` finds them; the state that a
 * first mutation initializes enables them.
 */
export const harnessesFoundIn = (home: string) =>
  detectHarnesses(home).pipe(Effect.map(foundAdapters));

/** What one `tack init` asks for. */
export type MachineInitRequest = {
  /**
   * The adapters `--adapter` named: init enables them and runs no detection. Absent, init looks
   * for harnesses in the home, and enables the ones it finds only on a first setup.
   */
  readonly adapters?: ReadonlyArray<AdapterId>;
  readonly cwd: string;
};

/** What setting up this machine would write; see `InitPlanSchema` for its public form. */
export type MachineInitPlan = {
  /** The operator home the harnesses were looked for in. */
  readonly home: string;
  readonly stateDirectory: string;
  readonly state: "create" | "exists";
  readonly adapters: {
    readonly enabled: ReadonlyArray<AdapterId>;
    readonly toEnable: ReadonlyArray<AdapterId>;
    /** The adapters of the harnesses found in the home that stay off, because the machine is already set up. */
    readonly notEnabled: ReadonlyArray<AdapterId>;
    /** Empty when `--adapter` named the adapters: then nothing is looked for. */
    readonly detection: ReadonlyArray<HarnessDetection>;
    readonly source: "detected" | "requested";
  };
  /** The user sync of the state once the adapters are enabled. */
  readonly sync: SyncPlan;
  readonly handMade: ReadonlyArray<HandMadeEntry>;
};

/** What a run of {@link MachineInitPlan} wrote. */
type MachineInitApplication = {
  readonly state: "created" | "existed";
  readonly adaptersEnabled: ReadonlyArray<AdapterId>;
  readonly sync: SyncApplication;
};

/** What one `tack init` planned, and what it then wrote. */
export type MachineInitExecution = {
  readonly plan: MachineInitPlan;
  readonly applied: MachineInitApplication;
};

/**
 * Plans the setup from `snapshot`: the adapters to enable, the user sync of the state once they are
 * enabled, and the hand-made entries in their user folders. It writes nothing.
 *
 * The adapters to enable are the ones `--adapter` names, with no detection. Without it, a first
 * setup, one whose state has no adapter enabled yet, enables the harnesses found in the home. On a
 * set-up machine the harnesses found are only reported: enabling one there links it into every
 * registered project too, which `tack adapter enable` previews first. So a rerun never undoes an
 * `adapter disable`. A state that a first mutation creates is a first setup as well, and enables the
 * harnesses found when it is created (see `harnessesFoundIn`).
 */
const planMachineInit = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  request: MachineInitRequest,
  snapshot: CommandSnapshot,
  state: MachineInitPlan["state"],
) {
  const path = yield* Path.Path;
  const home = stateOptions.homeDirectory;
  // Coverage skip: the host supplies a home to every route that needs one; this narrows it.
  /* v8 ignore next -- @preserve */
  if (home === undefined)
    return yield* new StateConfigurationError({
      message: homeUnavailableMessage,
    });
  const user = { _tag: "user", canonicalPath: path.resolve(home) } as const;
  const enabled = snapshot.state.data.enabledAdapters;
  const detection =
    request.adapters === undefined ? yield* detectHarnesses(user.canonicalPath) : [];
  const found = foundAdapters(detection);
  const firstSetup = enabled.length === 0;
  const wanted = request.adapters ?? (firstSetup === true ? found : []);
  const enabling = yield* enableAdaptersIn(snapshot.state, wanted);
  const adapters = enabling.state.data.enabledAdapters;
  const sync = yield* planSync(
    stateOptions,
    {
      apply: true,
      cwd: request.cwd,
      selector: { _tag: "user" },
    },
    yield* makeCommandSnapshot(enabling.state, snapshot),
  );
  return {
    home: user.canonicalPath,
    stateDirectory: yield* resolveStateDirectory(stateOptions),
    state,
    adapters: {
      enabled,
      toEnable: adapters.filter((adapter) => enabled.includes(adapter) === false),
      notEnabled: found.filter((adapter) => adapters.includes(adapter) === false),
      detection,
      source: request.adapters === undefined ? "detected" : "requested",
    },
    sync,
    handMade: yield* observeHandMadeEntries(snapshot.state.data.links, user, adapters),
  } satisfies MachineInitPlan;
});

/**
 * Sets up this machine: the state, the adapters requested, or on a first setup those of the harnesses found in the
 * operator home, and their user links, which on a new machine are the built-in skills. It creates the state when
 * absent, then, under one writer session, plans from what it finds, enables the adapters and applies
 * the user sync. A rerun on a set-up machine writes nothing. Sources, projects and picks are never
 * touched, and hand-made entries are only reported.
 */
export const runMachineInit = Effect.fn("setup.runMachineInit")(function* (
  stateOptions: StateOptions,
  request: MachineInitRequest,
) {
  const initialization = yield* initializeState(stateOptions);
  return yield* withCommandWriter(stateOptions, (writer, snapshot) =>
    Effect.gen(function* () {
      const plan = yield* planMachineInit(
        stateOptions,
        request,
        snapshot,
        initialization.alreadyInitialized === true ? "exists" : "create",
      );
      if (plan.adapters.toEnable.length > 0)
        yield* writer.checkpoint((state) => enableAdaptersIn(state, plan.adapters.toEnable));
      const execution: MachineInitExecution = {
        plan,
        applied: {
          state: initialization.alreadyInitialized === true ? "existed" : "created",
          adaptersEnabled: plan.adapters.toEnable,
          sync: yield* applySyncPlan(writer, plan.sync),
        },
      };
      return execution;
    }),
  );
});
