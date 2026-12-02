/**
 * What readers wrote and have not sent yet, one private file per page under `drafts/` in the
 * project's review folder: it outlives the browser tab, the reader session and its port.
 */
import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { Result, Schema } from "effect";
import { emptyDrafts, type ReviewDrafts, ReviewDraftsSchema } from "./review-drafts.ts";
import { writeWhole } from "./write-whole.ts";

const decodeRequest = Schema.decodeUnknownResult(
  Schema.Struct({ page: Schema.String, drafts: Schema.optionalKey(ReviewDraftsSchema) }),
  { errors: "all" },
);
const decodeSaved = Schema.decodeUnknownResult(Schema.fromJsonString(ReviewDraftsSchema));

/** The drafts file of a page, named by a hash so no page path reaches the file system. */
const fileOf = (directory: string, page: string) =>
  join(directory, "drafts", `${createHash("sha256").update(page).digest("hex").slice(0, 32)}.json`);

/** Removes a page's drafts, once they were sent or became empty. */
export async function removeDrafts(directory: string, page: string): Promise<void> {
  await rm(fileOf(directory, page), { force: true });
}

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

/**
 * Answers one drafts action of the browser: with `drafts` it saves them, and without it loads the
 * page's saved drafts. Both answer the page's drafts as they now are.
 *
 * @param input - The browser's request body, checked here.
 */
export async function draftsRequest(directory: string, input: unknown): Promise<ReviewDrafts> {
  const decoded = decodeRequest(input);
  if (Result.isFailure(decoded) === true)
    throw new Error(`The drafts are not valid: ${decoded.failure.message}`);
  const { page, drafts } = decoded.success;
  if (drafts === undefined) return await load(fileOf(directory, page));
  if (drafts.comments.length === 0 && drafts.answers.length === 0 && drafts.note === "")
    await removeDrafts(directory, page);
  else await writeWhole(fileOf(directory, page), drafts);
  return drafts;
}
