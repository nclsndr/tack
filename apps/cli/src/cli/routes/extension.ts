import { Effect } from "effect";
import { extensionDisable, extensionEnable, extensionList } from "../commands/extension.ts";
import { listExtensions } from "../../features/extensions/extensions.ts";
import {
  switchExtensionsOff,
  switchExtensionsOn,
} from "../../features/switches/extension-switch.ts";
import {
  extensionDisableView,
  extensionEnableView,
  extensionListView,
} from "../human/extension-views.ts";
import { loadExtension } from "../envelope/loaded-extensions.ts";
import { cwdOrCurrent, implement } from "./route.ts";

/** `tack extension`: every extension, what it brings and which registered sources need it. */
const listCommand = implement(extensionList, {
  run: (_, { stateOptions, outcome }) =>
    listExtensions(stateOptions).pipe(
      Effect.map(({ extensions }) => outcome.result({ extensions })),
    ),
  view: extensionListView,
});

/**
 * `tack extension enable`: switch extensions on, once what they need is installed, and link their
 * built-in skills.
 */
const enableCommand = implement(extensionEnable, {
  // Its skills are linked in the user's agent folders.
  needsHome: () => true,
  run: ({ extensions }, { stateOptions, outcome }) =>
    Effect.gen(function* () {
      const cwd = yield* cwdOrCurrent(undefined);
      const slots = yield* Effect.forEach(extensions, (id) =>
        Effect.map(loadExtension(id), (extension) => extension.slots),
      );
      const { kind: _kind, ...change } = yield* switchExtensionsOn(stateOptions, extensions, {
        cwd,
        slots,
      });
      return outcome.applied(change, {
        warnings: (change.failures ?? []).map(({ path, message }) => ({
          code: "extension-skill-not-linked",
          details: { path },
          message: `A link of its built-in skills is missing: ${message}`,
        })),
      });
    }),
  view: extensionEnableView,
});

/**
 * `tack extension disable`: unlink extensions' built-in skills, then switch them off; their mounts
 * and their data stay.
 */
const disableCommand = implement(extensionDisable, {
  // Its skills are linked in the user's agent folders.
  needsHome: () => true,
  run: ({ extensions }, { stateOptions, outcome }) =>
    Effect.gen(function* () {
      const cwd = yield* cwdOrCurrent(undefined);
      const { kind: _kind, ...change } = yield* switchExtensionsOff(stateOptions, extensions, cwd);
      return outcome.applied(change, {
        warnings: (change.failures ?? []).map(({ path, message }) => ({
          code: "extension-skill-not-unlinked",
          details: { path },
          message: `A link of its built-in skills stays: ${message}`,
        })),
      });
    }),
  view: extensionDisableView,
});

/** The `extension` group: list, enable and disable the extensions. */
export const extensionCommands = [listCommand, enableCommand, disableCommand] as const;
