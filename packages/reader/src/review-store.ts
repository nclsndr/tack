/**
 * The reader's half of review: it checks a review the browser sends, anchors each comment to the
 * authored source as it is now, names each answer by the question the page declares, and writes
 * the batch as one JSON file that the page's agent receives with `tack docs review wait`.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type ReviewBatch, ReviewQuoteSchema } from "@tackup/definitions";
import { Result, Schema } from "effect";
import type { PageQuestion } from "./authoring/questions.ts";
import type { ReaderDocument, SourceBlock } from "./types.ts";

/** The most a reader writes in one comment, answer comment or note. */
const textLimit = 10_000;

const Words = Schema.String.check(Schema.isMaxLength(textLimit));

/** What the browser sends: the drafts of one page, as the reader saw it. */
const ReviewRequestSchema = Schema.Struct({
  /** The page's absolute path, as its document names it. */
  page: Schema.String,
  url: Schema.String,
  comments: Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9-]{1,64}$/)),
      target: Schema.Literals(["text", "block", "figure"]),
      body: Words.check(Schema.makeFilter((body) => body.trim() !== "")),
      /** The block as the reader saw it: its id and content hash. */
      block: Schema.Struct({ id: Schema.String, version: Schema.String }),
      quote: Schema.optionalKey(ReviewQuoteSchema),
      figure: Schema.optionalKey(
        Schema.Struct({
          id: Schema.optionalKey(Schema.String),
          title: Schema.optionalKey(Schema.String),
          state: Schema.Record(Schema.String, Schema.Json),
        }),
      ),
    }),
  ).check(Schema.isMaxLength(200)),
  answers: Schema.Array(
    Schema.Struct({
      question: Schema.String,
      selected: Schema.Array(Schema.String),
      comment: Words,
    }),
  ).check(Schema.isMaxLength(200)),
  note: Words,
});

/** One review as the browser sends it. */
type ReviewRequest = typeof ReviewRequestSchema.Type;

const decodeRequest = Schema.decodeUnknownResult(ReviewRequestSchema, { errors: "all" });

/** How long a batch an agent received stays in `received/`, in days. */
const receivedDays = 30;

/** A sortable, unique batch id: the time it was sent, to the second, then six random hex digits. */
const batchId = (now: Date) =>
  `${now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z")}-${randomBytes(3).toString("hex")}`;

/** `text` with every run of blank space folded to one space. */
const folded = (text: string) => text.replace(/\s+/g, " ").trim();

/** How many characters `left` and `right` share, counted from their ends (`fromEnd`) or starts. */
const shared = (left: string, right: string, fromEnd: boolean) => {
  const length = Math.min(left.length, right.length);
  const at = (text: string, index: number) =>
    fromEnd === true ? text[text.length - 1 - index] : text[index];
  const differs = Array.from({ length }, (_, index) => index).find(
    (index) => at(left, index) !== at(right, index),
  );
  return differs ?? length;
};

/** Where `words` start in `text`, from `from` on. */
const occurrences = (text: string, words: string, from: number): readonly number[] => {
  const at = text.indexOf(words, from);
  return at === -1 ? [] : [at, ...occurrences(text, words, at + 1)];
};

/**
 * The block that now holds a quote, with how well its context matches: each place the exact words
 * occur scores the characters it shares with the quote's prefix and suffix, and the best wins.
 */
function quoteIn(blocks: readonly SourceBlock[], quote: typeof ReviewQuoteSchema.Type) {
  const exact = folded(quote.exact);
  const prefix = folded(quote.prefix);
  const suffix = folded(quote.suffix);
  const places = blocks.flatMap((block) => {
    const text = folded(block.readable);
    return occurrences(text, exact, 0).map((start) => ({
      block,
      score:
        shared(text.slice(0, start), prefix, true) +
        shared(text.slice(start + exact.length), suffix, false),
    }));
  });
  return places.reduce<(typeof places)[number] | undefined>(
    (best, place) => (best === undefined || place.score > best.score ? place : best),
    undefined,
  )?.block;
}

/**
 * Where a comment's block is now: `current` on the same lines with the same text, `moved` when the
 * same text sits elsewhere, `edited` when the text changed but the quote is still found, `stale`
 * when nothing is.
 */
function anchorOf(
  blocks: readonly SourceBlock[],
  drafted: ReviewRequest["comments"][number],
): { status: ReviewBatch["comments"][number]["anchor"]["status"]; block?: SourceBlock } {
  const same = blocks.find(
    (block) => block.id === drafted.block.id && block.version === drafted.block.version,
  );
  if (same !== undefined) return { status: "current", block: same };
  const moved = blocks.find((block) => block.version === drafted.block.version);
  if (moved !== undefined) return { status: "moved", block: moved };
  const quoted = drafted.quote === undefined ? undefined : quoteIn(blocks, drafted.quote);
  return quoted === undefined ? { status: "stale" } : { status: "edited", block: quoted };
}

