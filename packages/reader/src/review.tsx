/**
 * Review mode: a reader comments on selected text, a block or a figure, answers the page's
 * questions and sends it all to the agent that wrote the page. Drafts are kept on this machine,
 * in the project's review folder, until they are sent.
 */
import { ChevronDown, MessageSquarePlus, Send, X } from "lucide-react";
import { Schema } from "effect";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { PageQuestion } from "./authoring/questions.ts";
import { collectSelection, interactionContext } from "./browser.ts";
import { Glyph } from "./glyph.tsx";
import { noAnswer, type QuestionAnswers, ReviewAnswers } from "./review-answers.ts";
import {
  type DraftComment,
  DraftTargetSchema,
  emptyDrafts,
  type ReviewDrafts,
  ReviewDraftsSchema,
} from "./review-drafts.ts";
import { findQuote, quoteOf } from "./review-quote.ts";

/** Opens the comment composer on the block an element belongs to; absent outside review mode. */
const CommentBlock = createContext<((element: HTMLElement) => void) | undefined>(undefined);

const decodeResponse = Schema.decodeUnknownSync(
  Schema.Struct({
    drafts: Schema.optional(ReviewDraftsSchema),
    batch: Schema.optional(Schema.String),
    error: Schema.optional(Schema.String),
  }),
);

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** How long after the last change drafts are saved, in milliseconds. */
const saveDelay = 400;

/**
 * The largest body a browser sends while its page closes, in bytes. A larger last save goes without
 * that promise and may be cut off.
 */
const keepaliveLimit = 60_000;

const post = async (action: string, token: string, input: object) => {
  const body = JSON.stringify(input);
  const response = await fetch(`/__tack/${action}`, {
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

type Status = "loading" | "ready" | "failed" | "sending";

/**
 * A page's drafts: loaded once, then saved shortly after each change, one save at a time, and when
 * the page closes. A page whose drafts cannot be loaded takes none, so nothing saved is overwritten.
 */
function useDrafts(page: string, token: string) {
  const [status, setStatus] = useState<Status>("loading");
  const [drafts, setDrafts] = useState(emptyDrafts);
  const [error, setError] = useState("");
  const latest = useRef(emptyDrafts);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saving = useRef<Promise<void>>(Promise.resolve());
  /** Saves what is not saved yet, after the save before it. */
  const flush = () => {
    if (timer.current === undefined) return saving.current;
    clearTimeout(timer.current);
    timer.current = undefined;
    const saved = latest.current;
    saving.current = saving.current
      .then(() => post("review/drafts", token, { page, drafts: saved }))
      .then(
        () => setError(""),
        (failure: unknown) => setError(`Not saved: ${errorText(failure)}`),
      );
    return saving.current;
  };
  useEffect(() => {
    let open = true;
    post("review/drafts", token, { page }).then(
      (output) => {
        if (open === false) return;
        latest.current = output.drafts ?? emptyDrafts;
        setDrafts(latest.current);
        setStatus("ready");
      },
      (failure: unknown) => {
        if (open === false) return;
        setError(errorText(failure));
        setStatus("failed");
      },
    );
    const leave = () => void flush();
    window.addEventListener("pagehide", leave);
    return () => {
      open = false;
      window.removeEventListener("pagehide", leave);
      leave();
    };
    // The page and the token are fixed for the life of this provider: it is keyed by the page.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `flush` reads refs only.
  }, []);
  const replace = (next: ReviewDrafts) => {
    latest.current = next;
    setDrafts(next);
  };
  const change = (update: (current: ReviewDrafts) => ReviewDrafts) => {
    replace(update(latest.current));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), saveDelay);
  };
  /** Sends the drafts as one review, after any save; the engine then drops the saved drafts. */
  const send = async () => {
    setStatus("sending");
    try {
      await flush();
      const { batch } = await post("review", token, {
        page,
        url: window.location.href,
        ...latest.current,
      });
      replace(emptyDrafts);
      setError("");
      return batch;
    } catch (failure) {
      setError(errorText(failure));
      return undefined;
    } finally {
      setStatus("ready");
    }
  };
  return { status, drafts, error, change, send };
}

/** A comment being written: what it is on, where its composer opens, and its words so far. */
const ComposingSchema = Schema.Struct({
  comment: DraftTargetSchema,
  top: Schema.Finite,
  left: Schema.Finite,
  body: Schema.String,
});
type Composing = typeof ComposingSchema.Type;

const decodeComposing = Schema.decodeUnknownOption(Schema.fromJsonString(ComposingSchema));

/**
 * The comment being written on a page, kept in this tab, so a reload of the page (a saved edit
 * reloads it) brings the composer back with its words.
 */
const composingOn = (page: string) => {
  const key = `tack-review-composer:${page}`;
  return {
    load: (): Composing | undefined => {
      try {
        const kept = decodeComposing(window.sessionStorage.getItem(key));
        return kept._tag === "Some" ? kept.value : undefined;
      } catch {
        return undefined;
      }
    },
    save: (composing: Composing | undefined) => {
      try {
        if (composing === undefined) window.sessionStorage.removeItem(key);
        else window.sessionStorage.setItem(key, JSON.stringify(composing));
      } catch {
        // A browser without storage only loses the words of a reload in between.
      }
    },
  };
};

const shortened = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
};

