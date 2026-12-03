import { vi } from "vitest";
import { emptyDrafts, type ReviewDrafts } from "./review-drafts.ts";

/** The engine's side of review, as its routes answer it, with what a test changes about it. */
export type ReviewEngine = {
  drafts: ReviewDrafts;
  /** Counts every change of the saved drafts; another tab's change bumps it too. */
  revision: number;
  /** The reviews it was sent. */
  reviews: Array<Record<string, unknown>>;
  saves: number;
  /** What every action fails with. */
  fail: string | undefined;
  /** What every action waits for. */
  hold: Promise<void>;
  /** Saves drafts as another tab of the page does. */
  readonly elsewhere: (drafts: ReviewDrafts) => void;
};

/** Starts an engine that answers `fetch` for the running test. */
export function reviewEngine(): ReviewEngine {
  const engine: ReviewEngine = {
    drafts: emptyDrafts,
    revision: 0,
    reviews: [],
    saves: 0,
    fail: undefined,
    hold: Promise.resolve(),
    elsewhere: (drafts) => {
      engine.drafts = drafts;
      engine.revision += 1;
    },
  };
  const answer = (value: object, status = 200) => new Response(JSON.stringify(value), { status });
  const current = (saved: boolean) =>
    answer({ drafts: engine.drafts, revision: `${engine.revision}`, saved });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(typeof init.body === "string" ? init.body : "{}");
      await engine.hold;
      if (engine.fail !== undefined) return answer({ error: engine.fail }, 409);
      if (url === "/__tack/review") {
        if (body.revision !== `${engine.revision}`) return current(false);
        engine.reviews.push(body);
        engine.elsewhere(emptyDrafts);
        return answer({ batch: "20261202T002655000Z-aaaaaa" });
      }
      if (body.save === undefined || body.save.revision !== `${engine.revision}`)
        return current(false);
      engine.saves += 1;
      engine.elsewhere(body.save.drafts);
      return current(true);
    }),
  );
  return engine;
}
