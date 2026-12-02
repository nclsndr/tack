import type { AgentAdapterId } from "../../domain/agents/agent-adapter-schema.ts";
import { mutateState, type StateOptions } from "../../services/state-store.ts";
import { enableAdaptersIn } from "./agent.ts";

/** Records `adapters` as enabled, as the setting part of `adapter enable --apply` does, and links nothing. */
export const enableAdapters = (options: StateOptions, adapters: ReadonlyArray<AgentAdapterId>) =>
  mutateState(options, (state) => enableAdaptersIn(state, adapters));
