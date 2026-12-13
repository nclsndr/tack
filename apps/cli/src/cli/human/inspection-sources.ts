import { Schema } from "effect";
import { projectLifecycle } from "../../domain/projects/project-schema.ts";
import type { PublicEnvelope } from "../envelope/public-outcome.ts";
import type { DeclarationFacts } from "../../domain/sources/declaration-facts.ts";
import { sourceTargetOf, usableLabelOf } from "../../domain/sources/source-inspection.ts";
import { resourceKinds } from "../../domain/resources/kinds.ts";
import {
  sourceLoadsNothing,
  type SourceImportFacts,
  type SourceListEntry,
} from "../../features/imports/import-display.ts";
import type { ProjectInspection } from "../../features/projects/project.ts";
import type { Style } from "./style.ts";
import { cell, displayWidth, paragraph, sanitize, tableRows } from "./text.ts";
import { headingLines, issueLines, needAttention, plural, sourceErrorCounts } from "./view.ts";
import { resourceNameTakenCode } from "../../domain/sources/catalog-schema.ts";
import { labelClashCode } from "../../domain/sources/source-schema.ts";
import { type Entry, entryLines, facts, resultView } from "./inspection-support.ts";
import { commandLine } from "../envelope/command-line.ts";

/** `include a, b · exclude c`: the patterns that narrow one declaration. */
const patternText = (declaration: DeclarationFacts) =>
  [
    ...(declaration.include === undefined ? [] : [`include ${declaration.include.join(", ")}`]),
    ...(declaration.exclude === undefined ? [] : [`exclude ${declaration.exclude.join(", ")}`]),
  ].join(" · ");

/** One table row per declaration, in file order within each kind, with its problems under it. */
const declarationLines = (
  declarations: ReadonlyArray<DeclarationFacts>,
  style: Style,
): ReadonlyArray<string> => {
  const rows = tableRows(
    declarations.map((declaration) => [
      cell(resourceKinds[declaration.kind].declarationKey),
      cell(declaration.path ?? "(no path)"),
      cell(plural(declaration.resources, "resource")),
      cell(
        [
          ...(declaration.name === undefined ? [] : [`name ${declaration.name}`]),
          patternText(declaration),
        ]
          .filter((text) => text !== "")
          .join(" · "),
      ),
    ]),
    { width: style.width, indent: 6 },
  );
  return [
    `    ${style.dim("declarations")}`,
    ...declarations.flatMap((declaration, index) => [
      ...(rows[index] ?? []),
      ...declaration.problems.flatMap((problem) => issueLines(problem, 8, style)),
    ]),
  ];
};

/** `3 imported skills · 1 locally changed · 1 folder missing`, or the problems alone. */
const importsText = (imports: SourceImportFacts) =>
  [
    plural(imports.total, "imported skill"),
    ...(imports.locallyChanged === 0 ? [] : [`${imports.locallyChanged} locally changed`]),
    ...(imports.missing === 0 ? [] : [`${imports.missing} folder missing`]),
    ...(imports.uncataloged === 0 ? [] : [`${imports.uncataloged} not cataloged`]),
    ...(imports.invalid ? ["imports section unreadable"] : []),
    ...(imports.stagingLeftOver ? ["interrupted write left over"] : []),
  ].join(" · ");

/** What a `resource-name-taken` error's details say of the resource that takes the name. */
const isTakenDetails = Schema.is(
  Schema.Struct({ subject: Schema.Struct({ sourceRegistrationId: Schema.String }) }),
);

/**
 * What they say of the resource that holds it, when a registered source's resource holds it: one
 * with no `origin`, as a built-in or bundle-provided holder carries its origin.
 */
const isHeldByRegisteredDetails = Schema.is(
  Schema.Struct({
    holder: Schema.Struct({
      resource: Schema.Struct({
        sourceRegistrationId: Schema.String,
        origin: Schema.optionalKey(Schema.Undefined),
      }),
    }),
  }),
);

/**
 * The registration ID of each registered source whose skill or agent shares a name, by the errors
 * the command reports: the source whose resource takes the name and, when a registered source's
 * resource holds it, that one too, as renaming either settles it. A built-in or bundle-provided
 * holder is left out, as it is never the one to rename. None of them is healthy while they share it.
 */
const nameClashSources = (diagnostics: PublicEnvelope["diagnostics"]): ReadonlySet<string> =>
  new Set(
    diagnostics.flatMap(({ code, details }) =>
      code === resourceNameTakenCode && isTakenDetails(details)
        ? [
            details.subject.sourceRegistrationId,
            ...(isHeldByRegisteredDetails(details)
              ? [details.holder.resource.sourceRegistrationId]
              : []),
          ]
        : [],
    ),
  );

/**
 * One source, led by its label and its folder on one line, so a copied or matched row holds both:
 * `✓ tools  /sources/team-tools`. A source without a usable label leads with its folder.
 */