/** What a comment is on, as the composer and the tray name it. */
const labelOf = (comment: Composing["comment"]) =>
  comment.target === "text"
    ? `“${shortened(comment.quote?.exact ?? "")}”`
    : comment.target === "figure"
      ? `Figure ${comment.figure?.title ?? comment.figure?.id ?? ""}`.trim()
      : "Block";

/** The block that holds `element`, by what its source block carries. */
const blockOf = (element: Element | null) => {
  const block = element?.closest<HTMLElement>("[data-source-id]");
  return block === null || block === undefined
    ? undefined
    : {
        element: block,
        block: {
          id: block.dataset["sourceId"] ?? "",
          version: block.dataset["sourceVersion"] ?? "",
        },
      };
};

/** A figure state comes from JSON, so it always decodes. */
const decodeState = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Json));

/** What a comment on `figure` carries: its id, caption and nodes, and the state it was left in. */
const figureOf = (figure: Element): NonNullable<DraftComment["figure"]> => {
  const title = figure.querySelector("figcaption")?.textContent?.trim() ?? "";
  return {
    ...(figure.id === "" ? {} : { id: figure.id }),
    ...(title === "" ? {} : { title }),
    nodes: [
      ...new Set(
        Array.from(
          figure.querySelectorAll<HTMLElement | SVGElement>("[data-box]"),
          (node) => node.dataset["box"] ?? "",
        ),
      ),
    ].slice(0, 500),
    state: decodeState(interactionContext(figure).state),
  };
};

/** Where the composer opens on a block: near its top, always inside the window. */
const nearTop = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return { top: Math.max(12, rect.top + 12), left: rect.left + 24 };
};

/** The text a comment is being made on: the current selection inside `root`, when there is one. */
const selectedText = (root: Element) => {
  const selection = window.getSelection();
  const picked = collectSelection(selection, root);
  if (selection === null || picked === null) return undefined;
  const [first] = picked.blocks;
  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  const quote = quoteOf(range, root);
  return first === undefined || quote.exact.trim() === ""
    ? undefined
    : {
        comment: {
          target: "text" as const,
          block: { id: first.id, version: first.version },
          quote,
        },
        top: rect.bottom + 6,
        left: rect.left + rect.width / 2,
      };
};

/** Whether the browser marks text with the CSS Custom Highlight API. */
const canHighlight = () => typeof Highlight === "function" && "highlights" in CSS;

/**
 * Marks the text of every comment in `root`, found again by its quote whenever the page changes.
 *
 * @returns The ids of the comments whose words are gone.
 */
function useHighlights(root: RefObject<HTMLElement | null>, comments: ReviewDrafts["comments"]) {
  const [lost, setLost] = useState<readonly string[]>([]);
  useEffect(() => {
    const element = root.current;
    // Coverage skip: the sheet is mounted whenever its effects run.
    /* v8 ignore next -- @preserve */
    if (element === null) return undefined;
    const mark = () => {
      const found = comments.flatMap(({ id, quote }) =>
        quote === undefined ? [] : [{ id, range: findQuote(element, quote) }],
      );
      const ids = found.flatMap(({ id, range }) => (range === null ? [id] : []));
      setLost((current) => (current.join(" ") === ids.join(" ") ? current : ids));
      if (canHighlight() === true)
        CSS.highlights.set(
          "tack-review",
          new Highlight(...found.flatMap(({ range }) => (range === null ? [] : [range]))),
        );
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      if (canHighlight() === true) CSS.highlights.delete("tack-review");
    };
  }, [root, comments]);
  return lost;
}

/** Offers a Comment button under the text selected in `root`, and where it goes. */
function useSelected(root: RefObject<HTMLElement | null>) {
  const [selected, setSelected] = useState<ReturnType<typeof selectedText>>();
  useEffect(() => {
    const element = root.current;
    // Coverage skip: the sheet is mounted whenever its effects run.
    /* v8 ignore next -- @preserve */
    if (element === null) return undefined;
    const update = () => setSelected(selectedText(element));
    document.addEventListener("selectionchange", update);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      document.removeEventListener("selectionchange", update);
      window.removeEventListener("scroll", update);
    };
  }, [root]);
  return [selected, () => setSelected(undefined)] as const;
}

