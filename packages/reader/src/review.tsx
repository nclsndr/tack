/**
 * Review mode: a reader comments on selected text, a block or a figure, answers the page's
 * questions and sends it all to the agent that wrote the page. Drafts are kept on this machine,
 * in the project's review folder, until they are sent.
 */
import { ChevronDown, MessageSquarePlus, Send, X } from "lucide-react";
import { Option, Schema } from "effect";
import {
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
import { interactionContext } from "./browser.ts";
import { CommentOn } from "./comment-control.ts";
import { Glyph } from "./glyph.tsx";
import { noAnswer, type QuestionAnswers, ReviewAnswers } from "./review-answers.ts";
import {
  type DraftSync,
  draftSync,
  loadingDrafts,
  tabStorage,
  type DraftStatus,
} from "./review-draft-sync.ts";
import {
  commentLimit,
  type DraftComment,
  DraftTargetSchema,
  type ReviewDrafts,
} from "./review-drafts.ts";
import { documentText, excerpt, findQuote, isDocument, quoteOf } from "./review-quote.ts";

/** A page's drafts: loaded once, and saved as they change, also when the page closes. */
function useDrafts(page: string, token: string) {
  const [state, setState] = useState(loadingDrafts);
  const sync = useRef<DraftSync | undefined>(undefined);
  useEffect(() => {
    const opened = draftSync(page, token, setState);
    sync.current = opened;
    void opened.load();
    const leave = () => void opened.flush();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      opened.close();
    };
  }, [page, token]);
  return {
    ...state,
    change: (next: (drafts: ReviewDrafts) => ReviewDrafts) => sync.current?.change(next),
    send: async () => sync.current?.send(),
  };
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
  const kept = tabStorage(`tack-review-composer:${page}`);
  return {
    load: (): Composing | undefined => Option.getOrUndefined(decodeComposing(kept.load())),
    save: (composing: Composing | undefined) =>
      kept.save(composing === undefined ? undefined : JSON.stringify(composing)),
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
      : `Block “${shortened(comment.quote?.exact ?? "")}”`;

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

/** Where the Comment button goes under the selected text of `root`, when there is any in view. */
const selectedAt = (root: Element) => {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0 || selection.isCollapsed === true)
    return undefined;
  const range = selection.getRangeAt(0);
  if (root.contains(range.commonAncestorContainer) === false) return undefined;
  if (selection.toString().trim() === "") return undefined;
  const rect = range.getBoundingClientRect();
  return rect.bottom < 0 || rect.top > window.innerHeight
    ? undefined
    : { root, top: rect.bottom + 6, left: rect.left + rect.width / 2 };
};

/** What the selected words of `root` are, to comment on them. */
const selectedWords = (root: Element): Composing["comment"] | undefined => {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0) return undefined;
  const picked = quoteOf(selection.getRangeAt(0), root);
  const found = blockOf(picked?.element ?? null);
  return picked === undefined || found === undefined
    ? undefined
    : { target: "text", block: found.block, quote: picked.quote };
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
    const quoted = comments.flatMap(({ id, target, quote, block }) =>
      target === "text" && quote !== undefined ? [{ id, quote, block }] : [],
    );
    if (element === null || quoted.length === 0) {
      setLost((current) => (current.length === 0 ? current : []));
      return undefined;
    }
    const mark = () => {
      const words = documentText(element);
      const found = quoted.map(({ id, quote, block }) => ({
        id,
        range: findQuote(element, words, quote, block),
      }));
      const ids = found.flatMap(({ id, range }) => (range === null ? [id] : []));
      setLost((current) => (current.join(" ") === ids.join(" ") ? current : ids));
      if (canHighlight() === true)
        CSS.highlights.set(
          "tack-review",
          new Highlight(...found.flatMap(({ range }) => (range === null ? [] : [range]))),
        );
    };
    /** Marks are a help: a page the browser cannot mark still shows, and its comments are kept. */
    const tryMark = () => {
      try {
        mark();
      } catch (failure) {
        console.warn("The commented words could not be marked.", failure);
      }
    };
    tryMark();
    let frame = 0;
    const observer = new MutationObserver((changes) => {
      if (frame !== 0 || changes.some(({ target }) => isDocument(target)) === false) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        tryMark();
      });
    });
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      if (canHighlight() === true) CSS.highlights.delete("tack-review");
    };
  }, [root, comments]);
  return lost;
}

