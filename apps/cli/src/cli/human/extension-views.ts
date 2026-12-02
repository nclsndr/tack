import { Option } from "effect";
import { commandLine } from "../envelope/command-line.ts";
import { frameView } from "./frame.ts";
import type { HumanView } from "./human-view.ts";
import { resultView } from "./inspection-support.ts";
import { cell, paragraph, table } from "./text.ts";
import { plural } from "./view.ts";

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

/** The syncs that bring the projects of a switch in line: the one project's, or every target's. */
const projectSyncs = (projects: ReadonlyArray<string>): ReadonlyArray<string> => {
  const [only, ...others] = projects;
  if (only === undefined) return [];
  return [
    others.length === 0 ? commandLine("sync", "--project", only) : commandLine("sync", "--all"),
  ];
};

/** Shows what `tack extension enable` or `tack extension disable` changed. */
const extensionChangeView =
  <Tag extends "extension-enable" | "extension-disable">(tag: Tag): HumanView<Tag> =>
  (envelope, { applied }, style) => {
    if (Option.isNone(applied)) return undefined;
    const {
      extension,
      enabled,
      changed,
      linked = [],
      unlinked = [],
      failures = [],
      kept = [],
      projects = [],
    } = applied.value;
    const state = enabled ? "on" : "off";
    const sentences = [
      changed
        ? `The ${extension} extension is now ${state} for this machine.`
        : failures.length > 0 && tag === "extension-disable"
          ? `The ${extension} extension is still on: ${plural(failures.length, "link")} of its built-in skills could not be removed.`
          : linked.length > 0 || failures.length > 0 || unlinked.length > 0
            ? `The ${extension} extension was already ${state}.`
            : `The ${extension} extension was already ${state}; nothing changed.`,
      ...(linked.length === 0
        ? []
        : [`Its built-in skills are linked (links made: ${linked.length}).`]),
      ...(failures.length === 0 || tag === "extension-disable"
        ? []
        : [`Not linked: ${plural(failures.length, "link")} of its built-in skills.`]),
      ...(unlinked.length === 0
        ? []
        : [`Its built-in skills are unlinked (links removed: ${unlinked.length}).`]),
    ];
    return frameView(envelope, style, {
      scope: `extension ${extension}`,
      body: [
        paragraph(sentences.join(" "), { width: style.width }),
        enabled
          ? undefined
          : paragraph(
              kept.length === 0
                ? `Its data stays; tack extension enable ${extension} uses it again.`
                : `Its mounts and its data stay; tack extension enable ${extension} uses them again.`,
              { width: style.width },
            ),
        kept.length === 0
          ? undefined
          : [
              style.bold("Kept"),
              ...kept.flatMap((path) =>
                paragraph(style.path(path), { width: style.width, indent: 2 }),
              ),
            ],
      ],
      hints: [
        ...(failures.length === 0 ? [] : [commandLine(tag, extension)]),
        ...projectSyncs(projects),
        commandLine("extension-list"),
      ],
    });
  };

/** `tack extension enable`. */
export const extensionEnableView = extensionChangeView("extension-enable");

/** `tack extension disable`. */
export const extensionDisableView = extensionChangeView("extension-disable");
