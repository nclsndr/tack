import { Effect } from "effect";
import { extensionDisable, extensionEnable, extensionList } from "../commands/extension.ts";
import { enableExtension, listExtensions } from "../../features/extensions/extensions.ts";
import { switchExtensionOff } from "../../features/switches/extension-switch.ts";
import {
  extensionDisableView,
  extensionEnableView,
  extensionListView,
} from "../human/extension-views.ts";
import { cwdOrCurrent, implement } from "./route.ts";

/** `tack extension`: every extension and what registered sources need. */
const listCommand = implement(extensionList, {
  run: (_, { stateOptions, outcome }) =>
    listExtensions(stateOptions).pipe(
      Effect.map(({ extensions }) => outcome.result({ extensions })),
    ),
  view: extensionListView,
});

/** `tack extension enable`: switch an extension on, once what it needs is installed. */
const enableCommand = implement(extensionEnable, {
  run: ({ extension }, { stateOptions, outcome }) =>
    enableExtension(stateOptions, extension).pipe(
      Effect.map(({ kind: _kind, ...change }) => outcome.applied(change)),
    ),
  view: extensionEnableView,
});

/**
 * `tack extension disable`: switch an extension off at once and unlink its built-in skills; its
 * other links and its data stay.
 */
const disableCommand = implement(extensionDisable, {
  // The user sync that unlinks its skills plans the user's agent folders.
  needsHome: () => true,
  run: ({ extension }, { stateOptions, outcome }) =>
    cwdOrCurrent(undefined).pipe(
      Effect.flatMap((cwd) => switchExtensionOff(stateOptions, extension, cwd)),
      Effect.map(({ kind: _kind, ...change }) => outcome.applied(change)),
    ),
  view: extensionDisableView,
});

/** The `extension` group: list, enable and disable the extensions. */
export const extensionCommands = [listCommand, enableCommand, disableCommand] as const;