/** Where the Comment button goes while text is selected in `root`. */
function useSelected(root: RefObject<HTMLElement | null>) {
  const [selected, setSelected] = useState<ReturnType<typeof selectedAt>>();
  useEffect(() => {
    const element = root.current;
    // Coverage skip: the sheet is mounted whenever its effects run.
    /* v8 ignore next -- @preserve */
    if (element === null) return undefined;
    const update = () => setSelected(selectedAt(element));
    document.addEventListener("selectionchange", update);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      document.removeEventListener("selectionchange", update);
      window.removeEventListener("scroll", update);
    };
  }, [root]);
  return [selected, () => setSelected(undefined)] as const;
}

/** Whether an answer picks or says something. */
const saysSomething = ({ selected, comment }: ReviewDrafts["answers"][number]) =>
  selected.length > 0 || comment.trim() !== "";

/** Whether a question holds an answer of `answers` the page can name. */
const isAnswered = (question: PageQuestion, answers: ReviewDrafts["answers"]) =>
  answers.some(
    ({ question: id, selected, comment }) =>
      id === question.id &&
      (comment.trim() !== "" ||
        question.options.some(({ value }) => selected.includes(value) === true)),
  );

/** Copying in the tray or the composer copies there, not the page's selection around them. */
const ownCopy = (event: { readonly stopPropagation: () => void }) => event.stopPropagation();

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
  const [sent, setSent] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [notice, setNotice] = useState("");
  const opener = useRef<HTMLElement | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const lost = useHighlights(sheet, drafts.comments);
  const [selected, forget] = useSelected(sheet);
  const ready = status === "ready";
  const edit = (next: (current: ReviewDrafts) => ReviewDrafts) => {
    setSent(false);
    setNotice("");
    change(next);
  };
  const open = (next: Omit<Composing, "body">) => {
    if (composing !== undefined && composing.body.trim() !== "") {
      setNotice("Add or cancel the comment you are writing first.");
      field.current?.focus();
      return;
    }
    if (drafts.comments.length >= commentLimit) {
      setNotice(`A review holds ${commentLimit} comments. Send it, then go on.`);
      return;
    }
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body
        ? active
        : (Array.from(sheet.current?.querySelectorAll<HTMLElement>("[data-source-id]") ?? [])
            .find((block) => block.dataset["sourceId"] === next.comment.block.id)
            ?.querySelector<HTMLElement>(".tack-comment-block") ?? null);
    setNotice("");
    compose({ ...next, body: "" });
    forget();
  };
  const close = () => {
    compose(undefined);
    setNotice("");
    opener.current?.focus();
  };
  const commentBlock = (element: HTMLElement) => {
    const found = blockOf(element);
    if (found === undefined || ready === false) return;
    // A figure's own control means that figure, wherever it is; a block's means its own figure.
    const figure = element.closest("figure") ?? found.element.querySelector(":scope > figure");
    // A figure is named by its caption: the words of its drawing are its nodes and labels.
    const named = figure === null ? found.element : figure.querySelector("figcaption");
    const exact = named === null ? "" : excerpt(named);
    const quote = exact === "" ? {} : { quote: { exact, prefix: "", suffix: "" } };
    open({
      comment:
        figure === null
          ? { target: "block", block: found.block, ...quote }
          : { target: "figure", block: found.block, ...quote, figure: figureOf(figure) },
      ...nearTop(figure ?? found.element),
    });
  };
  const answers = useMemo<QuestionAnswers>(
    () => ({
      disabled: ready === false,
      answer: (question) =>
        drafts.answers.find((answer) => answer.question === question) ?? noAnswer,
      setAnswer: (question, answer) => {
        const asked = questions
          .filter(({ id }) => id === question)
          .map(({ title, version, options }) => ({
            question,
            title,
            version,
            selected: answer.selected,
            labels: Object.fromEntries(
              answer.selected.flatMap((value) => {
                const label =
                  options.find((option) => option.value === value)?.label ?? answer.labels?.[value];
                return label === undefined ? [] : [[value, label]];
              }),
            ),
            comment: answer.comment,
          }));
        edit((current) => ({
          ...current,
          answers: [
            ...current.answers.filter((other) => other.question !== question),
            ...(answer.selected.length === 0 && answer.comment === "" ? [] : asked),
          ],
        }));
      },
    }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `edit` sets state and reads refs only.
    [drafts.answers, ready, questions],
  );
  const answered = questions.filter((question) => isAnswered(question, drafts.answers)).length;
  const gone = drafts.answers.filter(
    (answer) =>
      questions.some(({ id }) => id === answer.question) === false && saysSomething(answer),
  ).length;
  const lostPicks = questions.flatMap((question) =>
    drafts.answers
      .filter((answer) => answer.question === question.id)
      .flatMap(({ selected: picks }) =>
        picks.filter(
          (value) => question.options.some((option) => option.value === value) === false,
        ),
      ),
  ).length;
  return (
    <ReviewAnswers.Provider value={answers}>
      <CommentOn.Provider value={commentBlock}>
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
                    style={{
                      top: `clamp(8px, ${selected.top}px, calc(100vh - 3rem))`,
                      left: `clamp(4rem, ${selected.left}px, calc(100vw - 4rem))`,
                    }}
                    // Pressing the button must not clear the selection it comments on.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      const comment = selectedWords(selected.root);
                      if (comment !== undefined)
                        open({ comment, top: selected.top, left: selected.left });
                    }}
                  >
                    <Glyph icon={MessageSquarePlus} /> Comment
                  </button>
                )}
                {composing === undefined || ready === false ? null : (
                  <Composer
                    key={JSON.stringify(composing.comment)}
                    composing={composing}
                    field={field}
                    notice={notice}
                    onWrite={(body) => compose({ ...composing, body })}
                    onCancel={close}
                    onAdd={(body) => {
                      edit((current) => ({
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
                notice={composing === undefined ? notice : ""}
                sent={sent}
                answered={answered}
                gone={gone}
                lostPicks={lostPicks}
                asked={questions.length}
                onNote={(note) => edit((current) => ({ ...current, note }))}
                onRemove={(id) =>
                  edit((current) => ({
                    ...current,
                    comments: current.comments.filter((comment) => comment.id !== id),
                  }))
                }
                onSend={() => {
                  setNotice("");
                  void send().then((outcome) => {
                    setSent(outcome === "sent");
                    if (outcome === "changed")
                      setNotice(
                        "Another tab changed or sent this review. Check it, then send again.",
                      );
                  });
                }}
              />,
              tray.current,
            )}
      </CommentOn.Provider>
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
  notice,
  sent,
  answered,
  asked,
  gone,
  lostPicks,
  onNote,
  onRemove,
  onSend,
}: {
  drafts: ReviewDrafts;
  lost: readonly string[];
  status: DraftStatus;
  error: string;
  notice: string;
  sent: boolean;
  answered: number;
  asked: number;
  gone: number;
  lostPicks: number;
  onNote: (note: string) => void;
  onRemove: (id: string) => void;
  onSend: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ready = status === "ready";
  const empty =
    drafts.comments.length === 0 &&
    drafts.answers.some(saysSomething) === false &&
    drafts.note.trim() === "";
  const counts = [
    plural(drafts.comments.length, "comment"),
    ...(asked === 0 ? [] : [`${answered} of ${asked} answered`]),
    ...(gone === 0 ? [] : [`${plural(gone, "answer")} to removed questions`]),
    ...(lostPicks === 0 ? [] : [`${plural(lostPicks, "pick")} no longer offered`]),
  ].join(" · ");
  return (
    <section
      className="tack-review-tray"
      data-review-ui="true"
      aria-label="Review"
      onCopy={ownCopy}
    >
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
      <div id={id} className="tack-review-panel" hidden={open === false}>
        <div className="tack-review-body">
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
        </div>
        <button
          type="button"
          className="tack-review-send"
          disabled={empty === true || ready === false}
          onClick={onSend}
        >
          <Glyph icon={Send} /> Send to the agent
        </button>
      </div>
      <p role="status" className="tack-review-status" data-failed={error !== "" || notice !== ""}>
        {error !== ""
          ? error
          : notice !== ""
            ? notice
            : sent === true
              ? "Sent. The agent receives it with tack docs review wait."
              : ""}
      </p>
    </section>
  );
}

/** Writes one comment: Enter with Command or Control adds it, Escape closes. */
function Composer({
  composing,
  field,
  notice,
  onWrite,
  onCancel,
  onAdd,
}: {
  composing: Composing;
  field: RefObject<HTMLTextAreaElement | null>;
  notice: string;
  onWrite: (body: string) => void;
  onCancel: () => void;
  onAdd: (body: string) => void;
}) {
  const { body, comment, top, left } = composing;
  const label = labelOf(comment);
  useEffect(() => {
    field.current?.focus();
    // A composer that came back continues where its words end.
    field.current?.setSelectionRange(field.current.value.length, field.current.value.length);
  }, [field]);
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
      onCopy={ownCopy}
      onKeyDown={(event) => {
        // A key that ends an input method's candidate is that method's, not the composer's.
        if (event.nativeEvent.isComposing === true) return;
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
      {notice === "" ? null : (
        <p role="status" className="tack-review-status" data-failed="true">
          {notice}
        </p>
      )}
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
  const commentBlock = useContext(CommentOn);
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