/**
 * Review mode of one page. Key it by the page: it loads that page's drafts once.
 *
 * @param page - The page's authored file, which addresses the review to the agent that wrote it.
 * @param sheet - The element that holds the page's content.
 * @param tray - Where the review tray goes.
 * @param layer - Where the Comment button and the composer go, above the page.
 */
export function ReviewProvider({
  page,
  questions,
  token,
  sheet,
  tray,
  layer,
  children,
}: {
  page: string;
  questions: readonly PageQuestion[];
  token: string;
  sheet: RefObject<HTMLElement | null>;
  tray: RefObject<HTMLElement | null>;
  layer: RefObject<HTMLElement | null>;
  children?: ReactNode;
}): ReactNode {
  const { status, drafts, error, change, send } = useDrafts(page, token);
  const kept = composingOn(page);
  const [composing, setComposing] = useState(kept.load);
  const compose = (next: Composing | undefined) => {
    kept.save(next);
    setComposing(next);
  };
  const [sent, setSent] = useState("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const opener = useRef<HTMLElement | null>(null);
  const lost = useHighlights(sheet, drafts.comments);
  const [selected, forget] = useSelected(sheet);
  const ready = status === "ready";
  const open = (next: Omit<Composing, "body">) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    compose({ ...next, body: "" });
    forget();
  };
  const close = () => {
    compose(undefined);
    opener.current?.focus();
  };
  const commentBlock = (element: HTMLElement) => {
    const found = blockOf(element);
    if (found === undefined || ready === false) return;
    const figure = found.element.querySelector("figure");
    open({
      comment:
        figure === null
          ? { target: "block", block: found.block }
          : { target: "figure", block: found.block, figure: figureOf(figure) },
      ...nearTop(found.element),
    });
  };
  const answers = useMemo<QuestionAnswers>(
    () => ({
      disabled: ready === false,
      answer: (question) =>
        drafts.answers.find((answer) => answer.question === question) ?? noAnswer,
      setAnswer: (question, answer) => {
        setSent("");
        change((current) => ({
          ...current,
          answers: [
            ...current.answers.filter((other) => other.question !== question),
            ...(answer.selected.length === 0 && answer.comment === ""
              ? []
              : [{ question, selected: answer.selected, comment: answer.comment }]),
          ],
        }));
      },
    }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `change` reads refs only.
    [drafts.answers, ready],
  );
  const answered = questions.filter(
    ({ id }) =>
      drafts.answers.find(
        (answer) =>
          answer.question === id && (answer.selected.length > 0 || answer.comment.trim() !== ""),
      ) !== undefined,
  ).length;
  return (
    <ReviewAnswers.Provider value={answers}>
      <CommentBlock.Provider value={commentBlock}>
        {children}
        {mounted === false || layer.current === null
          ? null
          : createPortal(
              <>
                {selected === undefined || composing !== undefined || ready === false ? null : (
                  <button
                    type="button"
                    data-review-ui="true"
                    className="tack-review-float"
                    style={{ top: selected.top, left: selected.left }}
                    // Pressing the button must not clear the selection it comments on.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => open(selected)}
                  >
                    <Glyph icon={MessageSquarePlus} /> Comment
                  </button>
                )}
                {composing === undefined || ready === false ? null : (
                  <Composer
                    composing={composing}
                    onWrite={(body) => compose({ ...composing, body })}
                    onCancel={close}
                    onAdd={(body) => {
                      setSent("");
                      change((current) => ({
                        ...current,
                        comments: [
                          ...current.comments,
                          { ...composing.comment, id: crypto.randomUUID(), body },
                        ],
                      }));
                      window.getSelection()?.removeAllRanges();
                      close();
                    }}
                  />
                )}
              </>,
              layer.current,
            )}
        {mounted === false || tray.current === null
          ? null
          : createPortal(
              <Tray
                drafts={drafts}
                lost={lost}
                status={status}
                error={error}
                sent={sent}
                answered={answered}
                asked={questions.length}
                onNote={(note) => {
                  setSent("");
                  change((current) => ({ ...current, note }));
                }}
                onRemove={(id) =>
                  change((current) => ({
                    ...current,
                    comments: current.comments.filter((comment) => comment.id !== id),
                  }))
                }
                onSend={() => void send().then((batch) => setSent(batch ?? ""))}
              />,
              tray.current,
            )}
      </CommentBlock.Provider>
    </ReviewAnswers.Provider>
  );
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** The review so far, collapsed to one line until it is opened, and the one button that sends it. */
function Tray({
  drafts,
  lost,
  status,
  error,
  sent,
  answered,
  asked,
  onNote,
  onRemove,
  onSend,
}: {
  drafts: ReviewDrafts;
  lost: readonly string[];
  status: Status;
  error: string;
  sent: string;
  answered: number;
  asked: number;
  onNote: (note: string) => void;
  onRemove: (id: string) => void;
  onSend: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ready = status === "ready";
  const empty = drafts.comments.length === 0 && answered === 0 && drafts.note.trim() === "";
  const counts = [
    plural(drafts.comments.length, "comment"),
    ...(asked === 0 ? [] : [`${answered} of ${asked} answered`]),
  ].join(" · ");
  return (
    <section className="tack-review-tray" data-review-ui="true" aria-label="Review">
      <button
        type="button"
        className="tack-review-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => current === false)}
      >
        <strong>Review</strong>
        <span>{counts}</span>
        <Glyph icon={ChevronDown} className={open === true ? "" : "rotate-180"} />
      </button>
      <div id={id} hidden={open === false}>
        {drafts.comments.length === 0 ? null : (
          <ol className="tack-review-list" aria-label="Comments">
            {drafts.comments.map((comment) => (
              <li key={comment.id} data-lost={lost.includes(comment.id)}>
                <span className="tack-review-target">
                  {labelOf(comment)}
                  {lost.includes(comment.id) === true ? " · no longer on the page" : ""}
                </span>
                <span>{comment.body}</span>
                <button
                  type="button"
                  aria-label={`Remove comment on ${labelOf(comment)}`}
                  disabled={ready === false}
                  onClick={() => onRemove(comment.id)}
                >
                  <Glyph icon={X} />
                </button>
              </li>
            ))}
          </ol>
        )}
        <textarea
          aria-label="Note on the whole page"
          placeholder="Note on the whole page (optional)"
          rows={2}
          maxLength={10_000}
          value={drafts.note}
          disabled={ready === false}
          onChange={(event) => onNote(event.target.value)}
        />
        <button
          type="button"
          className="tack-review-send"
          disabled={empty === true || ready === false}
          onClick={onSend}
        >
          <Glyph icon={Send} /> Send to the agent
        </button>
      </div>
      <p role="status" className="tack-review-status" data-failed={error !== ""}>
        {error !== ""
          ? error
          : sent !== ""
            ? `Sent. The agent receives it with tack docs review wait.`
            : ""}
      </p>
    </section>
  );
}

/** Writes one comment: Enter with Command or Control adds it, Escape closes. */
function Composer({
  composing,
  onWrite,
  onCancel,
  onAdd,
}: {
  composing: Composing;
  onWrite: (body: string) => void;
  onCancel: () => void;
  onAdd: (body: string) => void;
}) {
  const { body, comment, top, left } = composing;
  const label = labelOf(comment);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    field.current?.focus();
    // A composer that came back continues where its words end.
    field.current?.setSelectionRange(field.current.value.length, field.current.value.length);
  }, []);
  const add = () => {
    if (body.trim() !== "") onAdd(body.trim());
  };
  return (
    <div
      className="tack-review-composer"
      data-review-ui="true"
      role="dialog"
      aria-label={`Comment on ${label}`}
      style={{
        top: `min(${top}px, calc(100vh - 13rem))`,
        left: `clamp(12px, ${left}px, calc(100vw - 22rem))`,
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
        else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) add();
      }}
    >
      <p className="tack-review-target">{label}</p>
      <textarea
        ref={field}
        aria-label="Comment"
        placeholder="What should change, or what do you ask?"
        rows={3}
        maxLength={10_000}
        value={body}
        onChange={(event) => onWrite(event.target.value)}
      />
      <div className="tack-review-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="tack-review-add"
          disabled={body.trim() === ""}
          onClick={add}
        >
          Add comment
        </button>
      </div>
    </div>
  );
}

/** The comment control of every authored block, beside its copy control; none outside review mode. */
export function CommentBlockButton(): ReactNode {
  const commentBlock = useContext(CommentBlock);
  return commentBlock === undefined ? null : (
    <button
      type="button"
      className="tack-comment-block"
      title="Comment on this block"
      aria-label="Comment on this block"
      onClick={(event) => commentBlock(event.currentTarget)}
    >
      <Glyph icon={MessageSquarePlus} />
    </button>
  );
}
