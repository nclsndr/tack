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

/** A single resource reference and a kind only when kinds share a name. */
const resourceAddress = {
  reference: Argument.String("reference").pipe(
    Argument.withDescription("Resource name or source:name"),
  ),
  kind: optionalFlag(Flag.Literals("kind", selectableKinds), "Narrow a name shared by kinds"),
};

/** The row `pick include`, `pick exclude` and `pick remove` share. */
const changeRow: HelpRow = {
  group: "select-and-deliver",
  usage: "pick include|exclude|remove <reference>",
  summary: "choose a resource for one target; built-in skills are locked",
};

/** The request of a command that changes one choice in exactly one namespace. */
const choiceRequest = ({
  reference,
  kind,
  projectName,
  user,
}: {
  readonly reference: string;
  readonly kind: (typeof selectableKinds)[number] | undefined;
  readonly projectName: string | undefined;
  readonly user: boolean;
}) =>
  namespaceFrom({ projectName, user }, true).pipe(
    Effect.map((namespace) => ({ reference, ...(kind === undefined ? {} : { kind }), namespace })),
  );

const setDescription =
  "Persist one include or exclude choice in exactly one namespace: --project or --user; built-in skills are locked";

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

/** `tack pick include`: choose a resource for one namespace. */
export const pickInclude = defineCommand({
  tag: "pick-include",
  owner: "core",
  group: pickGroup,
  grammar: resourceAddress,
  decode: choiceRequest,
  operands: { reference: "selectable" },
  writes: "intent",
  payloads: { applied: ChoiceChangePayloadSchema },
  help: {
    row: changeRow,
    description: setDescription,
    examples: [{ command: "tack pick include review --project demo" }],
  },
});

/** `tack pick exclude`: keep a resource out of one namespace. */
export const pickExclude = defineCommand({
  tag: "pick-exclude",
  owner: "core",
  group: pickGroup,
  grammar: resourceAddress,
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

/** `tack pick remove`: forget one persisted choice. */
export const pickRemove = defineCommand({
  tag: "pick-remove",
  owner: "core",
  group: pickGroup,
  grammar: resourceAddress,
  decode: choiceRequest,
  operands: { reference: "selectable" },
  writes: "intent",
  payloads: { applied: ChoiceRemovalPayloadSchema },
  help: {
    row: changeRow,
    description:
      "Remove one persisted choice from exactly one namespace: --project or --user; built-in skills are locked",
    examples: [{ command: "tack pick remove review --user" }],
  },
});
