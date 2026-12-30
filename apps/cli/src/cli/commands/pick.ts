import { defineCommand, defineGroup, projectNameFlag, type HelpRow } from "@tackup/definitions";
import { Effect } from "effect";
import { Argument } from "effect/cli";
import {
  ChoiceChangePayloadSchema,
  ChoiceListPayloadSchema,
  ChoiceRemovalPayloadSchema,
} from "../../features/choices/choice.ts";
import { selectableKindChoice } from "../../features/sources/resource-reference.ts";
import { inspectListRow } from "./help-rows.ts";
import { namespaceFrom, userFlag } from "./target-selector.ts";

/**
 * The `pick` group: its parent owns the namespace selector its commands share. None of them takes
 * the project from the current directory, so its `--project` has its own help.
 */
const pickGroup = defineGroup({
  name: "pick",
  owner: "core",
  shared: {
    projectName: projectNameFlag(
      "Select a registered project by name; include, exclude and remove need this or --user",
    ),
    user: userFlag,
  },
});

/** One or more resource references, each naming its source, its kind and its name. */
const resourceAddresses = {
  references: Argument.String("reference").pipe(
    Argument.withDescription(
      `Resource as source:kind:name, where kind is ${selectableKindChoice}; tack catalog prints each reference; repeatable`,
    ),
    Argument.atLeast(1),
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
  projectName,
  user,
}: {
  readonly references: ReadonlyArray<string>;
  readonly projectName: string | undefined;
  readonly user: boolean;
}) =>
  namespaceFrom({ projectName, user }, true).pipe(
    Effect.map((namespace) => ({ references, namespace })),
  );

/**
 * The help of a command that changes the choice of each reference in one namespace, and what it
 * does when one of them fails.
 */
const changeDescription = (change: string) =>
  `${change} exactly one namespace, --project or --user; when one reference fails to resolve, nothing is written. Built-in skills are locked`;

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
      "List saved includes and excludes in every namespace, or only in --project or --user; include, exclude and remove change them",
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
    description: changeDescription("Include each reference in"),
    examples: [{ command: "tack pick include tools:skill:review tools:skill:lint --project demo" }],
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
    description: changeDescription("Exclude each reference from"),
    examples: [{ command: "tack pick exclude tools:skill:review --project demo" }],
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
    description: changeDescription("Forget the include or exclude of each reference in"),
    examples: [{ command: "tack pick remove tools:skill:review tools:skill:lint --user" }],
  },
});
