import { Schema } from "effect";

/**
 * A text quote, as `ReviewQuoteSchema` of a batch describes it. It is declared here again because the
 * browser compiles this module and the published reader ships without `@tackup/definitions`; a test
 * keeps the two alike.
 */
export const QuoteSchema = Schema.Struct({
  exact: Schema.String.check(Schema.isMinLength(1)),
  prefix: Schema.String,
  suffix: Schema.String,
});

/** The words a comment is on, with a little of what surrounds them to tell copies apart. */
export type Quote = typeof QuoteSchema.Type;

/** The most comments one review holds. */
export const commentLimit = 200;

/** The most a reader writes in one comment, answer comment or note. */
const Words = Schema.String.check(Schema.isMaxLength(10_000));

/** What a comment is on: selected text, a block or a figure. */
export const DraftTargetSchema = Schema.Struct({
  target: Schema.Literals(["text", "block", "figure"]),
  /** The block as the reader saw it: its id and content hash. */
  block: Schema.Struct({ id: Schema.String, version: Schema.String }),
  quote: Schema.optionalKey(QuoteSchema),
  figure: Schema.optionalKey(
    Schema.Struct({
      id: Schema.optionalKey(Schema.String),
      title: Schema.optionalKey(Schema.String),
      nodes: Schema.Array(Schema.String).check(Schema.isMaxLength(500)),
      state: Schema.Record(Schema.String, Schema.Json),
    }),
  ),
});

/** One comment the reader wrote and has not sent; it has what its target needs to be found again. */
const DraftCommentSchema = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9-]{1,64}$/)),
  ...DraftTargetSchema.fields,
  body: Words.check(
    Schema.makeFilter((body) => (body.trim() === "" ? "a comment needs words" : undefined)),
  ),
}).check(
  Schema.makeFilter(({ target, quote, figure }) =>
    target === "text" && (quote === undefined || quote.exact.trim() === "")
      ? "a comment on text needs its quote"
      : target === "figure" && figure === undefined
        ? "a comment on a figure needs its figure"
        : undefined,
  ),
);

/** What a reader wrote on one page and has not sent yet. */
export const ReviewDraftsSchema = Schema.Struct({
  comments: Schema.Array(DraftCommentSchema).check(Schema.isMaxLength(commentLimit)),
  answers: Schema.Array(
    Schema.Struct({
      question: Schema.String,
      /** The question's title and version when it was answered. */
      title: Schema.optionalKey(Schema.String),
      version: Schema.optionalKey(Schema.String),
      selected: Schema.Array(Schema.String),
      /** The label of each pick when it was picked, so one no longer offered still has words. */
      labels: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
      comment: Words,
    }),
  ).check(Schema.isMaxLength(200)),
  note: Words,
});

/** What a reader wrote on one page and has not sent yet. */
export type ReviewDrafts = typeof ReviewDraftsSchema.Type;

/** One comment of the drafts. */
export type DraftComment = ReviewDrafts["comments"][number];

/** The drafts of a page the reader wrote nothing on. */
export const emptyDrafts: ReviewDrafts = { comments: [], answers: [], note: "" };

/** Whether drafts hold nothing. */
export const isEmpty = ({ comments, answers, note }: ReviewDrafts): boolean =>
  comments.length === 0 && answers.length === 0 && note === "";

/** One text both sides may have changed since `base`: the one that did, or both, theirs first. */
const mergedText = (base: string, mine: string, theirs: string) =>
  mine === base || mine === theirs
    ? theirs
    : theirs === base || theirs === ""
      ? mine
      : mine === ""
        ? theirs
        : `${theirs}\n\n${mine}`;

/** The answer to `question` in some drafts. */
const answerIn = (drafts: ReviewDrafts, question: string) =>
  drafts.answers.find((answer) => answer.question === question);

/**
 * What this tab wrote on top of what another tab saved or sent since: both started from `base`. Words
 * both changed are kept from both; of two picks for one question, this tab's stays.
 */
export function mergeDrafts(
  base: ReviewDrafts,
  mine: ReviewDrafts,
  theirs: ReviewDrafts,
): ReviewDrafts {
  const had = (drafts: ReviewDrafts, id: string) =>
    drafts.comments.some((comment) => comment.id === id);
  const questions = new Set([...theirs.answers, ...mine.answers].map(({ question }) => question));
  return {
    comments: [
      ...theirs.comments.filter(({ id }) => had(base, id) === false || had(mine, id) === true),
      ...mine.comments.filter(({ id }) => had(base, id) === false && had(theirs, id) === false),
    ],
    answers: [...questions].flatMap((question) => {
      const before = answerIn(base, question);
      const ours = answerIn(mine, question);
      const other = answerIn(theirs, question);
      if (JSON.stringify(ours) === JSON.stringify(before))
        return other === undefined ? [] : [other];
      if (ours === undefined) return [];
      return [
        {
          ...ours,
          comment: mergedText(before?.comment ?? "", ours.comment, other?.comment ?? ""),
        },
      ];
    }),
    note: mergedText(base.note, mine.note, theirs.note),
  };
}