const sourceEntry = (source: SourceListEntry, style: Style, sharesName: boolean): SourceRow => {
  const { registration } = source;
  const issue = source.status === "unhealthy" ? source.issue : undefined;
  // A label clash and a taken name are errors, which the view lists once among the command's
  // problems.
  const status =
    source.status === "unhealthy"
      ? "unhealthy"
      : sourceLoadsNothing(source)
        ? "broken"
        : source.labelOrigin === "clashing"
          ? "label clash"
          : sharesName
            ? "name taken"
            : undefined;
  // A source without a usable label leads with its folder alone; its ID follows below.
  const label = usableLabelOf(source);
  const name = label === undefined ? "" : ` ${label}`;
  return {
    mark:
      status === undefined
        ? { text: sanitize(`✓${name}`), paint: style.green }
        : { text: sanitize(`✗${name}`), paint: style.red },
    folder: style.path(registration.canonicalPath),
    details: [
      ...facts(
        [
          ...(status === undefined ? [] : [["status", status] as const]),
          ["id", registration.id],
          ...(source.label === undefined || source.labelOrigin === "declared"
            ? []
            : [["label", `${source.label} (${source.labelOrigin ?? "none"})`] as const]),
          ...(source.maintainers === undefined || source.maintainers.length === 0
            ? []
            : [["maintainers", source.maintainers.join(", ")] as const]),
          ...(source.imports === undefined
            ? []
            : [["imports", importsText(source.imports)] as const]),
        ],
        4,
        style,
      ),
      ...(source.origin === "builtin" ? [`    ${style.dim("built-in")}`] : []),
      // A label clash is an error, which the view lists among the command's problems.
      ...(source.warnings ?? []).flatMap((warning) => issueLines(warning, 4, style)),
      ...(source.status === "unhealthy" || source.declarations.length === 0
        ? []
        : declarationLines(source.declarations, style)),
      ...(issue === undefined
        ? []
        : [
            ...issueLines(issue, 4, style),
            ...facts(
              [
                ...(issue.operation === undefined ? [] : [["operation", issue.operation] as const]),
                ...(issue.path === undefined ? [] : [["path", style.path(issue.path)] as const]),
                ...(issue.sourcePath === undefined
                  ? []
                  : [["source path", style.path(issue.sourcePath)] as const]),
              ],
              4,
              style,
            ),
          ]),
    ],
  };
};

/** One source as `tack source` shows it: its painted mark and label, its folder, then details. */
type SourceRow = {
  readonly mark: { readonly text: string; readonly paint: (text: string) => string };
  readonly folder: string;
  readonly details: ReadonlyArray<string>;
};

/**
 * Each source's head on one line, then its details. The labels share one column when the widest
 * leaves half the width to the paths; a path follows on the same line however wide, as a path
 * never wraps.
 */
const sourceRows = (rows: ReadonlyArray<SourceRow>, style: Style) => {
  const widest = Math.max(...rows.map(({ mark }) => displayWidth(mark.text)));
  const column = widest + 4 <= style.width / 2 ? widest : 0;
  return rows.flatMap(({ mark, folder, details }) => [
    `  ${mark.paint(mark.text)}${" ".repeat(Math.max(0, column - displayWidth(mark.text)))}  ${folder}`,
    ...details,
  ]);
};

/** `tack source`: every registered source and its health. */
export const sourceInspectView = resultView<"source-list">(({ sources }, envelope, style) => {
  const unhealthy = sources.filter(({ status }) => status === "unhealthy").length;
  const broken = sources.filter(sourceLoadsNothing);
  const clashing = nameClashSources(envelope.diagnostics);
  const healthy = sources.filter(
    (source) =>
      source.status === "healthy" &&
      sourceLoadsNothing(source) === false &&
      source.labelOrigin !== "clashing" &&
      clashing.has(source.registration.id) === false,
  ).length;
  // A label clash and a taken name are errors that health alone hides.
  const errors = sourceErrorCounts(
    envelope.diagnostics.filter(({ code }) => code === labelClashCode).length,
    envelope.diagnostics.filter(({ code }) => code === resourceNameTakenCode).length,
  );
  return {
    scope: plural(sources.length, "source"),
    body: [
      sources.length === 0
        ? paragraph("No sources are registered.", { width: style.width })
        : [
            ...headingLines(
              "Sources",
              healthy === sources.length && errors.length === 0
                ? "all healthy"
                : [
                    `${healthy} healthy`,
                    ...(broken.length === 0 ? [] : [`${broken.length} broken`]),
                    ...(unhealthy === 0 ? [] : [`${unhealthy} unhealthy`]),
                    ...errors,
                  ].join(" · "),
              style,
            ),
            ...sourceRows(
              sources.map((source) =>
                sourceEntry(source, style, clashing.has(source.registration.id)),
              ),
              style,
            ),
          ],
    ],
    hints:
      sources.length === 0
        ? []
        : [
            ...broken.map((source) => commandLine("source-check", sourceTargetOf(source))),
            commandLine("catalog"),
          ],
  };
});

