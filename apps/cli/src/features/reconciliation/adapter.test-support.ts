import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import { mutateState, type StateOptions } from "../../services/state-store.ts";
import { enableAdaptersIn } from "./adapter.ts";

/** Records `adapters` as enabled, as the setting part of `adapter enable --apply` does, and links nothing. */
export const enableAdapters = (options: StateOptions, adapters: ReadonlyArray<AdapterId>) =>
  mutateState(options, (state) => enableAdaptersIn(state, adapters));
