import { type Effect, Schema } from "effect";
import type { HostError, StateHandle } from "./docs-host.ts";
import type { ExtensionFailure } from "./failure.ts";
import type { ViewEnvelope, ViewStyle } from "./view-kit.ts";

declare const outcomeBrand: unique symbol;

/** What an extension run returns, which only the outcome builders the core hands it make. */
export type ExtensionOutcome = { readonly [outcomeBrand]: "ExtensionOutcome" };

/** Ends a foreground session with the reason, which the core reports on stderr before it exits. */
export class SessionStopped extends Schema.TaggedError<SessionStopped>()("SessionStopped", {
  message: Schema.String,
}) {}

/** A run that stays in the foreground: its outcome, then the session the core waits on. */
export type ExtensionSession = {
  readonly outcome: ExtensionOutcome;
  readonly serve: Effect.Effect<never, SessionStopped>;
};

/**
 * The host an extension implements its commands for: a run reads and writes state through the
 * handle the core gives it, returns an outcome its builders made or a foreground session, fails
 * with its own worded failure or what its host raised, and uses the services `Services` names.
 */
export type ExtensionHost<Services> = {
  readonly stateOptions: StateHandle;
  readonly outcome: ExtensionOutcome | ExtensionSession;
  readonly built: ExtensionOutcome;
  readonly failure: ExtensionFailure | HostError;
  readonly services: Services;
  readonly envelope: ViewEnvelope;
  readonly style: ViewStyle;
};
