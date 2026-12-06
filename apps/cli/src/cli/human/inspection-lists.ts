import { choiceNamespaceIdentity, type Choice } from "../../domain/choices/choice-schema.ts";
import { AgentAdapterIdSchema } from "../../domain/agents/agent-adapter-schema.ts";
import { cell, paragraph, table } from "./text.ts";
import { factRows, headingLines, namespaceText, plural, profileText } from "./view.ts";
import { entryLines, indented, resultView } from "./inspection-support.ts";
import { commandLine } from "../envelope/command-line.ts";
import { pickReference } from "../../features/sources/resource-reference.ts";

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

/** `tack pick`: the persisted choices, grouped by namespace, and the enabled profiles. */
export const choiceListView = resultView<"pick-list">((payload, _envelope, style) => {
  const { choices, profileLayers = [] } = payload;
  const groups = groupByNamespace(choices);
  const [first] = groups;
  return {
    scope: plural(choices.length, "choice"),
    body: [
      ...(groups.length === 0
        ? [paragraph("No choices are stored.", { width: style.width })]
        : groups.map(({ namespace, choices: members }) => [
            ...headingLines(namespaceTitle(namespace), plural(members.length, "choice"), style),
            ...table(
              members.map((choice) => [
                cell(choice.decision === "include" ? "+ include" : "− exclude"),
                cell(pickReference(style.source, choice.address)),
              ]),
              { width: style.width },
            ),
          ])),
      profileLayers.length === 0
        ? undefined
        : [
            ...headingLines("Profiles", `${profileLayers.length} enabled`, style),
            ...table(
              profileLayers.map((layer) => [
                cell(profileText(layer, style)),
                cell(namespaceText(layer.namespace, "label"), style.dim),
              ]),
              { width: style.width },
            ),
          ],
    ],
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

/** `enabled for user, app`: the namespaces that use a profile one way, when there are any. */
const usedBy = (how: string, namespaces: ReadonlyArray<Choice["namespace"]>) =>
  namespaces.length === 0
    ? []
    : [
        `${how} ${namespaces.map((namespace) => namespaceText(namespace, "label").replace(/^project /, "")).join(", ")}`,
      ];

/** `tack profile`: the declared profiles, by reference, with their file and where each is enabled or applied. */
export const profileListView = resultView<"profile-list">(({ profiles }, _envelope, style) => {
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
                    [
                      ...usedBy("enabled for", profile.enabledFor),
                      ...usedBy("applied to", profile.appliedTo),
                    ].join(" · "),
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
        : [
            first.reference === undefined
              ? commandLine("profile-check", `${first.source.path}/${first.path}`)
              : commandLine("profile-check", first.reference),
          ],
  };
});
