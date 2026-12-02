import { Effect } from "effect";
import { readExtensionNeeds } from "../../features/extensions/extensions.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import { statusFromSnapshot } from "../../features/status/status.ts";
import { observeCheckout } from "../../features/projects/checkout.ts";
import {
  statusOutcome,
  withExtensionNeeds,
  withOutsidePendingDiagnostic,
  withUnregisteredWorktree,
} from "../envelope/outcomes.ts";
import { status } from "../commands/status.ts";
import { renderStatus } from "../human/status.ts";
import { cwdOrCurrent, implement, onlyUserOrAllSelector } from "./route.ts";

/** `tack status`: read-only status of the links, sources and pending removals of a scope. */
export const statusCommand = implement(status, {
  needsHome: onlyUserOrAllSelector,
  view: renderStatus,
  run: (invocation, { stateOptions }) =>
    Effect.gen(function* () {
      const cwd = yield* cwdOrCurrent(invocation.cwd);
      const snapshot = yield* readInvocationSnapshot(stateOptions);
      const report = yield* statusFromSnapshot(snapshot, stateOptions, {
        cwd,
        includeOptional: invocation.includeOptional,
        selector: invocation.selector,
        ...(stateOptions.homeDirectory === undefined
          ? {}
          : { userTarget: stateOptions.homeDirectory }),
      });
      // A registered root needs no Git question, and the user scope holds no worktree.
      const checkout =
        report.scope._tag === "user"
          ? ({ _tag: "outside-repository" } as const)
          : yield* observeCheckout(snapshot.state, cwd);
      return withExtensionNeeds(
        withOutsidePendingDiagnostic(
          withUnregisteredWorktree(statusOutcome(report), checkout, report.scope),
          snapshot.state,
          report.selection,
        ),
        yield* readExtensionNeeds(stateOptions),
      );
    }),
});
