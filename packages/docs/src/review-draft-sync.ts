/** Keeps the drafts of one page in step with the engine, so no words a reader wrote are lost. */
import { Schema } from "effect";
import {
  emptyDrafts,
  mergeDrafts,
  type ReviewDrafts,
  ReviewDraftsSchema,
} from "./review-drafts.ts";
import { readerEndpoints, type ReaderAction } from "./protocol/endpoints.ts";

const decodeResponse = Schema.decodeUnknownSync(
  Schema.Struct({
    drafts: Schema.optional(ReviewDraftsSchema),
    revision: Schema.optional(Schema.String),
    saved: Schema.optional(Schema.Boolean),
    batch: Schema.optional(Schema.String),
    error: Schema.optional(Schema.String),
  }),
);

/** How long after the last change drafts are saved, in milliseconds. */
const saveDelay = 400;

/** How long after a failed save it is tried again, in milliseconds. */
const retryDelay = 3_000;

/** How often one save is made on top of what another tab saved, before it counts as failed. */
const saveAttempts = 5;

/**
 * The largest body a browser sends while its page closes, in bytes. A larger last save goes without
 * that promise and may be cut off.
 */
const keepaliveLimit = 60_000;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const post = async (action: ReaderAction, token: string, input: object) => {
  const body = JSON.stringify(input);
  const response = await fetch(action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Tack-Token": token },
    keepalive: new TextEncoder().encode(body).byteLength < keepaliveLimit,
    body,
  });
  const output = decodeResponse(await response.json());
  if (response.ok === false || output.error !== undefined)
    throw new Error(output.error ?? "The reader refused the review.");
  return output;
};

/** What is not saved yet, kept in this tab: the drafts, and the saved ones they were made from. */
const decodeUnsaved = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ base: ReviewDraftsSchema, drafts: ReviewDraftsSchema })),
);

/** Reads and writes one value of this tab's storage; a browser without storage keeps nothing. */
export const tabStorage = (key: string) => ({
  load: (): string | null => {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  save: (value: string | undefined): void => {
    try {
      if (value === undefined) window.sessionStorage.removeItem(key);
      else window.sessionStorage.setItem(key, value);
    } catch {
      // A browser without storage only loses what a reload in between would bring back.
    }
  },
});

/** Where a page's drafts are: being loaded, ready to change, never loaded, or being sent. */
export type DraftStatus = "loading" | "ready" | "failed" | "sending";

/** The drafts of a page as its review shows them. */
export type DraftState = {
  readonly status: DraftStatus;
  readonly drafts: ReviewDrafts;
  readonly error: string;
};

/** The state of a page whose drafts are being loaded. */
export const loadingDrafts: DraftState = { status: "loading", drafts: emptyDrafts, error: "" };

/**
 * The drafts of one page: loaded once, then saved shortly after each change, one save at a time, and
 * again when a save fails. What is not saved yet is also kept in this tab, so a reload brings it
 * back. When another tab saved or sent the page's drafts meanwhile, what this one wrote goes on top.
 * A page whose drafts cannot be loaded takes none, so nothing saved is overwritten.
 *
 * @param show - Receives each new state, until `close`.
 */
export function draftSync(page: string, token: string, show: (state: DraftState) => void) {
  const unsaved = tabStorage(`tack-review-drafts:${page}`);
  let state = loadingDrafts;
  let base = emptyDrafts;
  let revision = "";
  let dirty = false;
  let open = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = Promise.resolve(true);
  const update = (next: Partial<DraftState>) => {
    state = { ...state, ...next };
    if (open === true) show(state);
  };
  const changeTo = (drafts: ReviewDrafts) => {
    dirty = true;
    unsaved.save(JSON.stringify({ base, drafts }));
    update({ drafts });
  };
  /** Puts what this tab wrote on top of the drafts another tab saved or sent. */
  const takeTheirs = (theirs: ReviewDrafts, theirRevision: string) => {
    const merged = mergeDrafts(base, state.drafts, theirs);
    base = theirs;
    revision = theirRevision;
    changeTo(merged);
  };
  const save = async (attempts: number): Promise<void> => {
    const drafts = state.drafts;
    const output = await post(readerEndpoints.reviewDrafts, token, {
      page,
      save: { revision, drafts },
    });
    if (output.saved !== true) {
      takeTheirs(output.drafts ?? emptyDrafts, output.revision ?? "");
      if (attempts === 1) throw new Error("another tab keeps changing this review");
      return save(attempts - 1);
    }
    base = drafts;
    revision = output.revision ?? "";
    dirty = state.drafts !== drafts;
    unsaved.save(dirty === true ? JSON.stringify({ base, drafts: state.drafts }) : undefined);
    return undefined;
  };
  const later = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), delay);
  };
  /** Saves what is not saved yet, after the save before it; `false` when that failed. */
  const flush = (): Promise<boolean> => {
    clearTimeout(timer);
    running = running.then(async () => {
      if (dirty === false) return true;
      try {
        await save(saveAttempts);
        update({ error: "" });
        return true;
      } catch (failure) {
        update({ error: `Not saved: ${errorText(failure)}` });
        if (open === true) later(retryDelay);
        return false;
      }
    });
    return running;
  };
  return {
    load: async () => {
      try {
        const output = await post(readerEndpoints.reviewDrafts, token, { page });
        base = output.drafts ?? emptyDrafts;
        revision = output.revision ?? "";
        update({ status: "ready", drafts: base });
        const kept = decodeUnsaved(unsaved.load());
        if (kept._tag === "None") return;
        changeTo(mergeDrafts(kept.value.base, kept.value.drafts, base));
        later(0);
      } catch (failure) {
        update({ status: "failed", error: errorText(failure) });
      }
    },
    change: (next: (drafts: ReviewDrafts) => ReviewDrafts) => {
      changeTo(next(state.drafts));
      later(saveDelay);
    },
    flush,
    /**
     * Sends the drafts as one review once they are saved. `changed` when another tab saved or sent
     * them meanwhile: what it left is shown, and nothing is sent.
     */
    send: async (): Promise<"sent" | "changed" | "failed"> => {
      update({ status: "sending" });
      try {
        if ((await flush()) === false) return "failed";
        const output = await post(readerEndpoints.review, token, {
          page,
          url: window.location.href,
          revision,
          ...state.drafts,
        });
        if (output.batch === undefined) {
          takeTheirs(output.drafts ?? emptyDrafts, output.revision ?? "");
          later(saveDelay);
          return "changed";
        }
        base = emptyDrafts;
        revision = "";
        update({ drafts: emptyDrafts, error: "" });
        return "sent";
      } catch (failure) {
        update({ error: errorText(failure) });
        return "failed";
      } finally {
        update({ status: "ready" });
      }
    },
    /** Saves what is not saved yet, and shows nothing more. */
    close: () => {
      open = false;
      void flush();
    },
  };
}

/** The drafts of one page, kept in step with the engine. */
export type DraftSync = ReturnType<typeof draftSync>;
