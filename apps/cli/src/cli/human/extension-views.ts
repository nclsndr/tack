import { Option } from "effect";
import type { ExtensionChangeSchema } from "../../features/extensions/extensions.ts";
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

/** Shows `tack extension`: every extension, whether it is on, what it needs and what it brings. */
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
        ...extensions.map((extension) => [
          style.bold(extension.title),
          ...table(
            [
              [
                cell("needed by"),
                cell(
                  extension.sources.length === 0
                    ? "no registered source"
                    : extension.sources.join(", "),
                ),
              ],
              [cell("commands"), cell(extension.commands.join(", "))],
              [cell("skills"), cell(extension.skills.join(", "))],
            ],
            { width: style.width },
          ),
        ]),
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

/** The extensions of a switch as a sentence's subject: `The docs extension`, or both. */
const subjectOf = (extensions: ReadonlyArray<string>) => ({
  named: `The ${extensions.join(" and ")} ${extensions.length === 1 ? "extension" : "extensions"}`,
  is: extensions.length === 1 ? "is" : "are",
  was: extensions.length === 1 ? "was" : "were",
  its: extensions.length === 1 ? "Its" : "Their",
});

/** What a switch did or left, in one sentence. */
const changeSentence = (
  tag: "extension-enable" | "extension-disable",
  {
    extensions,
    changed,
    linked = [],
    unlinked = [],
    failures = [],
  }: typeof ExtensionChangeSchema.Type,
) => {
  const state = tag === "extension-enable" ? "on" : "off";
  if (changed.length > 0) {
    const { named, is } = subjectOf(changed);
    return `${named} ${is} now ${state} for this machine.`;
  }
  const { named, is, was } = subjectOf(extensions);
  if (tag === "extension-disable" && failures.length > 0)
    return `${named} ${is} still on: ${plural(failures.length, "link")} of the built-in skills could not be removed.`;
  return linked.length + failures.length + unlinked.length > 0
    ? `${named} ${was} already ${state}.`
    : `${named} ${was} already ${state}; nothing changed.`;
};

/** Shows what `tack extension enable` or `tack extension disable` changed. */
const extensionChangeView =
  <Tag extends "extension-enable" | "extension-disable">(tag: Tag): HumanView<Tag> =>
  (envelope, { applied }, style) => {
    if (Option.isNone(applied)) return undefined;
    const change: typeof ExtensionChangeSchema.Type = applied.value;
    const {
      extensions,
      enabledExtensions,
      linked = [],
      unlinked = [],
      failures = [],
      kept = [],
      projects = [],
      guidanceLeft = [],
    } = change;
    const { its } = subjectOf(extensions);
    const isOff = extensions.every((id) => enabledExtensions.includes(id) === false);
    const enable = commandLine("extension-enable", ...extensions);
    const sentences = [
      changeSentence(tag, change),
      ...(linked.length === 0
        ? []
        : [`${its} built-in skills are linked (links made: ${linked.length}).`]),
      ...(failures.length === 0 || tag === "extension-disable"
        ? []
        : [`Not linked: ${plural(failures.length, "link")} of the built-in skills.`]),
      ...(unlinked.length === 0
        ? []
        : [`${its} built-in skills are unlinked (links removed: ${unlinked.length}).`]),
    ];
    return frameView(envelope, style, {
      scope: `extension ${extensions.join(", ")}`,
      body: [
        paragraph(sentences.join(" "), { width: style.width }),
        isOff
          ? paragraph(
              kept.length === 0
                ? `${its} data stays; ${enable} uses it again.`
                : `${its} mounts and data stay; ${enable} uses them again.`,
              { width: style.width },
            )
          : undefined,
        kept.length === 0
          ? undefined
          : [
              style.bold("Kept"),
              ...kept.flatMap((path) =>
                paragraph(style.path(path), { width: style.width, indent: 2 }),
              ),
            ],
        // The guidance links a project keeps until the sync the hints name.
        guidanceLeft.length === 0
          ? undefined
          : [
              style.bold("Linked until the project's sync"),
              ...guidanceLeft.flatMap(({ project, skills, links }) =>
                paragraph(`${project}: ${skills.join(", ")} (${plural(links, "link")})`, {
                  width: style.width,
                  indent: 2,
                }),
              ),
            ],
      ],
      hints: [
        ...(failures.length === 0 ? [] : [commandLine(tag, ...extensions)]),
        ...projectSyncs(projects),
        commandLine("extension-list"),
      ],
    });
  };

/** `tack extension enable`. */
export const extensionEnableView = extensionChangeView("extension-enable");

/** `tack extension disable`. */
export const extensionDisableView = extensionChangeView("extension-disable");
