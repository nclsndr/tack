import {
  type SourceResource as Reference,
  type DocsList,
  DocsListPayloadSchema,
  DocsTargetPayloadSchema,
  type Entry,
  type ViewKit,
  type ViewStyle,
} from "@tackup/definitions";
import { docsAvailability } from "../docs-availability.ts";

/** The `docs` and `docs target` views, over the core's view kit. */
export const docsInspectionViews = (kit: ViewKit) => {
  const {
    cell,
    commandLine,
    entryLines,
    factRows,
    facts,
    flow,
    headingLines,
    indented,
    paragraph,
    plural,
    resultView,
  } = kit;

  const referenceText = (resource: Reference, style: ViewStyle) =>
    style.reference({ ...resource, kind: "docs" });

  const sameResource = (left: Reference, right: Reference | undefined) =>
    right !== undefined &&
    left.sourceRegistrationId === right.sourceRegistrationId &&
    left.name === right.name;

  /**
   * A resource that does not load has no Next: no command repairs a source's files, so the view ends
   * on the edit to make instead. An attachment that no longer resolves, or a missing mount, points at
   * reconciliation. Healthy resources point at the writing target when it resolves (a default, or
   * one attachment), and otherwise at choosing the default.
   */
  const docsListHints = (
    { project, resources, settings, setup, mounts, fromProfiles = [] }: DocsList,
    { resolved, unresolved }: ReturnType<typeof docsAvailability>,
    style: ViewStyle,
  ) => {
    if (resolved.some(({ causes }) => causes.length > 0) === true) return [];
    const [only, ...others] = resources;
    // A writing default needs an attachment of the project itself.
    const own = resources.find(
      (resource) => fromProfiles.some((layered) => sameResource(resource, layered)) === false,
    );
    const unmounted = mounts.some((mount) => mount.state !== "mounted");
    return [
      ...(setup === undefined ? [] : [setup.next]),
      ...(unresolved.length === 0 && unmounted === false
        ? []
        : [commandLine("sync", "--project", project.name)]),
      ...(only === undefined
        ? []
        : settings.defaultWritingResource !== undefined || others.length === 0
          ? [commandLine("docs-target", "--project", project.name)]
          : [
              own === undefined
                ? commandLine("docs-attach", referenceText(only, style), "--project", project.name)
                : commandLine(
                    "docs-configure",
                    "--project",
                    project.name,
                    "--default",
                    referenceText(own, style),
                  ),
            ]),
    ];
  };

  /**
   * The edits that make each resource that does not load load again, then the check to rerun: the
   * invalid settings and their file when the settings themselves are wrong, otherwise the source.
   */
  const fixLines = (
    projectName: string,
    { resolved }: ReturnType<typeof docsAvailability>,
    style: ViewStyle,
  ) => {
    const words = (text: string) => text.split(" ").map((word) => cell(word));
    // The command is one cell, so it moves to the next line whole rather than breaking.
    const again = [
      cell("then"),
      cell("run"),
      cell(commandLine("docs-list", "--project", projectName)),
      cell("again."),
    ];
    return resolved.flatMap(({ resource, causes }) => {
      const settings = causes.flatMap((cause) =>
        cause.invalidSettings === undefined ? [] : [cause.invalidSettings],
      );
      const edits =
        settings.length > 0
          ? settings.map(({ file, keys }) => `Fix ${keys.join(", ")} in ${style.path(file)},`)
          : causes.length > 0
            ? [`Fix the cause above in source ${style.source(resource.sourceRegistrationId)},`]
            : [];
      return edits.flatMap((edit) =>
        flow([...words(edit), ...again], { width: style.width, indent: 0 }),
      );
    });
  };

  /** Shortens every absolute path in an issue's message the way the view prints paths. */
  const messageText = (message: string, style: ViewStyle) =>
    message.replace(/(?<=^|\s)\/[^\s:]+/g, (absolutePath) => style.path(absolutePath));

  /** Why a resource does not load, then its code on a dim line, as the diagnostics end with theirs. */
  const causeLines = (issue: DocsList["issues"][number], style: ViewStyle) => [
    ...indented(`Does not load: ${messageText(issue.message, style)}`, 4, style),
    ...flow([cell(issue.code, style.dim)], { width: style.width, indent: 4 }),
  ];

  /** The head of one resource row: its state, its name, and that it is docs from one source. */
  const resourceHead = (resource: Reference, available: boolean, style: ViewStyle) => [
    available === true ? cell("✓ available", style.green) : cell("! unavailable", style.yellow),
    cell(referenceText(resource, style), style.bold),
    cell(`docs from source ${style.source(resource.sourceRegistrationId)}`, style.dim),
  ];

  const writingMark = (resource: Reference, writing: Reference | undefined, style: ViewStyle) =>
    sameResource(resource, writing) ? [`    ${style.cyan("default writing resource")}`] : [];

  const docsListView = resultView<typeof DocsListPayloadSchema.Type>((docs, _envelope, style) => {
    const { project, resources, issues, settings, fromProfiles = [] } = docs;
    const writing = settings.defaultWritingResource;
    const availability = docsAvailability(docs);
    const { resolved, unresolved, unavailable, attached, documentIssues } = availability;
    // A resource that resolves but does not load is one row: its locations, then why it fails.
    const resourceEntries = resolved.map(({ resource, causes }): Entry => ({
      head: resourceHead(resource, causes.length === 0, style),
      details: [
        ...writingMark(resource, writing, style),
        ...facts(
          [
            ...(fromProfiles.some((layered) => sameResource(resource, layered))
              ? [["attached by", "an enabled profile"] as const]
              : []),
            ["source path", style.path(resource.sourcePath)],
            ["docs", style.path(resource.directoryPath)],
            ...(resource.readerConfig === undefined
              ? []
              : [["reader settings", style.path(resource.readerConfig.path)] as const]),
          ],
          4,
          style,
        ),
        ...causes.flatMap((issue) => causeLines(issue, style)),
      ],
    }));
    // An attachment that no longer resolves has no locations of its own beyond its source.
    const issueEntries = unresolved.map((issue): Entry => ({
      head: resourceHead(issue.resource, false, style),
      details: [
        ...writingMark(issue.resource, writing, style),
        ...facts(
          issue.sourcePath === "" ? [] : [["source path", style.path(issue.sourcePath)]],
          4,
          style,
        ),
        ...causeLines(issue, style),
      ],
    }));
    return {
      scope: `project ${project.name}`,
      body: [
        factRows(
          [
            ["root", [cell(style.path(project.root))]],
            ["destination", [cell(settings.destination ?? "default")]],
            [
              "default writing",
              [cell(writing === undefined ? "none set" : referenceText(writing, style))],
            ],
            ...(writing === undefined
              ? []
              : [["writing source", [cell(style.source(writing.sourceRegistrationId))]] as const]),
          ],
          style,
        ),
        resources.length + issues.length === 0
          ? [
              ...paragraph("No docs resources are attached.", { width: style.width }),
              ...(docs.setup === undefined
                ? []
                : [
                    ...paragraph(docs.setup.message, { width: style.width }),
                    ...paragraph(`Next: ${docs.setup.next}`, { width: style.width }),
                  ]),
            ]
          : [
              ...headingLines(
                "Attached docs",
                [
                  plural(attached, "resource"),
                  ...(unavailable.length === 0 ? [] : [`${unavailable.length} unavailable`]),
                ].join(" · "),
                style,
              ),
              ...entryLines([...resourceEntries, ...issueEntries], style),
            ],
        factRows(
          [
            ["documents", [cell(String(docs.documents))]],
            [
              "coverage",
              [cell(issues.length === 0 && docs.setup === undefined ? "complete" : "incomplete")],
            ],
          ],
          style,
        ),
        documentIssues.length === 0
          ? undefined
          : [
              ...headingLines(
                "Documents that failed to load",
                plural(documentIssues.length, "document"),
                style,
              ),
              ...documentIssues.flatMap((issue) => [
                ...indented(`! ${referenceText(issue.resource, style)}`, 2, style),
                ...indented(messageText(issue.message, style), 4, style),
              ]),
            ],
        docs.mounts.length === 0
          ? undefined
          : [
              ...headingLines("Mounts", "managed writing links", style),
              ...entryLines(
                docs.mounts.map((mount): Entry => ({
                  head: [
                    mount.state === "mounted"
                      ? cell("✓ mounted", style.green)
                      : cell(`! ${mount.state}`, style.yellow),
                    cell(referenceText(mount.resource, style)),
                  ],
                  details: [
                    ...facts([["path", style.path(mount.destinationPath)]], 4, style),
                    ...(mount.message === undefined ? [] : indented(mount.message, 4, style)),
                  ],
                })),
                style,
              ),
            ],
        fixLines(project.name, availability, style),
      ],
      hints: docsListHints(docs, availability, style),
    };
  });

  const docsTargetView = resultView<typeof DocsTargetPayloadSchema.Type>(
    (target, _envelope, style) => ({
      scope: `project ${target.projectName}`,
      body: [
        [
          style.bold("Verified writing target"),
          ...factRows(
            [
              ["mount", [cell(style.path(target.destinationPath))]],
              ["resource", [cell(referenceText(target.resource, style))]],
              ["source", [cell(style.source(target.resource.sourceRegistrationId))]],
              ["docs directory", [cell(style.path(target.sourceDirectoryPath))]],
              ["project root", [cell(style.path(target.root))]],
            ],
            style,
          ),
        ],
      ],
    }),
  );
  return { docsListView, docsTargetView };
};
