import { choiceNamespaceIdentity, type Choice } from "../../domain/choices/choice-schema.ts";
import { AgentAdapterIdSchema } from "../../domain/agents/agent-adapter-schema.ts";
import { cell, paragraph, table } from "./text.ts";
import { addressText, factRows, headingLines, namespaceText, plural } from "./view.ts";
import { entryLines, indented, resultView } from "./inspection-support.ts";
import { commandLine } from "../envelope/command-line.ts";
import type { HumanViewRegistry } from "./human-view.ts";

const namespaceTitle = (namespace: Choice["namespace"]) =>
  namespace._tag === "project" ? `Project ${namespace.projectName}` : "User";

/** Choices grouped by namespace, in the order the list already has. */
const groupByNamespace = (choices: ReadonlyArray<Choice>) => {
  const groups = new Map<string, { namespace: Choice["namespace"]; choices: Choice[] }>();
  for (const choice of choices) {
    const key = choiceNamespaceIdentity(choice.namespace);
    const group = groups.get(key) ?? { namespace: choice.namespace, choices: [] };
    group.choices.push(choice);
    groups.set(key, group);
  }
  return [...groups.values()];
};

/** `tack pick`: the persisted choices, grouped by namespace. */
export const choiceListView = resultView<"pick-list">(({ choices }, _envelope, style) => {
  const groups = groupByNamespace(choices);
  const [first] = groups;
  return {
    scope: plural(choices.length, "choice"),
    body:
      groups.length === 0
        ? [paragraph("No choices are stored.", { width: style.width })]
        : groups.map(({ namespace, choices: members }) => [
            ...headingLines(namespaceTitle(namespace), plural(members.length, "choice"), style),
            ...table(
              members.map((choice) => [
                cell(choice.decision === "include" ? "+ include" : "− exclude"),
                cell(addressText(choice.address, style)),
              ]),
              { width: style.width },
            ),
          ]),
    hints:
      first === undefined
        ? [commandLine("catalog")]
        : [
            first.namespace._tag === "project"
              ? commandLine("sync", "--project", first.namespace.projectName)
              : commandLine("sync", "--user"),
          ],
  };
});

/** Shows `tack adapter`: the enabled adapters and the ones not enabled. */
export const adapterListView = resultView<"adapter-list">(
  ({ enabledAdapters: enabled }, _envelope, style) => {
    const known = AgentAdapterIdSchema.literals;
    const disabled = known.filter((adapter) => !enabled.includes(adapter));
    return {
      scope: `${enabled.length} of ${known.length} enabled`,
      body: [
        enabled.length === 0
          ? paragraph("No adapters are enabled, so no skills are delivered.", {
              width: style.width,
            })
          : undefined,
        factRows(
          [
            ...(enabled.length === 0 ? [] : [["Enabled", [cell(enabled.join(", "))]] as const]),
            ...(disabled.length === 0
              ? []
              : [["Not enabled", [cell(disabled.join(", "))]] as const]),
          ],
          style,
        ),
      ],
      hints: [
        enabled.length === 0 && disabled[0] !== undefined
          ? commandLine("adapter-enable", disabled[0])
          : commandLine("status"),
      ],
    };
  },
);

const profileListView = resultView<"profile-list">(({ profiles }, _envelope, style) => {
  const [first] = profiles;
  return {
    scope: plural(profiles.length, "profile"),
    body: [
      profiles.length === 0
        ? paragraph("No registered source declares a profile.", { width: style.width })
        : [
            ...headingLines("Profiles", `${profiles.length} declared`, style),
            ...entryLines(
              profiles.map((profile) => ({
                head: [
                  cell(profile.reference ?? profile.name),
                  cell(profile.path, style.dim),
                  cell(
                    profile.appliedTo.length === 0
                      ? ""
                      : `applied to ${profile.appliedTo.map((namespace) => namespaceText(namespace, "label").replace(/^project /, "")).join(", ")}`,
                  ),
                ],
                details:
                  profile.reference === undefined
                    ? indented(
                        `${style.path(profile.source.path)} has no unique source name; give clashing sources distinct names to apply it.`,
                        2,
                        style,
                      )
                    : [],
              })),
              style,
            ),
          ],
    ],
    hints:
      first === undefined
        ? [commandLine("catalog")]
        : [commandLine("check", `${first.source.path}/${first.path}`)],
  };
});

/** The profile list view. */
export const listViews = {
  "profile-list": profileListView,
} satisfies HumanViewRegistry;
