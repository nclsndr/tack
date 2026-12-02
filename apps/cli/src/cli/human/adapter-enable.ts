import { Option } from "effect";
import { commandLine } from "../envelope/command-line.ts";
import { frameView } from "./frame.ts";
import type { HumanView } from "./human-view.ts";
import { reachLines, repeatedByRows, unitSections, workOf } from "./plan.ts";
import { labelLines } from "./removal-rows.ts";
import { paragraph } from "./text.ts";
import { plural, withoutPayload } from "./view.ts";

const adaptersText = (adapters: ReadonlyArray<string>) =>
  adapters.length === 0 ? "none" : adapters.join(", ");

/**
 * Shows `adapter enable`: the adapters it enables and, per adapter and target, the links it creates
 * on every target. A preview names its `--apply`; an application names `tack status --all`.
 */
export const adapterEnableView: HumanView<"adapter-enable"> = (envelope, payloads, style) =>
  Option.match(payloads.plan, {
    onNone: () => withoutPayload(envelope, undefined, style),
    onSome: (plan) => {
      // No adapter was named, so there is nothing to enable or to link.
      if (plan.adapters.length === 0)
        return frameView(envelope, style, {
          body: [
            paragraph(
              `Enabled adapters are already ${adaptersText(plan.enabledAdapters)}; nothing changed.`,
              { width: style.width },
            ),
          ],
          hints: [],
        });
      const applied = Option.getOrUndefined(payloads.applied);
      const resources = plan.sync.resources;
      const linked = applied?.sync.resources ?? undefined;
      const pending = (resources?.units ?? []).reduce((total, unit) => total + workOf(unit), 0);
      const made = (linked?.units.flatMap((unit) => unit.actions) ?? []).filter(
        (outcome) => outcome._tag === "applied",
      ).length;
      const enabling = plan.toEnable.length === 0 ? "" : adaptersText(plan.toEnable);
      const statement =
        applied === undefined
          ? [
              "Preview only: nothing was written.",
              ...(enabling === "" ? [] : [`Enables ${enabling}.`]),
              ...(pending === 0 ? [] : [`Plans ${plural(pending, "change")} on every target.`]),
            ]
          : [
              "Applied.",
              ...(enabling === "" ? [] : [`Enabled ${enabling}.`]),
              ...(made === 0 ? [] : [`Made ${plural(made, "change")}.`]),
            ];
      const enabledAfter = [...plan.enabledAdapters, ...plan.toEnable].toSorted();
      return frameView(
        {
          ...envelope,
          // The unit rows already show each conflict these diagnostics repeat.
          diagnostics: envelope.diagnostics.filter(({ code }) => !repeatedByRows.has(code)),
        },
        style,
        {
          scope: `adapter ${adaptersText(plan.adapters)}`,
          body: [
            paragraph(
              [
                ...statement,
                ...(statement.length === 1
                  ? [
                      `${adaptersText(plan.adapters)} ${plan.adapters.length === 1 ? "is" : "are"} already enabled and linked on every target.`,
                    ]
                  : []),
              ].join(" "),
              { width: style.width },
            ),
            [
              ...labelLines("Scope", "every project and the user target", style),
              ...labelLines(
                "Enabled adapters",
                applied !== undefined
                  ? `now ${adaptersText(applied.enabledAdapters)}`
                  : plan.toEnable.length === 0
                    ? `already ${adaptersText(plan.enabledAdapters)}`
                    : `${adaptersText(plan.enabledAdapters)} → ${adaptersText(enabledAfter)}`,
                style,
              ),
            ],
            ...(resources === null
              ? []
              : [...unitSections(resources, linked, style), reachLines(resources, style)]),
          ],
          hints:
            applied !== undefined
              ? [commandLine("status", "--all")]
              : plan.toEnable.length > 0 || pending > 0
                ? [commandLine("adapter-enable", ...plan.adapters, "--apply")]
                : [],
        },
      );
    },
  });
