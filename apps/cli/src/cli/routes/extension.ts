import { Effect } from "effect";
import { extensionDisable, extensionEnable, extensionList } from "../commands/extension.ts";
import {
  disableExtension,
  enableExtension,
  listExtensions,
} from "../../features/extensions/extensions.ts";
import {
  extensionDisableView,
  extensionEnableView,
  extensionListView,
} from "../human/extension-views.ts";
import { implement } from "./route.ts";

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

/** `tack extension disable`: switch an extension off at once; its links and data stay. */
const disableCommand = implement(extensionDisable, {
  run: ({ extension }, { stateOptions, outcome }) =>
    disableExtension(stateOptions, extension).pipe(
      Effect.map(({ kind: _kind, ...change }) => outcome.applied(change)),
    ),
  view: extensionDisableView,
});

/** The `extension` group: list, enable and disable the extensions. */
export const extensionCommands = [listCommand, enableCommand, disableCommand] as const;
