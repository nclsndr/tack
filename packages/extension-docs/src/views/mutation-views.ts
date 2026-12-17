import {
  type DocsResourceReferenceSchema,
  type DocsSettingsPayloadSchema,
  type ViewKit,
  type ViewStyle,
} from "@tackup/definitions";

/** The `docs attach`, `docs detach` and `docs configure` views, over the core's view kit. */
export const docsMutationViews = (kit: ViewKit) => {
  const { commandLine, mutationView, plural } = kit;
  const resourceText = (resource: typeof DocsResourceReferenceSchema.Type, style: ViewStyle) =>
    style.reference({ ...resource, kind: "docs" });
  const docsFacts = (
    settings: typeof DocsSettingsPayloadSchema.Type,
    style: ViewStyle,
  ): ReadonlyArray<readonly [label: string, values: ReadonlyArray<string>]> => [
    [
      "attached",
      settings.attachments.length === 0
        ? ["none"]
        : settings.attachments.map((resource) => resourceText(resource, style)),
    ],
    ["destination", settings.destination === undefined ? [] : [settings.destination]],
    [
      "default",
      settings.defaultWritingResource === undefined
        ? []
        : [resourceText(settings.defaultWritingResource, style)],
    ],
  ];

  // A full project sync: an attached or detached folder can also change which guidance skill the
  // project links, which a docs-only sync leaves as it is.
  const docsReconcileHint = (projectName: string) => commandLine("sync", "--project", projectName);

  // The envelope returns the project's docs settings, not which resource the call named or whether
  // the settings changed, so these confirmations state only what is certain after the call.
  const docsAttachView = mutationView<typeof DocsSettingsPayloadSchema.Type>((settings, style) => ({
    scope: settings.projectName,
    confirmation: `Docs attach saved for project ${settings.projectName}; it has ${plural(settings.attachments.length, "attached resource")}.`,
    facts: docsFacts(settings, style),
    hints: [docsReconcileHint(settings.projectName)],
  }));

  const docsDetachView = mutationView<typeof DocsSettingsPayloadSchema.Type>((settings, style) => ({
    scope: settings.projectName,
    confirmation: `Docs detach saved for project ${settings.projectName}; ${
      settings.attachments.length === 0
        ? "the project itself attaches no resources"
        : `${plural(settings.attachments.length, "attached resource")} remain${settings.attachments.length === 1 ? "s" : ""}`
    }.`,
    facts: docsFacts(settings, style),
    hints: [docsReconcileHint(settings.projectName)],
  }));

  const docsConfigureView = mutationView<typeof DocsSettingsPayloadSchema.Type>(
    (settings, style) => ({
      scope: settings.projectName,
      confirmation: `Docs settings saved for project ${settings.projectName}.`,
      facts: docsFacts(settings, style),
    }),
  );
  return { docsAttachView, docsDetachView, docsConfigureView };
};
