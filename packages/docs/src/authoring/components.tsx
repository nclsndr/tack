/**
 * Components authors use in MDX beside the figures: a callout, tabs, a defined term and a question
 * to the reader. Each keeps its whole text in readable copy and search, and `tack source check` checks
 * its props.
 */
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { Tooltip } from "@base-ui/react/tooltip";
import { Flag, Info, Lightbulb, TriangleAlert, type LucideIcon } from "lucide-react";
import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { ReaderPortalContainer } from "../menu.tsx";
import type { DocsIconName } from "../icons/catalog.ts";
import { DocsIconSet } from "../icons/docs-icon.tsx";
import { noAnswer, type QuestionAnswer, ReviewAnswers } from "../review-answers.ts";
import { calloutLabels, type CalloutKind } from "./kinds.ts";
import type { PageQuestion } from "./questions.ts";

/** The kinds of callout, each with its own name and icon. */
const calloutKinds = {
  note: { label: calloutLabels.note, icon: Info },
  tip: { label: calloutLabels.tip, icon: Lightbulb },
  warning: { label: calloutLabels.warning, icon: TriangleAlert },
  decision: { label: calloutLabels.decision, icon: Flag },
} as const satisfies Record<CalloutKind, { label: string; icon: LucideIcon }>;

/** The text of `element` with runs of blank space folded, for readable copy. */
const textOf = (element: Element | null) =>
  (element?.textContent ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();

/**
 * A note set apart from the text: a kind (note, tip, warning or decision) marked by its icon and
 * name, an optional title and the content. Copy carries the kind, the title and the text.
 *
 * @param icon - A docs icon in place of the kind's own.
 */
export function Callout({
  kind = "note",
  title,
  icon,
  children,
}: {
  kind?: CalloutKind;
  title?: string;
  icon?: DocsIconName;
  children?: ReactNode;
}): ReactNode {
  const { label, icon: KindIcon } = calloutKinds[kind];
  const set = useContext(DocsIconSet);
  const custom = icon === undefined ? undefined : set[icon];
  const Drawn = custom ?? KindIcon;
  const heading = title === undefined ? label : `${label}: ${title}`;
  const body = useRef<HTMLDivElement>(null);
  const [readable, setReadable] = useState(heading);
  useEffect(() => {
    const text = textOf(body.current);
    setReadable(text === "" ? heading : `${heading}\n${text}`);
  }, [heading, children]);
  return (
    <aside
      className="tack-callout"
      data-kind={kind}
      aria-label={heading}
      data-reader-readable={readable}
    >
      <p className="tack-callout-head">
        <Drawn className="tack-icon" size="1em" strokeWidth={2} aria-hidden="true" />
        <span className="tack-callout-kind">{label}</span>
        {title === undefined ? null : <span className="tack-callout-title">{title}</span>}
      </p>
      <div ref={body} className="tack-callout-body">
        {children}
      </div>
    </aside>
  );
}

/** One tab of `Tabs`: its label and content. Outside `Tabs` it shows its content alone. */
export function Tab({ children }: { label: string; children?: ReactNode }): ReactNode {
  return <div>{children}</div>;
}

type TabElement = ReactElement<{ label: string; children?: ReactNode }>;

const isTab = (child: ReactNode): child is TabElement =>
  isValidElement(child) && child.type === Tab;

/** The `Tab`s among `children`, also those MDX wrapped in a paragraph. */
const tabsIn = (children: ReactNode): readonly TabElement[] =>
  Children.toArray(children).flatMap((child): readonly TabElement[] =>
    isTab(child)
      ? [child]
      : isValidElement<{ children?: ReactNode }>(child)
        ? Children.toArray(child.props.children).filter(isTab)
        : [],
  );

/**
 * The same content in alternatives, one shown at a time: install steps per platform, a call per
 * language. Each `<Tab label>` is a choice; arrow keys move between them. Copy carries every tab,
 * each under its label, whichever is shown.
 */
export function Tabs({ children }: { children?: ReactNode }): ReactNode {
  const tabs = tabsIn(children);
  const root = useRef<HTMLDivElement>(null);
  const [readable, setReadable] = useState("");
  const labels = tabs.map((tab) => tab.props.label).join("\n");
  useEffect(() => {
    const panels = Array.from(root.current?.querySelectorAll('[role="tabpanel"]') ?? []);
    setReadable(
      tabs.map((tab, index) => `${tab.props.label}\n${textOf(panels[index] ?? null)}`).join("\n\n"),
    );
    // Labels and children identify what the panels hold.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `tabs` is rebuilt every render.
  }, [labels, children]);
  return (
    <BaseTabs.Root
      ref={root}
      className="tack-tabs"
      defaultValue={0}
      data-reader-readable={readable}
    >
      <BaseTabs.List className="tack-tabs-list">
        {tabs.map((tab, index) => (
          <BaseTabs.Tab key={index} value={index} className="tack-tabs-tab">
            {tab.props.label}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      {tabs.map((tab, index) => (
        <BaseTabs.Panel key={index} value={index} keepMounted className="tack-tabs-panel">
          {tab.props.children}
        </BaseTabs.Panel>
      ))}
    </BaseTabs.Root>
  );
}

/**
 * A word with its definition: shown in a tooltip on hover or keyboard focus, and kept in the text
 * after the word for screen readers and copy.
 *
 * @param title - The definition.
 */
export function Term({ title, children }: { title: string; children?: ReactNode }): ReactNode {
  const container = useContext(ReaderPortalContainer);
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={<dfn className="tack-term" tabIndex={0} />}>
        {children}
        <span className="sr-only"> ({title})</span>
      </Tooltip.Trigger>
      <Tooltip.Portal container={container}>
        <Tooltip.Positioner className="z-80" sideOffset={6}>
          <Tooltip.Popup className="max-w-72 rounded-sm bg-ink px-2.5 py-1.5 font-sans text-xs leading-snug text-paper shadow-lg">
            {title}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/**
 * One choice of a `<Question>`: its children are the label, `recommended` marks the author's pick.
 * Outside a `Question` it shows its label alone.
 */
export function Option({
  children,
}: {
  value: string;
  recommended?: boolean;
  children?: ReactNode;
}): ReactNode {
  return children;
}

type OptionElement = ReactElement<{ value: string; recommended?: boolean; children?: ReactNode }>;

type QuestionProps = { id: string; title: string; multiple?: boolean; children?: ReactNode };
type QuestionElement = ReactElement<QuestionProps>;

const isOption = (child: ReactNode): child is OptionElement =>
  isValidElement(child) && child.type === Option;

const isQuestion = (child: ReactNode): child is QuestionElement =>
  isValidElement(child) && child.type === Question;

/** The `Option`s and `Question`s among `children`, also those MDX wrapped in a paragraph. */
const partsIn = (children: ReactNode): readonly (OptionElement | QuestionElement)[] =>
  Children.toArray(children).flatMap((child): readonly (OptionElement | QuestionElement)[] =>
    isOption(child) || isQuestion(child)
      ? [child]
      : isValidElement<{ children?: ReactNode }>(child)
        ? partsIn(child.props.children)
        : [],
  );

/** Whether some of `children` shows something. */
const showsSomething = (children: readonly ReactNode[]) =>
  children.some((child) => typeof child !== "string" || child.trim() !== "");

/** `children` without their options and questions, and without what held only those. */
const contextIn = (children: ReactNode): readonly ReactNode[] =>
  Children.toArray(children).flatMap((child): readonly ReactNode[] => {
    if (isOption(child) || isQuestion(child)) return [];
    if (isValidElement<{ children?: ReactNode }>(child) === false) return [child];
    if (partsIn(child.props.children).length === 0) return [child];
    const rest = contextIn(child.props.children);
    return showsSomething(rest) === true ? [cloneElement(child, {}, ...rest)] : [];
  });

/** The tags whose text continues the line it is in. */
const inlineTags = new Set(
  "A ABBR B BDI CITE CODE DEL DFN EM I INS KBD MARK Q S SAMP SMALL SPAN STRONG SUB SUP THEAD TBODY TIME U VAR".split(
    " ",
  ),
);

/** What a node of a question's context reads as; a part with its own copy text is copied apart. */
const contextText = (node: Node): string => {
  if (node instanceof Element === false) return (node.textContent ?? "").replace(/\s+/g, " ");
  if (node.hasAttribute("data-reader-readable") === true) return "";
  const inner = () => Array.from(node.childNodes, contextText).join("");
  switch (node.tagName.toUpperCase()) {
    case "SVG":
      return "";
    case "BR":
      return "\n";
    case "PRE":
      return `\n\n${(node.textContent ?? "").trimEnd()}\n\n`;
    case "LI":
      return `\n- ${inner().trim()}`;
    case "TH":
    case "TD":
      return `${inner().trim()} | `;
    case "TR":
      return `\n${inner().replace(/ \| $/, "")}`;
    default:
      return inlineTags.has(node.tagName) === true ? inner() : `\n\n${inner()}\n\n`;
  }
};

const DeclaredQuestions = createContext<readonly PageQuestion[]>([]);

/** Gives the questions inside it their numbers and letters, as the page declares them. */
export const PageQuestions = DeclaredQuestions.Provider;

/** Whether two titles read the same, however their lines break. */
const sameWords = (left: string, right: string) =>
  left.replace(/\s+/g, " ").trim() === right.replace(/\s+/g, " ").trim();

/**
 * A question the page asks its reader: its number on the page and its title, the context its author
 * gives for the decision, the lettered options to pick, one or with `multiple` any number, and a
 * free comment; with no `Option` it is a free answer. A `Question` inside it comes last, with its
 * own answer. Everything else inside is context, shown before the options. Copy carries the number,
 * the title, the context and every option, the recommended one marked. In review mode the answer is
 * part of the page's review. A question the page does not declare itself takes no answer.
 *
 * @param id - The question's slug, unique on the page, that names its answer.
 */
export function Question({ id, title, multiple = false, children }: QuestionProps): ReactNode {
  const parts = partsIn(children);
  const options = parts.filter(isOption);
  const context = contextIn(children);
  const declared = useContext(DeclaredQuestions).find(
    (question) =>
      // A title the page gives in an expression is not read; the check reports it.
      question.id === id && (question.title === "" || sameWords(question.title, title)),
  );
  const number = declared?.number;
  const letterOf = (option: OptionElement) =>
    declared?.options.find(({ value }) => value === option.props.value)?.letter;
  const heading = number === undefined ? `Question: ${title}` : `Question #${number}: ${title}`;
  const marks = options.map((option) => {
    const letter = letterOf(option);
    return {
      before: letter === undefined ? "-" : `${letter}.`,
      after: option.props.recommended === true ? " (recommended)" : "",
    };
  });
  const marked = JSON.stringify(marks);
  const titleId = useId();
  const review = useContext(ReviewAnswers);
  // A question the page does not declare, such as one of an imported file, is in no review: the
  // reader shows it and takes no answer.
  const outside = declared === undefined;
  const [own, setOwn] = useState(noAnswer);
  const answer = review === undefined ? own : review.answer(id);
  const setAnswer = (next: QuestionAnswer) =>
    review === undefined ? setOwn(next) : review.setAnswer(id, next);
  const root = useRef<HTMLFieldSetElement>(null);
  const [readable, setReadable] = useState(heading);
  useEffect(() => {
    const body = root.current?.querySelector(":scope > .tack-question-context");
    const about = Array.from(body?.childNodes ?? [], contextText)
      .join("")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    const shown = root.current?.querySelectorAll(
      ":scope > .tack-question-options .tack-question-label",
    );
    const labels = marks.map(
      ({ before, after }, index) => `${before} ${textOf(shown?.item(index) ?? null)}${after}`,
    );
    setReadable([heading, about, labels.join("\n")].filter((part) => part !== "").join("\n\n"));
    // The heading, the marks and the children identify what the question shows.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `marks` is rebuilt every render.
  }, [heading, marked, children]);
  const isOffered = (value: string) => options.some((option) => option.props.value === value);
  const lost = answer.selected.filter((value) => isOffered(value) === false);
  const pick = (value: string, checked: boolean) =>
    setAnswer({
      ...answer,
      selected:
        multiple === false
          ? [value]
          : checked === true
            ? [...answer.selected, value]
            : answer.selected.filter((other) => other !== value),
    });
  return (
    <fieldset
      ref={root}
      className="tack-question"
      data-outside={outside}
      aria-labelledby={titleId}
      data-question={id}
      disabled={outside === true || review?.disabled === true}
      data-reader-readable={readable}
    >
      {/* A heading by role: a long question would crowd the page's Contents. */}
      <div
        id={titleId}
        className="tack-question-title"
        role="heading"
        aria-level={Math.min(2 + (number ?? "").split(".").length, 6)}
      >
        {number === undefined ? null : <span className="tack-question-number">#{number}</span>}
        {title}
      </div>
      {outside === true ? (
        <p className="tack-question-outside" data-reader-controls="true">
          This question is not part of the review
        </p>
      ) : null}
      {showsSomething(context) === true ? (
        <div className="tack-question-context">{context}</div>
      ) : null}
      {options.length === 0 ? null : (
        <div
          className="tack-question-options"
          role={multiple === true ? "group" : "radiogroup"}
          aria-labelledby={titleId}
        >
          {options.map((option) => (
            <label key={option.props.value}>
              <input
                type={multiple === true ? "checkbox" : "radio"}
                name={`question-${id}`}
                value={option.props.value}
                checked={answer.selected.includes(option.props.value)}
                onChange={(event) => pick(option.props.value, event.target.checked)}
              />
              {letterOf(option) === undefined ? null : (
                <span className="tack-question-letter">{letterOf(option)}.</span>
              )}
              <span>
                <span className="tack-question-label">{option.props.children}</span>
                {option.props.recommended === true ? (
                  <span className="tack-question-recommended">Recommended</span>
                ) : null}
              </span>
            </label>
          ))}
        </div>
      )}
      {lost.length === 0 ? null : (
        <p className="tack-question-lost" data-reader-controls="true">
          You picked what is no longer offered:{" "}
          {lost.map((value) => answer.labels?.[value] ?? value).join(", ")}.
          <button
            type="button"
            onClick={() => setAnswer({ ...answer, selected: answer.selected.filter(isOffered) })}
          >
            Forget it
          </button>
        </p>
      )}
      <textarea
        aria-label={`Comment on: ${title}`}
        placeholder={options.length === 0 ? "Your answer" : "Add a comment (optional)"}
        rows={2}
        maxLength={10_000}
        value={answer.comment}
        onChange={(event) => setAnswer({ ...answer, comment: event.target.value })}
      />
      {parts.filter(isQuestion)}
    </fieldset>
  );
}

/** The author components the reader gives every MDX document. */
export const authoringComponents = { Callout, Tabs, Tab, Term, Question, Option };
