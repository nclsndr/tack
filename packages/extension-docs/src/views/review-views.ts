import { Option } from "effect";
import type {
  docsReviewWait,
  ExtensionView,
  ReviewBatch,
  ViewKit,
  ViewStyle,
} from "@tackup/definitions";

type Comment = ReviewBatch["comments"][number];
type Question = ReviewBatch["questions"][number];

/** The `docs review wait` view, over the core's view kit. */
export const reviewViews = (kit: ViewKit) => {
  const { cell, commandLine, factRows, frameView, oneLine, paragraph, withoutPayload } = kit;

  /** What the person wrote, marked as theirs, each of their lines on its own. */
  const words = (text: string, indent: number, style: ViewStyle) =>
    text
      .split("\n")
      .flatMap((line) =>
        line.trim() === "" ? [] : paragraph(`> ${line}`, { width: style.width, indent }),
      );

  /** Where a comment is: its lines as they are now, or that its place is gone. */
  const placeOf = ({ anchor }: Comment, style: ViewStyle) => {
    const { source } = anchor;
    if (source === undefined) return "place not found, the page changed";
    const lines =
      source.startLine === source.endLine
        ? `${source.startLine}`
        : `${source.startLine}-${source.endLine}`;
    return `${style.path(source.path)}:${lines}${anchor.status === "current" ? "" : ` (${anchor.status})`}`;
  };

  /** What a comment on a figure adds: which figure, how it was left, and its source. */
  const figureLines = (figure: Comment["figure"], style: ViewStyle) =>
    figure === undefined
      ? []
      : [
          ...paragraph(
            oneLine(
              ["figure", figure.id, figure.title === undefined ? undefined : `"${figure.title}"`]
                .filter((part) => part !== undefined)
                .join(" "),
            ),
            { width: style.width, indent: 5 },
          ),
          ...(Object.keys(figure.state).length === 0
            ? []
            : paragraph(`state ${JSON.stringify(figure.state)}`, {
                width: style.width,
                indent: 5,
              })),
          ...(figure.source ?? "")
            .split("\n")
            .flatMap((line) =>
              line.trim() === ""
                ? []
                : paragraph(line, { width: style.width, indent: 7, paint: style.dim }),
            ),
        ];

  const commentLines = (comment: Comment, index: number, style: ViewStyle) => [
    ...paragraph(`${index + 1}. ${comment.target} at ${placeOf(comment, style)}`, {
      width: style.width,
      indent: 2,
    }),
    ...(comment.anchor.quote === undefined
      ? []
      : paragraph(`on "${oneLine(comment.anchor.quote.exact)}"`, {
          width: style.width,
          indent: 5,
        })),
    ...figureLines(comment.figure, style),
    ...words(comment.body, 5, style),
  ];

  /** A question as the page asks it: its number and title, every option, and the person's words. */
  const questionLines = (question: Question, style: ViewStyle) => [
    ...paragraph(
      `#${question.number} ${oneLine(question.title)}${question.answered === true ? "" : " (not answered)"}`,
      { width: style.width, indent: 2 },
    ),
    ...question.options.flatMap((option) =>
      paragraph(
        `[${option.selected === true ? "x" : " "}] ${option.letter}. ${oneLine(option.label)}${option.recommended === true ? " (recommended)" : ""}`,
        { width: style.width, indent: 5 },
      ),
    ),
    ...words(question.comment, 5, style),
  ];

  /** The review: comments by file and lines, then every question with its options, and the note. */
  const docsReviewWaitView: ExtensionView<typeof docsReviewWait> = (
    envelope,
    { applied },
    style,
  ) => {
    if (envelope.applied === null) return withoutPayload(envelope, style);
    if (Option.isNone(applied) === true) return undefined;
    const delivery = applied.value;
    const { batch } = delivery;
    if (batch === undefined)
      return frameView(envelope, style, {
        scope: delivery.project,
        body: [
          paragraph(
            "No review arrived before the deadline. Wait again: a review sent meanwhile is kept.",
            { width: style.width },
          ),
        ],
        hints: [
          commandLine(
            "docs-review-wait",
            "--project",
            delivery.project,
            ...(delivery.page === undefined ? [] : ["--page", delivery.page]),
          ),
        ],
      });
    const answered = batch.questions.filter((question) => question.answered === true);
    return frameView(envelope, style, {
      scope: delivery.project,
      body: [
        factRows(
          [
            ["Review", [cell(batch.id)]],
            ["Page", [cell(style.path(batch.page.path))]],
          ],
          style,
        ),
        batch.comments.length === 0
          ? undefined
          : [
              style.bold(`Comments (${batch.comments.length})`),
              ...batch.comments.flatMap((comment, index) => commentLines(comment, index, style)),
            ],
        batch.questions.length === 0
          ? undefined
          : [
              style.bold(`Questions (${answered.length} of ${batch.questions.length} answered)`),
              ...batch.questions.flatMap((question) => questionLines(question, style)),
            ],
        batch.note === undefined ? undefined : [style.bold("Note"), ...words(batch.note, 2, style)],
      ],
    });
  };
  return { docsReviewWaitView };
};
