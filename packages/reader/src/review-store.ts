/**
 * The reader's half of review: it checks a review the browser sends, anchors each comment to the
 * authored source as it is now, names each answer by the question the page declares, and writes
 * the batch as one JSON file that the page's agent receives with `tack docs review wait`.
 */
import { randomBytes } from "node:crypto";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ReviewBatch } from "@tackup/definitions";
import { Result, Schema } from "effect";
import type { PageQuestion } from "./authoring/questions.ts";
import { anchorOf } from "./review-anchor.ts";
import { type DraftComment, type ReviewDrafts, ReviewDraftsSchema } from "./review-drafts.ts";
import type { ReaderDocument, ReaderProjectCorpus } from "./types.ts";
import { writeWhole } from "./write-whole.ts";

/** What the browser sends: the drafts of one page, as the reader saw it. */
const ReviewRequestSchema = Schema.Struct({
  /** The page's absolute path, as its document names it. */
  page: Schema.String,
  url: Schema.String,
  ...ReviewDraftsSchema.fields,
});

const decodeRequest = Schema.decodeUnknownResult(ReviewRequestSchema, { errors: "all" });

/** How long a batch an agent received stays in `received/`, in days. */
const receivedDays = 30;

/** A sortable, unique batch id: the time it was sent, to the millisecond, then six random hex digits. */
const batchId = (now: Date) =>
  `${now.toISOString().replace(/[-:.]/g, "")}-${randomBytes(3).toString("hex")}`;

/** One comment of the batch, anchored to the page as it is now. */
function commentOf(
  document: ReaderDocument,
  drafted: DraftComment,
): ReviewBatch["comments"][number] {
  const found = anchorOf(document.blocks, drafted);
  const block = found.block;
  return {
    id: drafted.id,
    target: drafted.target,
    body: drafted.body.trim(),
    anchor: {
      status: found.status,
      block: drafted.block,
      ...(block === undefined
        ? {}
        : {
            found: { id: block.id, version: block.version, kind: block.kind },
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

/**
 * Removes the batches an agent received more than `receivedDays` ago. Receiving a batch stamps its
 * file, so its age counts from then and not from when it was sent. A file that cannot be removed
 * stays: the review being saved matters more.
 */
async function pruneReceived(directory: string, now: Date) {
  const received = join(directory, "received");
  const cutoff = now.getTime() - receivedDays * 86_400_000;
  const names = await readdir(received).catch(() => []);
  await Promise.allSettled(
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
  { id, number, title, context, multiple, options, version }: PageQuestion,
  answer: ReviewDrafts["answers"][number] | undefined,
): ReviewBatch["questions"][number] => {
  const values = answer?.selected.filter((value) =>
    options.some((option) => option.value === value),
  );
  const selected = multiple === true ? values : values?.slice(0, 1);
  const lostPicks = (answer?.selected ?? [])
    .filter((value) => options.some((option) => option.value === value) === false)
    .map((value) => {
      const label = answer?.labels?.[value];
      return { value, ...(label === undefined ? {} : { label }) };
    });
  const picked = options.map((option) => ({
    ...option,
    selected: selected?.includes(option.value) === true,
  }));
  const comment = answer?.comment.trim() ?? "";
  const isAnswered = comment !== "" || picked.some((option) => option.selected === true);
  const given = answer !== undefined && (answer.selected.length > 0 || comment !== "");
  return {
    number,
    id,
    title,
    ...(context === undefined ? {} : { context }),
    multiple,
    options: picked,
    answered: isAnswered,
    comment,
    ...(lostPicks.length === 0 ? {} : { lostPicks }),
    ...(given === true && answer.version !== undefined && answer.version !== version
      ? { changed: true as const }
      : {}),
  };
};

/** What the reader answered to questions the page no longer asks. */
const lostAnswersOf = (request: ReviewDrafts, questions: readonly PageQuestion[]) =>
  request.answers
    .filter(
      ({ question, selected, comment }) =>
        questions.some(({ id }) => id === question) === false &&
        (selected.length > 0 || comment.trim() !== ""),
    )
    .map(({ question, title, selected, comment }) => ({
      id: question,
      title: title ?? question,
      selected,
      comment: comment.trim(),
    }));

/** How many questions of a review the reader answered. */
export const answeredCount = ({ questions }: ReviewBatch): number =>
  questions.filter((question) => question.answered === true).length;

/**
 * Saves one review batch in `pending/` under `directory`, the project's review folder, and removes
 * batches an agent received more than 30 days ago. The batch is written whole, through a rename, so
 * a waiting agent never reads half of it. An answer to a question the page no longer asks is kept
 * apart, and so is a pick of an option its question no longer offers.
 *
 * @param corpus - The project's documents as they are now, of which the review's page must be one,
 *   and the issues of those that could not be read.
 * @param input - The browser's request body, checked here.
 */
export async function saveReviewBatch(
  directory: string,
  project: ReviewBatch["project"],
  { documents, issues }: Pick<ReaderProjectCorpus, "documents" | "issues">,
  input: unknown,
  now = new Date(),
): Promise<ReviewBatch> {
  const decoded = decodeRequest(input);
  if (Result.isFailure(decoded) === true)
    throw new Error(`The review is not valid: ${decoded.failure.message}`);
  const request = decoded.success;
  const document = documents.find((candidate) => candidate.path === request.page);
  if (document === undefined) {
    const issue = issues.find(({ path }) => path === request.page);
    throw new Error(
      issue === undefined
        ? "This page is no longer in the project's docs. Reload the reader, then send again."
        : `This page cannot be read right now: ${issue.message}`,
    );
  }
  const declared = document.questions ?? [];
  const questions = declared.map((question) =>
    answered(
      question,
      request.answers.find((answer) => answer.question === question.id),
    ),
  );
  const lostAnswers = lostAnswersOf(request, declared);
  const note = request.note.trim();
  if (
    request.comments.length === 0 &&
    questions.every(
      (question) => question.answered === false && question.lostPicks === undefined,
    ) &&
    lostAnswers.length === 0 &&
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
    ...(lostAnswers.length === 0 ? {} : { lostAnswers }),
    ...(note === "" ? {} : { note }),
  };
  await writeWhole(join(directory, "pending", `${batch.id}.json`), batch);
  await pruneReceived(directory, now);
  return batch;
}
