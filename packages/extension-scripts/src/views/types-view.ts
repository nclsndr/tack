import { Option } from "effect";
import {
  type ExtensionView,
  type scriptTypes,
  TypesPlanSchema,
  type ViewKit,
} from "@tackup/definitions";

/** The `types` view, over the core's view kit. */
export const typesViews = (kit: ViewKit) => {
  const { cell, commandLine, factRows, frameView, table, withoutPayload } = kit;

  type Action = (typeof TypesPlanSchema.Type)["files"][number]["action"];

  const planned: Record<Action, string> = {
    create: "create",
    update: "update",
    unchanged: "unchanged",
    keep: "keep as is",
  };
  const done: Record<Action, string> = {
    create: "created",
    update: "updated",
    unchanged: "unchanged",
    keep: "kept as is",
  };

  /** The editor types `tack script types` would write, or wrote, into one source folder. */
  const typesView: ExtensionView<typeof scriptTypes> = (envelope, payloads, style) => {
    const applied = envelope.applied !== null;
    const plan = Option.getOrUndefined(applied ? payloads.applied : payloads.plan);
    if (plan === undefined) return withoutPayload(envelope, style);
    const writes = plan.files.some(({ action }) => action === "create" || action === "update");
    return frameView(envelope, style, {
      body: [
        factRows([["Source", [cell(style.path(plan.directory))]]], style),
        [
          style.bold(applied ? "Files" : "Plan"),
          ...table(
            plan.files.map(({ path, action }) => [
              cell((applied ? done : planned)[action]),
              cell(style.path(path)),
            ]),
            { width: style.width },
          ),
        ],
      ],
      hints:
        applied || writes === false ? [] : [commandLine("script-types", plan.directory, "--apply")],
    });
  };
  return { typesView };
};
