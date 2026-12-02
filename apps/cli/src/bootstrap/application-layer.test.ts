import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { TerminalContext } from "../cli/human/terminal-context.ts";
import { Source } from "../features/sources/source.ts";
import { Destination } from "../services/destination.ts";
import { ExecutionWorker, RunHistory } from "@tackup/extension-scripts/services/execution-platform";
import { Git } from "../services/git.ts";
import { ImportRemote } from "../services/import-remote.ts";
import { Reader } from "@tackup/extension-docs/services/reader";
import { ReaderCorpus } from "@tackup/extension-docs/services/reader-corpus";
import { StateStore } from "../services/state-store.ts";
import { ApplicationLive } from "./application-layer.ts";
import { stateOptionsAt } from "#test/support/state-fixture.ts";

it.effect("builds every capability the CLI resolves from the one production graph", () =>
  Effect.gen(function* () {
    const state = yield* StateStore;
    const terminal = yield* TerminalContext;
    const services = [
      yield* Destination,
      yield* Git,
      yield* ImportRemote,
      yield* Source,
      yield* Reader,
      yield* ReaderCorpus,
      yield* ExecutionWorker,
      yield* RunHistory,
    ];

    expect(
      yield* state.resolveDirectory(
        stateOptionsAt("/tack-application-layer-state", "/unused-home"),
      ),
    ).toBe("/tack-application-layer-state");
    expect(terminal.columns).toBeGreaterThan(0);
    expect(services.every((service) => typeof service === "object")).toBe(true);
  }).pipe(Effect.provide(ApplicationLive)),
);