/** One comment of the batch, anchored to the page as it is now. */
function commentOf(
  document: ReaderDocument,
  drafted: ReviewRequest["comments"][number],
): ReviewBatch["comments"][number] {
  const found = anchorOf(document.blocks, drafted);
  const block = found.block;
  return {
    id: drafted.id,
    target: drafted.target,
    body: drafted.body.trim(),
    anchor: {
      status: found.status,
      block:
        block === undefined
          ? drafted.block
          : { id: block.id, version: block.version, kind: block.kind },
      ...(block === undefined
        ? {}
        : {
            source: {
              path: block.source.path,
              startLine: block.source.startLine,
              endLine: block.source.endLine,
            },
          }),
      ...(drafted.quote === undefined ? {} : { quote: drafted.quote }),
    },
    ...(drafted.figure === undefined
      ? {}
      : {
          figure: {
            ...drafted.figure,
            ...(block === undefined ? {} : { source: block.raw }),
          },
        }),
  };
}

/** Writes `contents` so a reader of `path` never sees half of it. */
async function writeWhole(path: string, contents: string) {
  const partial = `${path}.partial`;
  await writeFile(partial, contents, { mode: 0o600 });
  await rename(partial, path);
}

/**
 * Removes the batches an agent received more than `receivedDays` ago. Receiving a batch stamps its
 * file, so its age counts from then and not from when it was sent.
 */
async function pruneReceived(directory: string, now: Date) {
  const received = join(directory, "received");
  const cutoff = now.getTime() - receivedDays * 86_400_000;
  const names = await readdir(received).catch(() => []);
  await Promise.all(
    names
      .filter((name) => name.endsWith(".json"))
      .map(async (name) => {
        const path = join(received, name);
        if ((await stat(path)).mtimeMs < cutoff) await rm(path, { force: true });
      }),
  );
}

/** A question as a batch repeats it, with what the reader answered. */
const answered = (
  { id, number, title, context, multiple, options }: PageQuestion,
  answer: ReviewRequest["answers"][number] | undefined,
): ReviewBatch["questions"][number] => {
  const picked = options.map((option) => ({
    ...option,
    selected: answer?.selected.includes(option.value) === true,
  }));
  const comment = answer?.comment.trim() ?? "";
  return {
    number,
    id,
    title,
    ...(context === undefined ? {} : { context }),
    multiple,
    options: picked,
    answered: comment !== "" || picked.some((option) => option.selected === true),
    comment,
  };
};

/** How many questions of a review the reader answered. */
export const answeredCount = ({ questions }: ReviewBatch): number =>
  questions.filter((question) => question.answered === true).length;

/**
 * Saves one review batch in `pending/` under `directory`, the project's review folder, and removes
 * batches an agent received more than 30 days ago. The batch is written whole, through a rename, so
 * a waiting agent never reads half of it. An answer to a question the page does not declare is
 * dropped, and so is an option it does not declare.
 *
 * @param documents - The project's documents as they are now; the review's page must be one.
 * @param input - The browser's request body, checked here.
 */
export async function saveReviewBatch(
  directory: string,
  project: ReviewBatch["project"],
  documents: readonly ReaderDocument[],
  input: unknown,
  now = new Date(),
): Promise<ReviewBatch> {
  const decoded = decodeRequest(input);
  if (Result.isFailure(decoded) === true)
    throw new Error(`The review is not valid: ${decoded.failure.message}`);
  const request = decoded.success;
  const document = documents.find((candidate) => candidate.path === request.page);
  if (document === undefined)
    throw new Error(
      "This page is no longer in the project's docs. Reload the reader, then send again.",
    );
  const questions = (document.questions ?? []).map((question) =>
    answered(
      question,
      request.answers.find((answer) => answer.question === question.id),
    ),
  );
  const note = request.note.trim();
  if (
    request.comments.length === 0 &&
    questions.every((question) => question.answered === false) &&
    note === ""
  )
    throw new Error("The review is empty: add a comment, an answer or a note, then send again.");
  const batch: ReviewBatch = {
    kind: "docs-review-batch",
    version: 1,
    id: batchId(now),
    submittedAt: now.toISOString(),
    url: request.url,
    project,
    page: {
      path: document.path,
      title: document.title,
      route: document.route,
      ...(document.resource === undefined
        ? {}
        : {
            resource: {
              sourceRegistrationId: document.resource.sourceRegistrationId,
              name: document.resource.name,
            },
          }),
    },
    comments: request.comments.map((drafted) => commentOf(document, drafted)),
    questions,
    ...(note === "" ? {} : { note }),
  };
  const pending = join(directory, "pending");
  await mkdir(pending, { recursive: true, mode: 0o700 });
  await writeWhole(join(pending, `${batch.id}.json`), `${JSON.stringify(batch, null, 2)}\n`);
  await pruneReceived(directory, now);
  return batch;
}