const rootMark = (status: "active" | "stale" | "unhealthy", style: Style) =>
  status === "active"
    ? cell("✓ active", style.green)
    : status === "stale"
      ? cell("! missing", style.yellow)
      : cell("✗ unhealthy", style.red);

/** Whether a project's hooks are on: on is marked, as they go to a file the team may commit. */
const projectHooksMark = (enabled: boolean, style: Style) =>
  enabled ? cell("! on", style.yellow) : cell("off", style.dim);

const needsAttention = ({ anchor, project, roots }: ProjectInspection) =>
  projectLifecycle(project) === "removing" ||
  anchor.status === "unhealthy" ||
  (project.removingRoots ?? []).length > 0 ||
  roots.some(({ status }) => status !== "active");

const projectEntry = (
  { anchor, project, projectHookAdapters = [], roots }: ProjectInspection,
  style: Style,
): Entry => {
  const removing = projectLifecycle(project) === "removing";
  const observations = [
    {
      cells: [
        cell("anchor", style.dim),
        anchor.status === "healthy"
          ? cell("✓ healthy", style.green)
          : cell("✗ unhealthy", style.red),
        cell(style.path(anchor.path)),
      ],
      issue: anchor.issue,
    },
    ...roots.map((root) => ({
      cells: [cell("root", style.dim), rootMark(root.status, style), cell(style.path(root.root))],
      issue: root.issue,
    })),
    ...(project.removingRoots ?? []).map((root) => ({
      cells: [cell("root", style.dim), cell("! removing", style.yellow), cell(style.path(root))],
      issue: undefined,
    })),
    // A shared hook file is one the team may commit, so the list says where Tack writes hooks.
    ...projectHookAdapters.map((adapter) => ({
      cells: [
        cell("hooks", style.dim),
        projectHooksMark(true, style),
        cell(`Tack writes ${adapter} hooks into the file your team may commit`),
      ],
      issue: undefined,
    })),
  ];
  const rows = tableRows(
    observations.map(({ cells }) => cells),
    { width: style.width, indent: 4 },
  );
  return {
    head: [
      cell(project.name, style.bold),
      removing ? cell("! removing", style.yellow) : cell("✓ active", style.green),
      // Every head of the list has three cells; a project without a removal intent leaves it empty.
      project.removalIntent === undefined ? cell("") : cell("removal requested", style.dim),
    ],
    details: observations.flatMap(({ issue }, index) => [
      ...(rows[index] ?? []),
      ...(issue === undefined ? [] : issueLines(issue, 8, style)),
    ]),
  };
};

/** `tack project`: every registered project and its roots. */
export const projectInspectView = resultView<"project-list">(({ projects }, _envelope, style) => {
  const attention = projects.filter(needsAttention);
  const [firstAttention] = attention;
  return {
    scope: plural(projects.length, "project"),
    body: [
      projects.length === 0
        ? paragraph("No projects are registered.", { width: style.width })
        : [
            ...headingLines(
              "Projects",
              attention.length === 0
                ? "all healthy"
                : `${projects.length - attention.length} healthy · ${needAttention(attention.length)}`,
              style,
            ),
            ...entryLines(
              projects.map((project) => projectEntry(project, style)),
              style,
            ),
          ],
    ],
    hints:
      firstAttention === undefined
        ? projects.length === 0
          ? []
          : [commandLine("status")]
        : [commandLine("project-refresh", "--project", firstAttention.project.name)],
  };
});

/**
 * `tack project hooks`: each project, whether its hooks for an adapter go to the shared hook file
 * its team may commit, and that file in each root.
 */
export const projectHooksListView = resultView<"project-hooks-list">(
  ({ settings }, _envelope, style) => {
    const on = settings.filter(({ enabled }) => enabled).length;
    return {
      scope: `${on} of ${settings.length} on`,
      body: [
        settings.length === 0
          ? paragraph("No projects are registered.", { width: style.width })
          : [
              ...headingLines("Project hooks", "in files your team may commit", style),
              ...entryLines(
                settings.map(({ adapter, adapterEnabled, enabled, files, projectName }) => ({
                  head: [
                    cell(projectName, style.bold),
                    cell(adapter),
                    projectHooksMark(enabled, style),
                    cell(adapterEnabled ? "" : `${adapter} is not enabled`, style.dim),
                  ],
                  details: facts(
                    files.map((file) => ["file", style.path(file)] as const),
                    4,
                    style,
                  ),
                })),
                style,
              ),
            ],
      ],
    };
  },
);
