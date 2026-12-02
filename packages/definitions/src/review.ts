import { Schema } from "effect";

/** Lines of a saved, authored file. Lines are one-based and inclusive. */
const ReviewSourceSchema = Schema.Struct({
  path: Schema.String,
  startLine: Schema.Int,
  endLine: Schema.Int,
});

/** A W3C-style text quote: the words, with a little context on each side to tell copies apart. */
export const ReviewQuoteSchema = Schema.Struct({
  exact: Schema.String.check(Schema.isMinLength(1)),
  prefix: Schema.String,
  suffix: Schema.String,
});

/**
 * Where a comment's anchor stands in the source as it was when the review was sent: `current` when
 * its block is on the same lines with the same text, `moved` when the same text sits on other lines,
 * `edited` when the block changed but its figure's id or its quote is found, `stale` when neither is.
 * A stale comment keeps its quote, which the agent can look for in the file.
 */
const ReviewAnchorStatusSchema = Schema.Literals(["current", "moved", "edited", "stale"]);

/** One comment of a batch: what the reader wrote, and where on the page. */
const ReviewCommentSchema = Schema.Struct({
  id: Schema.String,
  /** A selected passage, a whole block, or a figure. */
  target: Schema.Literals(["text", "block", "figure"]),
  body: Schema.String,
  anchor: Schema.Struct({
    status: ReviewAnchorStatusSchema,
    /** The block the reader saw: its id, which names its lines, and its content hash. */
    block: Schema.Struct({ id: Schema.String, version: Schema.String }),
    /** The block found for it when the review was sent; absent when the anchor is stale. */
    found: Schema.optionalKey(
      Schema.Struct({ id: Schema.String, version: Schema.String, kind: Schema.String }),
    ),
    /** The found block's lines in the file; absent when the anchor is stale. */
    source: Schema.optionalKey(ReviewSourceSchema),
    quote: Schema.optionalKey(ReviewQuoteSchema),
  }),
  /**
   * The figure a comment is on: its `id`, its caption, the ids of its nodes, the state the reader
   * left it in (a pinned node, a case), and the authored source of its block as it is now.
   */
  figure: Schema.optionalKey(
    Schema.Struct({
      id: Schema.optionalKey(Schema.String),
      title: Schema.optionalKey(Schema.String),
      nodes: Schema.Array(Schema.String),
      state: Schema.Record(Schema.String, Schema.Json),
      source: Schema.optionalKey(Schema.String),
    }),
  ),
});

/**
 * A question of the page when the review was sent, so the batch reads without the page: its number and
 * every option's letter, which people cite as `#2: b`, its `id`, title and context as the page
 * declares them, and what the reader answered.
 */
const ReviewQuestionSchema = Schema.Struct({
  /** Its number on the page, from its position: `1`, `2`, and `1.1` inside the first. */
  number: Schema.String,
  id: Schema.String,
  title: Schema.String,
  context: Schema.optionalKey(Schema.String),
  multiple: Schema.Boolean,
  options: Schema.Array(
    Schema.Struct({
      letter: Schema.String,
      value: Schema.String,
      label: Schema.String,
      recommended: Schema.Boolean,
      selected: Schema.Boolean,
    }),
  ),
  /** Whether the reader picked an option the page still offers, or wrote a comment. */
  answered: Schema.Boolean,
  comment: Schema.String,
  /** What the reader picked that the page no longer offers, with its label when it was picked. */
  lostPicks: Schema.optionalKey(
    Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.optionalKey(Schema.String) })),
  ),
  /** Set when the question changed after the reader answered it: ask again before acting on it. */
  changed: Schema.optionalKey(Schema.Literal(true)),
});

/** An answer to a question that was no longer on the page when the review was sent. */
const ReviewLostAnswerSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** The values of the options the reader picked. */
  selected: Schema.Array(Schema.String),
  comment: Schema.String,
});

/**
 * One review a reader sent from a page to the agent that wrote it: comments anchored to the
 * authored source, answers to the page's questions, and a note. The reader writes it as one JSON
 * file in Tack's state directory; `tack docs review wait` hands it to the agent.
 */
export const ReviewBatchSchema = Schema.Struct({
  kind: Schema.Literal("docs-review-batch"),
  version: Schema.Literal(1),
  /** Sortable and unique: the time it was sent, then random hex digits. */
  id: Schema.String,
  submittedAt: Schema.String,
  /** The reader URL of the page. */
  url: Schema.String,
  project: Schema.Struct({ name: Schema.String, root: Schema.String }),
  page: Schema.Struct({
    path: Schema.String,
    title: Schema.String,
    route: Schema.String,
    resource: Schema.optionalKey(
      Schema.Struct({ sourceRegistrationId: Schema.String, name: Schema.String }),
    ),
  }),
  comments: Schema.Array(ReviewCommentSchema),
  /** Every question of the page, in page order, answered or not. */
  questions: Schema.Array(ReviewQuestionSchema),
  /** What the reader answered to questions the page no longer asks, when there is any. */
  lostAnswers: Schema.optionalKey(Schema.Array(ReviewLostAnswerSchema)),
  note: Schema.optionalKey(Schema.String),
});

/** One review batch, as the reader writes it and the agent receives it. */
export type ReviewBatch = typeof ReviewBatchSchema.Type;

/**
 * What `tack docs review wait` hands its agent: the batch it received, or `timed-out` when none came
 * before the deadline. A batch sent later is kept for the next wait.
 */
export const ReviewDeliverySchema = Schema.Struct({
  kind: Schema.Literal("docs-review-delivery"),
  status: Schema.Literals(["received", "timed-out"]).annotate({
    description:
      "`received` comes with the batch; `timed-out` has none, and waiting again loses nothing.",
  }),
  /** The project the wait was for. */
  project: Schema.String,
  /** The page the wait was for, as it was named; absent, any page of the project. */
  page: Schema.optionalKey(Schema.String),
  /** The folder the wait was given with `--cwd`, which a relative page is read from. */
  cwd: Schema.optionalKey(Schema.String),
  /** The seconds the wait was given; absent, it had no deadline. */
  timeout: Schema.optionalKey(Schema.Int),
  batch: Schema.optionalKey(ReviewBatchSchema),
});

/** What the reader engine reports once it saved a batch, so `tack docs serve` can say so. */
export const ReviewSavedSchema = Schema.Struct({
  batch: Schema.String,
  page: Schema.String,
  comments: Schema.Int,
  answers: Schema.Int,
});

/** One saved review, as the engine reports it. */
export type ReviewSaved = typeof ReviewSavedSchema.Type;
