import { ReviewQuoteSchema } from "@tackup/definitions";
import { Schema } from "effect";

/** The most a reader writes in one comment, answer comment or note. */
const Words = Schema.String.check(Schema.isMaxLength(10_000));

/** What a comment is on: selected text, a block or a figure. */
export const DraftTargetSchema = Schema.Struct({
  target: Schema.Literals(["text", "block", "figure"]),
  /** The block as the reader saw it: its id and content hash. */
  block: Schema.Struct({ id: Schema.String, version: Schema.String }),
  quote: Schema.optionalKey(ReviewQuoteSchema),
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
  comments: Schema.Array(DraftCommentSchema).check(Schema.isMaxLength(200)),
  answers: Schema.Array(
    Schema.Struct({
      question: Schema.String,
      /** The question's title and version when it was answered. */
      title: Schema.optionalKey(Schema.String),
      version: Schema.optionalKey(Schema.String),
      selected: Schema.Array(Schema.String),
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
