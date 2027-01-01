/**
 * The figure whose drawing answers to a pin, a replay or a lens: the frame, the panel, the controls
 * and the text equivalent every such figure shares. A figure supplies its model, the words and the
 * drawing.
 */
import { type ReactNode, useId } from "react";
import type { FigureCase } from "./cases.ts";
import {
  CaseControls,
  FigureFrame,
  type FigureView,
  type FrameCase,
  Legend,
  type LegendItem,
  useFigureView,
} from "./frame.tsx";
import type { EngineLaid } from "./engine-layout.ts";
import { type FigureIssue, type FigureText, layoutIssue } from "./issues.ts";
import type { FigureKind } from "./look.ts";
import { DetailPanel, type PanelStep, ReadingPanel, viewLine } from "./panel.tsx";

/** What a figure shows of its engine layout: the drawing once laid out, else that it waits or failed. */
export function engineDrawing<T>(
  laid: EngineLaid<T> | undefined,
  issuesOf: (column: T) => readonly FigureIssue[],
): {
  readonly issues: readonly FigureIssue[];
  readonly draw: (mode: "column" | "expanded", drawing: (layout: T) => ReactNode) => ReactNode;
} {
  if (laid !== undefined && "layouts" in laid)
    return {
      issues: issuesOf(laid.layouts.column),
      draw: (mode, drawing) => drawing(laid.layouts[mode]),
    };
  return {
    issues: laid === undefined ? [] : [layoutIssue(`the layout engine failed: ${laid.failure}`)],
    draw: () => (
      <p className="tack-figure-pending" role="status">
        {laid === undefined ? "Laying out the figure…" : "The figure could not be laid out."}
      </p>
    ),
  };
}

type CasedFigureProps<Case extends FigureCase<PanelStep, object>> = {
  readonly kind: FigureKind;
  readonly className: string;
  readonly model: FigureText & {
    readonly startWith: readonly string[];
    readonly cases: readonly Case[];
  };
  readonly issues: readonly FigureIssue[];
  /** The text equivalent of the model; the current view is added to it. */
  readonly readable: string;
  /** Whether an id names a part a reader can pin. */
  readonly isPart: (id: string) => boolean;
  readonly labelOf: (id: string) => string;
  /** The label of a replay step's place, when it can be finer than a part. */
  readonly placeOf?: (id: string) => string;
  readonly hint: string;
  /** The details of the pinned part. */
  readonly pinned: (id: string, view: FigureView) => ReactNode;
  readonly legend: readonly LegendItem[];
  readonly drawing: (
    mode: "column" | "expanded",
    shown: {
      readonly view: FigureView;
      readonly active: Case | undefined;
      /** A prefix for the ids of the drawing's SVG definitions. */
      readonly ids: string;
    },
  ) => ReactNode;
};

/** Draws a figure's frame and panel around its drawing, and keeps its pin, case and step. */
export function CasedFigure<Case extends FigureCase<PanelStep, object>>({
  model,
  labelOf,
  placeOf = labelOf,
  ...props
}: CasedFigureProps<Case>): ReactNode {
  const cases: readonly FrameCase[] = model.cases.map((item) => ({
    id: item.id,
    label: item.label,
    kind: item.kind,
    steps: item.kind === "replay" ? item.steps.length : 0,
  }));
  const ids = useId().replaceAll(":", "");
  const view = useFigureView(model.id, cases, props.isPart);
  const active = model.cases.find((item) => item.id === view.active?.id);
  return (
    <FigureFrame
      id={model.id}
      kind={props.kind}
      title={model.title}
      {...(model.summary === undefined ? {} : { summary: model.summary })}
      issues={props.issues}
      readable={[props.readable, viewLine(view, labelOf)].filter((line) => line !== "").join("\n")}
      state={view.state}
      className={props.className}
      controls={<CaseControls cases={cases} view={view} />}
      drawing={(mode) => props.drawing(mode, { view, active, ids: `${ids}-${mode}` })}
      panel={
        <div className="tack-figure-panel">
          <ReadingPanel
            rule={model.rule}
            startWith={model.startWith.map((id) => ({ id, label: labelOf(id) }))}
            view={view}
          />
          <DetailPanel
            active={active}
            view={view}
            labelOf={placeOf}
            pinned={view.pin === undefined ? undefined : props.pinned(view.pin, view)}
            hint={props.hint}
          />
        </div>
      }
      legend={<Legend items={props.legend} />}
      onEscape={() => view.release()}
    />
  );
}
