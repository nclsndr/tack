import { builtinSourceIdOf } from "@tackup/definitions";
import { Option } from "effect";
import { commandLine } from "../envelope/command-line.ts";
import { frameView } from "./frame.ts";
import type { HumanView } from "./human-view.ts";
import { resultView } from "./inspection-support.ts";
import { cell, paragraph, table } from "./text.ts";

/** What this run finds of one extension's payload package, in words. */
const payloadText = (
  payload:
    | { readonly name: string; readonly state: "included" | "missing" }
    | { readonly name: string; readonly state: "installed"; readonly version: string },
) =>
  payload.state === "installed"
    ? `${payload.name} ${payload.version}`
    : `${payload.name} ${payload.state === "included" ? "included" : "not installed"}`;

/** Shows `tack extension`: every extension, whether it is on, and the package it needs. */
export const extensionListView = resultView<"extension-list">(
  ({ extensions }, _envelope, style) => {
    const enabled = extensions.filter((extension) => extension.enabled);
    const [off] = extensions.filter((extension) => extension.enabled === false);
    return {
      scope: `${enabled.length} of ${extensions.length} enabled`,
      body: [
        table(
          extensions.map((extension) => [
            cell(extension.enabled ? "on" : "off"),
            cell(extension.id),
            cell(
              [
                extension.summary,
                ...(extension.payloadPackage === undefined
                  ? []
                  : [payloadText(extension.payloadPackage)]),
              ].join(" · "),
            ),
          ]),
          { width: style.width },
        ),
      ],
      hints:
        off === undefined ? [commandLine("status")] : [commandLine("extension-enable", off.id)],
    };
  },
);

/** Shows what `tack extension enable` or `tack extension disable` changed. */
const extensionChangeView =
  <Tag extends "extension-enable" | "extension-disable">(): HumanView<Tag> =>
  (envelope, { applied }, style) => {
    if (Option.isNone(applied)) return undefined;
    const { extension, enabled, changed, unlinked = [] } = applied.value;
    const shipsSkills = builtinSourceIdOf(extension) !== undefined;
    const state = enabled ? "on" : "off";
    return frameView(envelope, style, {
      scope: `extension ${extension}`,
      body: [
        paragraph(
          changed
            ? `The ${extension} extension is now ${state} for this machine.`
            : `The ${extension} extension was already ${state}; nothing changed.`,
          { width: style.width },
        ),
        enabled
          ? undefined
          : paragraph(
              `${
                unlinked.length === 0
                  ? ""
                  : `Its built-in skills are unlinked (links removed: ${unlinked.length}). `
              }Its other links and its data stay; tack extension enable ${extension} uses them again.`,
              { width: style.width },
            ),
      ],
      // Turning on an extension that ships skills adds them to the catalog; a user sync links them.
      hints: [
        ...(enabled && changed && shipsSkills ? ["tack sync --user --apply"] : []),
        commandLine("extension-list"),
      ],
    });
  };

/** `tack extension enable`. */
export const extensionEnableView = extensionChangeView<"extension-enable">();

/** `tack extension disable`. */
export const extensionDisableView = extensionChangeView<"extension-disable">();
