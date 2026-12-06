import type { Option } from "effect";
import type { PayloadsOf } from "../command/implementation.ts";
import type { AnySpec } from "../command/spec.ts";

/** Paints one span of text, or returns it as it is when color is off. */
export type Paint = (text: string) => string;

/** A resource by kind and name in one source, as a view names it. */
export type ReferenceAddress = {
  readonly sourceRegistrationId: string;
  readonly kind: string;
  readonly name: string;
};

/** How a view paints, wraps and names things on this terminal. */
export type ViewStyle = {
  readonly bold: Paint;
  readonly dim: Paint;
  readonly red: Paint;
  readonly yellow: Paint;
  readonly green: Paint;
  readonly cyan: Paint;
  readonly width: number;
  path(absolutePath: string): string;
  /** The shortest unambiguous reference for a resource: `review`, or `brain:review` on a clash. */
  reference(address: ReferenceAddress): string;
  /** The source's label when it names it unambiguously, otherwise its registration ID. */
  source(registrationId: string): string;
  /** Receives the commands a view lists under Next. */
  hint(commands: ReadonlyArray<string>): void;
};

/** One diagnostic of an envelope. */
export type ViewDiagnostic = {
  readonly code: string;
  readonly details?: unknown;
  readonly message: string;
  readonly severity: "info" | "warning" | "error";
};

/** The parts of a public envelope a view reads. A slot is `null` when the command left it empty. */
export type ViewEnvelope = {
  readonly command: string;
  readonly status: "success" | "partial" | "failure";
  readonly result: unknown;
  readonly plan: unknown;
  readonly applied: unknown;
  readonly diagnostics: ReadonlyArray<ViewDiagnostic>;
  readonly next: ReadonlyArray<string>;
};

/** One span of text with its paint. */
export type Cell = { readonly text: string; readonly paint?: Paint | undefined };

/** One labelled fact: the label and the cells of its value. */
export type FactRow = readonly [label: string, value: ReadonlyArray<Cell>];

/** One entry of a list: its head cells and the lines below it. */
export type Entry = {
  readonly head: ReadonlyArray<Cell>;
  readonly details: ReadonlyArray<string>;
};

/** How {@link ViewKit.flow} lays cells out. */
export type FlowOptions = {
  readonly width: number;
  /** Spaces before the first line. */
  readonly indent: number;
  /** Spaces before continuation lines; defaults to `indent`. */
  readonly hang?: number;
  /** Text between cells on one line; defaults to one space. */
  readonly separator?: string;
  /** Text appended to every line but the last, such as a shell continuation. */
  readonly continuation?: string;
  /** Never break inside a cell. */
  readonly keepWords?: boolean;
};

/** The parts of a framed view: its scope, its body blocks and its Next commands. */
export type ViewParts = {
  readonly scope?: string;
  readonly body: ReadonlyArray<ReadonlyArray<string> | undefined>;
  readonly hints?: ReadonlyArray<string>;
};

/** The parts of a mutation view: its scope, one confirmation, its facts and its Next commands. */
export type MutationParts = {
  readonly scope?: string;
  readonly confirmation: string;
  readonly facts?: ReadonlyArray<readonly [label: string, values: ReadonlyArray<string>]>;
  readonly hints?: ReadonlyArray<string>;
};

/**
 * A text view over an envelope and its decoded slots; `undefined` leaves it to the generic view.
 * Its parameters are checked both ways, as a method's are, so the core's views, which read its
 * fuller envelope and style, fit it.
 */
export type SlotView<Slots> = {
  view(
    envelope: ViewEnvelope,
    payloads: Slots,
    style: ViewStyle,
    details: boolean,
  ): string | undefined;
}["view"];

/** The text view of one extension command, over the slots its spec declares. */
export type ExtensionView<S extends AnySpec> = SlotView<PayloadsOf<S["payloads"]>>;

/**
 * The helpers an extension's text views receive from the core, so every view lays text out, frames
 * it and names commands the way the core's own views do.
 */
