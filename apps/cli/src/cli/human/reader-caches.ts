import type {
  ReaderCacheOutcome,
  RemovalPlan,
  RemovalResult,
} from "../../domain/reconciliation/removal-schema.ts";

type PlannedCaches = Pick<RemovalPlan, "readerCaches">;
type CacheOutcomes = Pick<RemovalResult, "readerCaches">;
import { rowLines, type Row } from "./removal-rows.ts";
import type { Style } from "./style.ts";
import { cell } from "./text.ts";
import { plural } from "./view.ts";

const outcomeRow = (outcome: ReaderCacheOutcome, style: Style): Row => ({
  cells: [
    outcome._tag === "removed" ? cell("✓ removed", style.green) : cell("! in use", style.yellow),
    cell(style.path(outcome.path)),
  ],
  notes:
    outcome._tag === "removed"
      ? []
      : [
          "tack docs serve still runs on it, and removes it at its end; delete the folder yourself if it is killed first",
        ],
  paintNotes: style.dim,
});

/** The reader caches a command deletes, or once applied what became of each. */
export const readerCachesSection = (
  plan: PlannedCaches,
  applied: CacheOutcomes | undefined,
  style: Style,
): ReadonlyArray<string> => {
  const rows =
    applied === undefined
      ? (plan.readerCaches ?? []).map((path): Row => ({
          cells: [cell("− remove", style.red), cell(style.path(path))],
          notes: [],
          paintNotes: style.dim,
        }))
      : (applied.readerCaches ?? []).map((outcome) => outcomeRow(outcome, style));
  return rows.length === 0 ? [] : [style.bold("Reader caches"), ...rowLines(rows, style)];
};

/** Summary phrases: `1 reader cache to remove`, or `1 reader cache removed`, `1 reader cache in use`. */
export const readerCachesSummary = (
  plan: PlannedCaches,
  applied: CacheOutcomes | undefined,
): ReadonlyArray<string> => {
  const phrase = (count: number, words: string) =>
    count === 0 ? [] : [`${plural(count, "reader cache")} ${words}`];
  if (applied === undefined) return phrase((plan.readerCaches ?? []).length, "to remove");
  const outcomes = applied.readerCaches ?? [];
  const removed = outcomes.filter(({ _tag }) => _tag === "removed").length;
  return [...phrase(removed, "removed"), ...phrase(outcomes.length - removed, "in use")];
};
