import { defineCommand, defineGroup, type HelpRow } from "@tackup/definitions";
import { Effect } from "effect";
import { Argument, Flag } from "effect/cli";
import { selectableKinds } from "../../domain/resources/kinds.ts";
import {
  ChoiceChangePayloadSchema,
  ChoiceListPayloadSchema,
  ChoiceRemovalPayloadSchema,
} from "../../features/choices/choice.ts";
import { optionalFlag } from "./flag-utils.ts";
import { inspectListRow } from "./help-rows.ts";
import { namespaceFrom, projectFlag, userFlag } from "./target-selector.ts";

/** The `pick` group: its parent owns the namespace selector its commands share. */
const pickGroup = defineGroup({
  name: "pick",
  owner: "core",
  shared: { projectName: projectFlag, user: userFlag },
});

/** One or more resource references, and a kind, for all of them, only when kinds share a name. */
const resourceAddresses = {
  references: Argument.String("reference").pipe(
    Argument.withDescription("Resource name or source:name; repeatable"),
    Argument.atLeast(1),
  ),
  kind: optionalFlag(
    Flag.Literals("kind", selectableKinds),
    "Narrow a name shared by kinds, for every reference",
  ),
};

/** The row `pick include`, `pick exclude` and `pick remove` share. */
const changeRow: HelpRow = {
  group: "select-and-deliver",
  usage: "pick include|exclude|remove <reference>...",
  summary: "choose resources for one target; built-in skills are locked",
};

/** The request of a command that changes choices in exactly one namespace. */
const choiceRequest = ({
  references,
  kind,
  projectName,
  user,
}: {
  readonly references: ReadonlyArray<string>;
  readonly kind: (typeof selectableKinds)[number] | undefined;
  readonly projectName: string | undefined;
  readonly user: boolean;
}) =>
  namespaceFrom({ projectName, user }, true).pipe(
    Effect.map((namespace) => ({
      references,
      ...(kind === undefined ? {} : { kind }),
      namespace,
    })),
  );

/** What a change of several references does when one of them fails. */
const allOrNothing =
  "every reference resolves first, and when one fails nothing is written and each failure is named";

const setDescription = `Persist an include or exclude choice for each reference in exactly one namespace: --project or --user; ${allOrNothing}; built-in skills are locked`;

/** `tack pick`: persisted choices in every namespace, or only in `--project` or `--user`. */
export const pickList = defineCommand({
  tag: "pick-list",
  owner: "core",
  group: pickGroup,
  grammar: {},
  decode: ({ projectName, user }) =>
    namespaceFrom({ projectName, user }, false).pipe(
      Effect.map((namespace) => (namespace === undefined ? {} : { namespace })),
    ),
  writes: "nothing",
  payloads: { result: ChoiceListPayloadSchema },
  help: {
    row: inspectListRow,
    description:
      "List persisted choices in every namespace, or only in --project or --user; include, exclude and remove change them",
    examples: [{ command: "tack pick" }, { command: "tack pick --project demo" }],
  },
});

/** `tack pick include`: choose resources for one namespace. */
export const pickInclude = defineCommand({
  tag: "pick-include",
  owner: "core",
  group: pickGroup,
  grammar: resourceAddresses,
  decode: choiceRequest,
  operands: { reference: "selectable" },
  writes: "intent",
  payloads: { applied: ChoiceChangePayloadSchema },
  help: {
    row: changeRow,
    description: setDescription,
    examples: [
      { command: "tack pick include review --project demo" },
      { command: "tack pick include review tools:lint --project demo" },
    ],
  },
});

/** `tack pick exclude`: keep resources out of one namespace. */
export const pickExclude = defineCommand({
  tag: "pick-exclude",
  owner: "core",
  group: pickGroup,
  grammar: resourceAddresses,
  decode: choiceRequest,
  operands: { reference: "selectable" },
  writes: "intent",
  payloads: { applied: ChoiceChangePayloadSchema },
  help: {
    row: changeRow,
    description: setDescription,
    examples: [{ command: "tack pick exclude review --project demo" }],
  },
});

/** `tack pick remove`: forget persisted choices. */
export const pickRemove = defineCommand({
  tag: "pick-remove",
  owner: "core",
  group: pickGroup,
  grammar: resourceAddresses,
  decode: choiceRequest,
  operands: { reference: "selectable" },
  writes: "intent",
  payloads: { applied: ChoiceRemovalPayloadSchema },
  help: {
    row: changeRow,
    description: `Remove the persisted choice of each reference from exactly one namespace: --project or --user; ${allOrNothing}; built-in skills are locked`,
    examples: [
      { command: "tack pick remove review --user" },
      { command: "tack pick remove review lint --user" },
    ],
  },
});
