import { Option } from "effect";
import {
  type SourceResource as DocsResourceReference,
  type docsSearch,
  type docsServe,
  type ExtensionView,
  type FactRow,
  maximumSearchLimit,
  type ReviewSaved,
  type ViewKit,
  type ViewStyle,
} from "@tackup/definitions";

/** The `docs search` and `docs serve` views, over the core's view kit. */
export const readerViews = (kit: ViewKit) => {
  const {
    cell,
    commandLine,
    factRows,
    flow,
    frameView,
    oneLine,
    paragraph,
    plural,
    truncate,
    withoutPayload,
    wrapText,
  } = kit;

  /** Startup readiness: the URL the reader serves on, written once when it is ready. */
  const readerView: ExtensionView<typeof docsServe> = (envelope, { result }, style) => {
    if (envelope.result === null) return withoutPayload(envelope, style);
    if (Option.isNone(result) === true) return undefined;
    const started = result.value;
    return frameView(envelope, style, {
      scope: started.project.name,
      body: [
        [
          style.bold("Reader ready"),
          ...factRows(
            [
              ["URL", [cell(started.url)]],
              ...(started.page === undefined ? [] : [["Page", [cell(started.page)]] as const]),
              ["Project", [cell(started.project.name)]],
              ["Root", [cell(style.path(started.project.root))]],
            ],
            style,
          ),
        ],
        paragraph("Serving the attached docs in the foreground until interrupted.", {
          width: style.width,
        }),
      ],
    });
  };

  /** The line `tack docs serve` writes on stderr once the reader saved a review. */
  const reviewSavedLine = (saved: ReviewSaved, projectName: string) =>
    `Review ${saved.batch} saved for ${saved.page}: ${plural(saved.comments, "comment")}, ${plural(saved.answers, "answer")}. An agent receives it with: ${commandLine("docs-review-wait", "--project", projectName, "--page", saved.page)}\n`;

  const resourceText = (resource: DocsResourceReference, style: ViewStyle) =>
    style.reference({
      sourceRegistrationId: resource.sourceRegistrationId,
      name: resource.name,
      kind: "docs",
    });

  const referenceText = (
    reference: { readonly path: string; readonly startLine: number; readonly endLine: number },
    style: { readonly path: (path: string) => string },
  ) =>
    `${style.path(reference.path)}:${reference.startLine}${
      reference.endLine === reference.startLine ? "" : `-${reference.endLine}`
    }`;

  /** Search hits with their resource and file location, the total, and the completeness of the search. */
  const readerSearchView: ExtensionView<typeof docsSearch> = (envelope, { result }, style) => {
    if (envelope.result === null) return withoutPayload(envelope, style);
    if (Option.isNone(result) === true) return undefined;
    const search = result.value;

    const { hits } = search;
    const resultsText =
      search.total === 0
        ? "no documents match"
        : search.truncated
          ? `${hits.length} of ${search.total} hits shown, truncated at the limit of ${search.limit}`
          : `${plural(search.total, "hit")}, within the limit of ${search.limit}`;
    const rows: ReadonlyArray<FactRow> = [
      ["Query", [cell(search.query)]],
      ["Project", [cell(`${search.project.name} · ${style.path(search.project.root)}`)]],
      ["Results", [cell(resultsText, search.truncated ? style.yellow : undefined)]],
      [
        "Coverage",
        [
          cell(
            search.complete
              ? "complete"
              : search.setup !== undefined
                ? "incomplete, no docs are attached"
                : `incomplete, ${plural(search.issues.length, "issue")} found; hits come from everything that loaded`,
            search.complete ? undefined : style.yellow,
          ),
        ],
      ],
    ];

    const digits = String(hits.length).length;
    const bullet = " ".repeat(digits + 4);
    const lineRoom = Math.max(10, style.width - bullet.length);
    const hitLines = hits.flatMap((hit, index) => {
      const { document } = hit;
      const metadata = [
        document.metadata.type === undefined ? undefined : `type ${document.metadata.type}`,
        document.metadata.status === undefined ? undefined : `status ${document.metadata.status}`,
        document.metadata.tags.length === 0
          ? undefined
          : `tags ${document.metadata.tags.join(", ")}`,
      ].filter((part): part is string => part !== undefined);
      // A file of the document itself is cited through the mount, which every teammate shares.
      const cited = (reference: {
        readonly path: string;
        readonly startLine: number;
        readonly endLine: number;
      }) =>
        document.mountPath !== undefined && reference.path === document.path
          ? { ...reference, path: document.mountPath }
          : reference;
      return [
        `  ${String(index + 1).padStart(digits)}. ${style.bold(truncate(oneLine(document.title), Math.max(10, style.width - digits - 4)))}`,
        ...wrapText(
          `${document.mountPath ?? document.relativePath}${document.resource === undefined ? "" : ` · ${resourceText(document.resource, style)}`}`,
          lineRoom,
        ).map((line) => `${bullet}${line}`),
        ...(document.mountPath === undefined
          ? []
          : paragraph(`source ${style.path(document.path)}`, {
              width: style.width,
              indent: bullet.length,
              paint: style.dim,
            })),
        ...(metadata.length === 0
          ? []
          : paragraph(metadata.join(" · "), {
              width: style.width,
              indent: bullet.length,
              paint: style.dim,
            })),
        ...(hit.matches.length === 0
          ? [`${bullet}${style.dim(`no matching text; whole file ${style.path(document.path)}`)}`]
          : hit.matches.flatMap((match) => [
              ...paragraph(referenceText(cited(match.source), style), {
                width: style.width,
                indent: bullet.length,
              }),
              `${bullet}  ${truncate(oneLine(match.excerpt), Math.max(10, lineRoom - 2))}`,
              ...match.contributors.flatMap((contributor) =>
                paragraph(
                  `via ${referenceText(contributor, style)}${contributor.kind === undefined ? "" : ` (${contributor.kind})`}`,
                  { width: style.width, indent: bullet.length + 2, paint: style.dim },
                ),
              ),
            ])),
      ];
    });

    const unavailable = [
      ...(search.setup === undefined
        ? []
        : [
            `  ${style.yellow("!")} ${search.setup.code}`,
            ...paragraph(search.setup.message, { width: style.width, indent: 4 }),
          ]),
      ...search.issues.flatMap((issue) => [
        ...flow(
          [
            cell("!", style.yellow),
            cell(resourceText(issue.resource, style)),
            cell("·"),
            cell(issue.code),
          ],
          { width: style.width, indent: 2, hang: 4 },
        ),
        ...paragraph(issue.message, { width: style.width, indent: 4 }),
        // A document issue's message already names its file, so only resource issues add a path.
        ...(issue.path === undefined
          ? paragraph(style.path(issue.sourcePath), {
              width: style.width,
              indent: 4,
              paint: style.dim,
            })
          : []),
      ]),
    ];

    const limitAdvice = !search.truncated
      ? undefined
      : search.limit < maximumSearchLimit
        ? `Raise --limit (up to ${maximumSearchLimit}) or refine the query to see the other ${search.total - hits.length}.`
        : `The limit is at its maximum of ${maximumSearchLimit}; refine the query or add --type, --status or --tag.`;

    return frameView(envelope, style, {
      scope: search.project.name,
      body: [
        factRows(rows, style),
        hitLines.length === 0 ? undefined : [style.bold("Hits"), ...hitLines],
        limitAdvice === undefined ? undefined : paragraph(limitAdvice, { width: style.width }),
        unavailable.length === 0 ? undefined : [style.bold("Coverage issues"), ...unavailable],
      ],
      hints: search.complete
        ? []
        : [search.setup?.next ?? commandLine("docs-list", "--project", search.project.name)],
    });
  };
  return { readerView, readerSearchView, reviewSavedLine };
};