export type ViewKit = {
  cell(this: void, text: string, paint?: Paint): Cell;
  flow(this: void, cells: ReadonlyArray<Cell>, options: FlowOptions): ReadonlyArray<string>;
  paragraph(
    this: void,
    text: string,
    options: {
      readonly width: number;
      readonly indent?: number;
      readonly hang?: number;
      readonly paint?: Paint;
    },
  ): ReadonlyArray<string>;
  truncate(this: void, text: string, width: number): string;
  /** Prints every absolute path in text the way `style.path` prints a path alone. */
  pathsIn(this: void, text: string, style: ViewStyle): string;
  /**
   * One problem in the layout of the diagnostics block: its message at `indent`, its paths
   * shortened, then its severity and code on a dim line below.
   */
  issueLines(
    this: void,
    issue: {
      readonly code: string;
      readonly message: string;
      readonly severity?: ViewDiagnostic["severity"];
    },
    indent: number,
    style: ViewStyle,
  ): ReadonlyArray<string>;
  wrapText(
    this: void,
    text: string,
    width: number,
    options?: { readonly keepWords?: boolean },
  ): ReadonlyArray<string>;
  table(
    this: void,
    rows: ReadonlyArray<ReadonlyArray<Cell>>,
    options: { readonly width: number; readonly indent?: number; readonly gap?: number },
  ): ReadonlyArray<string>;
  factRows(this: void, rows: ReadonlyArray<FactRow>, style: ViewStyle): ReadonlyArray<string>;
  headingLines(this: void, title: string, summary: string, style: ViewStyle): ReadonlyArray<string>;
  plural(this: void, count: number, singular: string, pluralForm?: string): string;
  addressText(
    this: void,
    address: {
      readonly kind: string;
      readonly name: string;
      readonly sourceRegistrationId?: string;
    },
    style: ViewStyle,
  ): string;
  entryLines(this: void, entries: ReadonlyArray<Entry>, style: ViewStyle): ReadonlyArray<string>;
  facts(
    this: void,
    rows: ReadonlyArray<readonly [label: string, value: string]>,
    indent: number,
    style: ViewStyle,
  ): ReadonlyArray<string>;
  indented(this: void, text: string, indent: number, style: ViewStyle): ReadonlyArray<string>;
  valueLines(
    this: void,
    value: unknown,
    style: ViewStyle,
    options: { readonly indent: string; readonly maxLines: number },
  ): { readonly lines: ReadonlyArray<string>; readonly truncated: boolean };
  statementLines(
    this: void,
    applied: boolean,
    summary: ReadonlyArray<string>,
    empty: string,
    style: ViewStyle,
    applyHint?: string,
  ): ReadonlyArray<string>;
  /** Header, body blocks, diagnostics, then hints: the shape every dedicated view shares. */
  frameView(this: void, envelope: ViewEnvelope, style: ViewStyle, parts: ViewParts): string;
  /** The frame of a failure, with these hints; `undefined` for any other envelope. */
  withoutPayload(
    this: void,
    envelope: ViewEnvelope,
    style: ViewStyle,
    hints?: ReadonlyArray<string>,
  ): string | undefined;
  /** A view over one result payload; a failure shows its diagnostics and the envelope's Next. */
  resultView<P>(
    this: void,
    parts: (payload: P, envelope: ViewEnvelope, style: ViewStyle) => ViewParts,
  ): SlotView<{ readonly result: Option.Option<P> }>;
  /** A view over one applied payload, as the core's immediate commands show theirs. */
  mutationView<P>(
    this: void,
    build: (applied: P, style: ViewStyle, envelope: ViewEnvelope) => MutationParts,
  ): SlotView<{ readonly applied: Option.Option<P> }>;
  /** A preview/apply view: the plan, and the application once one ran. */
  removalView<Plan, Applied>(
    this: void,
    view: (
      slots: { readonly plan: Plan; readonly applied: Applied | undefined },
      envelope: ViewEnvelope,
      style: ViewStyle,
      details: boolean,
    ) => string,
  ): SlotView<{
    readonly plan: Option.Option<Plan>;
    readonly applied: Option.Option<Applied>;
  }>;
  isRecord(this: void, value: unknown): value is Readonly<Record<string, unknown>>;
  oneLine(this: void, text: string): string;
  formatBytes(this: void, bytes: number): string;
  instant(this: void, iso: string): string;
  period(this: void, startedAt: string, finishedAt: string | undefined): string;
  timeOfDay(this: void, iso: string): string;
  isRunId(this: void, runId: string): boolean;
  /** One command line, `tack` and the words of the command with this tag, then `words`. */
  commandLine(this: void, command: string, ...words: ReadonlyArray<string>): string;
  /** The flags that select this target again: `--project NAME`, `--user`, `--all` or none. */
  selectorFlags(
    this: void,
    selector: {
      readonly _tag: string;
      readonly projectName?: string;
    },
  ): ReadonlyArray<string>;
  /** Quotes one word for a shell when it needs it. */
  shellWord(this: void, word: string): string;
};
