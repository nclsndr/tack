/**
 * What readers wrote and have not sent yet, one private file per page under `drafts/` in the
 * project's review folder: it outlives the browser tab, the reader session and its port.
 */
import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { Result, Schema } from "effect";
import { emptyDrafts, isEmpty, type ReviewDrafts, ReviewDraftsSchema } from "./review-drafts.ts";
import { writeWhole } from "./write-whole.ts";

const decodeRequest = Schema.decodeUnknownResult(
  Schema.Struct({
    page: Schema.String,
    /** The drafts to save, and the revision they were made from. */
    save: Schema.optionalKey(
      Schema.Struct({ revision: Schema.String, drafts: ReviewDraftsSchema }),
    ),
  }),
  { errors: "all" },
);
const decodeSaved = Schema.decodeUnknownResult(Schema.fromJsonString(ReviewDraftsSchema));

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

/** The drafts file of a page, named by a hash so no page path reaches the file system. */
const fileOf = (directory: string, page: string) => join(directory, "drafts", `${hash(page)}.json`);

/** What names the saved drafts of a page, so a tab can tell whether another one changed them. */
const revisionOf = (drafts: ReviewDrafts) =>
  isEmpty(drafts) === true ? "" : hash(JSON.stringify(drafts));

async function load(path: string): Promise<ReviewDrafts> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return emptyDrafts;
    throw error;
  }
  const decoded = decodeSaved(text);
  if (Result.isFailure(decoded) === true)
    throw new Error(`The drafts of this page cannot be read. Move ${path} away, then reload.`);
  return decoded.success;
}

/** The last action on each drafts file, so two actions on one file never mix. */
const running = new Map<string, Promise<unknown>>();

const inTurn = <A>(path: string, action: () => Promise<A>): Promise<A> => {
  const turn = (running.get(path) ?? Promise.resolve()).then(action, action);
  running.set(path, turn);
  return turn;
};

/** Removes a page's drafts once they were sent, unless another tab changed them since `revision`. */
export const removeDrafts = (directory: string, page: string, revision: string): Promise<void> => {
  const path = fileOf(directory, page);
  return inTurn(path, async () => {
    if (revisionOf(await load(path)) === revision) await rm(path, { force: true });
  });
};

/**
 * Answers one drafts action of the browser: with `save` it saves the drafts it carries, unless
 * another tab saved or sent the page's drafts since the revision they were made from; without it, it
 * only loads. Both answer the page's drafts as they now are, and their revision.
 *
 * @param input - The browser's request body, checked here.
 */
export async function draftsRequest(
  directory: string,
  input: unknown,
): Promise<{
  readonly drafts: ReviewDrafts;
  readonly revision: string;
  readonly saved: boolean;
}> {
  const decoded = decodeRequest(input);
  if (Result.isFailure(decoded) === true)
    throw new Error(`The drafts are not valid: ${decoded.failure.message}`);
  const { page, save } = decoded.success;
  const path = fileOf(directory, page);
  return inTurn(path, async () => {
    const current = await load(path);
    const revision = revisionOf(current);
    if (save === undefined || save.revision !== revision)
      return { drafts: current, revision, saved: false };
    if (isEmpty(save.drafts) === true) await rm(path, { force: true });
    else await writeWhole(path, save.drafts);
    return { drafts: save.drafts, revision: revisionOf(save.drafts), saved: true };
  });
}
