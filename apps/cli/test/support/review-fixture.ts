import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReviewBatch } from "@tackup/definitions";

/** A review batch as the reader writes it, for a page of project `demo`. */
export const reviewBatch = (overrides: Partial<ReviewBatch> = {}): ReviewBatch => ({
  kind: "docs-review-batch",
  version: 1,
  id: "20261202T002655000Z-aaaaaa",
  submittedAt: "2026-12-02T00:26:55.000Z",
  url: "http://127.0.0.1:4173/plan",
  project: { name: "demo", root: "/Users/ada/app" },
  page: { path: "/Users/ada/plans/docs/plan.mdx", title: "Plan", route: "/plan" },
  comments: [],
  questions: [],
  note: "Good direction.",
  ...overrides,
});

/** Saves `batch` in a project's review folder as the reader does. */
export const savePending = async (reviews: string, batch: ReviewBatch) => {
  await mkdir(join(reviews, "pending"), { recursive: true });
  const path = join(reviews, "pending", `${batch.id}.json`);
  await writeFile(`${path}.partial`, JSON.stringify(batch));
  await rename(`${path}.partial`, path);
};
