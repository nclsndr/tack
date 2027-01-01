import { sharedHookSettingsPath } from "../../domain/adapters/adapter-layout.ts";
import type {
  SettingsEntryAction,
  SettingsFileApplication,
  SettingsFilePlan,
  SkippedHook,
} from "../../domain/settings-entries/plan-schema.ts";
import {
  actionResource,
  hookFolderKeptOut,
  sharedFileKeptOut,
  unreadableConflictOf,
} from "../../domain/settings-entries/planning.ts";
import { placedHandlerText } from "../../domain/settings-entries/settings-document.ts";
import { andList, orList } from "../../domain/word-lists.ts";
import { managedLinkTargetIdentity } from "../../domain/links/managed-link-schema.ts";
import { commandLine } from "../envelope/command-line.ts";
import type { Style } from "./style.ts";
import { cell, flow, wrapText } from "./text.ts";
import { plural } from "./view.ts";

/** What the views say of a shared hook file, which a team may commit. */
export const sharedHookFileNote =
  "Your team may commit this file: the hooks Tack writes there reach every teammate who commits it.";

/** How each entry action reads in a preview, and once applied. */
export const entryActionWords = {
  "entry-add": ["write", "wrote"],
  "entry-adopt": ["adopt", "adopted"],
  "entry-remove": ["remove", "removed"],
  "entry-replace": ["rewrite", "rewrote"],
  "entry-retire": ["forget", "forgot"],
} as const satisfies Record<SettingsEntryAction["_tag"], readonly [string, string]>;

/**
 * Whether applying wrote one settings file's plan: absent when nothing was applied yet, or when the
 * plan has nothing to write. Two targets may each have a plan for one file, so both name it.
 */
const fileApplied = (
  plan: SettingsFilePlan,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
) =>
  applied === undefined || plan.actions.length === 0
    ? undefined
    : applied.some(
        (file) =>
          file._tag === "applied" &&
          file.settingsPath === plan.settingsPath &&
          managedLinkTargetIdentity(file.target) === managedLinkTargetIdentity(plan.target),
      );

/** Whether a plan only reports the hooks Tack keeps out of a shared hook file, or leaves in it. */
const keepsOut = ({ actions, skipped, staying }: SettingsFilePlan) =>
  actions.length === 0 &&
  (staying !== undefined || skipped.some(({ sharedFile }) => sharedFile !== undefined));

/** Why the entries of a project's hook stay in a shared hook file that Tack may not change. */
export const stayingReason = (
  adapter: string,
  { sharedFile }: NonNullable<SettingsFilePlan["staying"]>,
) =>
  sharedFile === "user-file"
    ? "recorded for this project, and a sync of the user takes it out"
    : `no longer selected, but ${adapter} ${sharedFileKeptOut[sharedFile]}`;

/** The sync that takes out the entries a project left in the user's own hook file, when one has any. */
export const stayingHints = (plans: ReadonlyArray<SettingsFilePlan>): ReadonlyArray<string> =>
  plans.some(({ staying }) => staying?.sharedFile === "user-file")
    ? [commandLine("sync", "--user", "--apply")]
    : [];

/**
 * What a sync says when an unknown home folder kept a project's hooks from their files: an entry
 * written before still runs, and no longer follows its source. Absent when none was kept out so.
 */
export const undeliveredNote = (plans: ReadonlyArray<SettingsFilePlan>): string | undefined => {
  const adapters = new Set(
    plans.flatMap(({ adapter, skipped, staying }) =>
      [staying, ...skipped].some((kept) => kept?.sharedFile === "home-unknown") ? [adapter] : [],
    ),
  );
  return adapters.size === 0
    ? undefined
    : `Project hooks were not delivered to ${andList(adapters)}, because HOME is not set: those already written stay as they are. Set HOME, then sync again.`;
};

/** The actions a run plans, or once applied, those of the files it wrote. */
const standingActions = (
  plans: ReadonlyArray<SettingsFilePlan>,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
) => plans.filter((plan) => fileApplied(plan, applied) !== false).flatMap((plan) => plan.actions);

/** How many settings files applying left unwritten. */
const unwrittenCount = (applied: ReadonlyArray<SettingsFileApplication> | undefined) =>
  (applied ?? []).filter((file) => file._tag === "failed").length;

/**
 * The settings entries of a sync: the changes it plans, or once applied, the changes of the files
 * it wrote. Its conflicts and the files it could not write are what needs attention.
 */
export const settingsEntryCounts = (
  plans: ReadonlyArray<SettingsFilePlan>,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
) => ({
  pending: standingActions(plans, applied).length,
  attention:
    plans.reduce((total, plan) => total + plan.conflicts.length, 0) + unwrittenCount(applied),
});

/**
 * The hook entries of a cleanup as summary phrases: those it takes out of their settings files and
 * the records it only forgets, then the files it cannot read and, once applied, those it left
 * unwritten.
 */
export const hookRemovalSummary = (
  plans: ReadonlyArray<SettingsFilePlan>,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
): ReadonlyArray<string> => {
  const actions = standingActions(plans, applied);
  const phrase = (tag: SettingsEntryAction["_tag"], preview: string, done: string) => {
    const count = actions.filter((action) => action._tag === tag).length;
    return count === 0
      ? []
      : [
          `${plural(count, "hook entry", "hook entries")} ${applied === undefined ? preview : done}`,
        ];
  };
  const unreadable = plans.filter((plan) => unreadableConflictOf(plan) !== undefined).length;
  const unwritten = unwrittenCount(applied);
  return [
    ...phrase("entry-remove", "to remove", "removed"),
    ...phrase("entry-retire", "to forget", "forgotten"),
    ...(unreadable === 0 ? [] : [`${plural(unreadable, "settings file")} not readable`]),
    ...(unwritten === 0 ? [] : [`${plural(unwritten, "settings file")} not written`]),
  ];
};

/**
 * What a hook entry action says beyond its verb, in a preview or once `done`: why a record is
 * forgotten, each edited handler a removal leaves running, and each edited handler a rewrite
 * replaces, or writes beside as it cannot tell which handler was Tack's or as the handler does not
 * run Tack's command.
 */
const entryActionNotes = (action: SettingsEntryAction, done: boolean): ReadonlyArray<string> => {
  switch (action._tag) {
    case "entry-retire":
      return [action.reason];
    case "entry-replace":
      return [
        ...action.replaces.map(
          (placed) => `${done ? "replaced" : "replaces"} ${placedHandlerText(placed)}`,
        ),
        ...action.ambiguous.map(
          (placed) =>
            `${done ? "wrote beside: could not" : "writes beside: cannot"} tell which handler was ${placedHandlerText(placed)}`,
        ),
        ...action.beside.map(
          (placed) =>
            `${done ? "wrote beside" : "writes beside"} ${placedHandlerText(placed)}, which does not run Tack's command`,
        ),
      ];
    case "entry-remove":
      return action.left.map(
        (placed) =>
          `${done ? "left" : "leaves"} ${placedHandlerText(placed)}: changed outside Tack`,
      );
    case "entry-add":
    case "entry-adopt":
      return [];
    // Coverage skip: the exhaustive never guard cannot run for a well-typed action.
    /* v8 ignore next -- @preserve */
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
};

/**
 * Why a harness does not get a hook: what of it the harness does not run, its hook folder, or whose
 * file it would go to.
 */
export const skipReason = (adapter: string, skipped: SkippedHook) =>
  [
    ...(skipped.events.length === 0 ? [] : [`runs no ${orList(skipped.events)} hook`]),
    ...(skipped.handlerTypes.length === 0
      ? []
      : [`runs no ${orList(skipped.handlerTypes)} handler`]),
    ...(skipped.handlerKeys.length === 0
      ? []
      : [`runs no handler with ${orList(skipped.handlerKeys)}`]),
    ...(skipped.hookFolder === true ? [hookFolderKeptOut] : []),
    ...(skipped.sharedFile === undefined ? [] : [sharedFileKeptOut[skipped.sharedFile]]),
  ]
    .map((part) => `${adapter} ${part}`)
    .join("; ");

/**
 * The hook entries a sync writes into harness settings files: each file with an action, and under
 * it each hook it writes, rewrites, adopts or removes, then each selected hook the harness does not
 * get and each that stays where Tack may not change the file, with the reason. A file applying left unwritten says so, and keeps its actions
 * in the words of a preview. Conflicts are the sync's warnings.
 *
 * @param writes - Whether the view belongs to a command that writes the files, which notes each one
 * a team may commit.
 */
export const hookEntriesSection = (
  plans: ReadonlyArray<SettingsFilePlan>,
  applied: ReadonlyArray<SettingsFileApplication> | undefined,
  style: Style,
  writes = true,
): ReadonlyArray<ReadonlyArray<string>> => {
  const changed = plans.filter(
    (plan) => plan.actions.length + plan.skipped.length > 0 || plan.staying !== undefined,
  );
  const reasonRow = (verb: string, name: string, reason: string) =>
    flow(
      [cell(`${verb}  ${name}`), ...`· ${reason}`.split(" ").map((word) => cell(word, style.dim))],
      { width: style.width, indent: 4, hang: 10 },
    );
  return changed.length === 0
    ? []
    : [
        [
          style.bold("Hook entries"),
          ...changed.flatMap((plan) => {
            const written = fileApplied(plan, applied);
            const keptOut = keepsOut(plan);
            const { staying } = plan;
            return [
              ...flow(
                [
                  cell(style.path(plan.settingsPath)),
                  cell(`· ${plan.adapter}`, style.dim),
                  // The user's plan may have a block for the same file, so this one names its project.
                  ...(keptOut && plan.target._tag === "project-root"
                    ? [cell(`· project ${plan.target.projectName}`, style.dim)]
                    : []),
                  ...(written === false ? [cell("· not written", style.dim)] : []),
                ],
                { width: style.width, indent: 2, hang: 4 },
              ),
              ...(writes &&
              keptOut === false &&
              plan.settingsPath === sharedHookSettingsPath(plan.adapter, plan.target)
                ? wrapText(sharedHookFileNote, style.width - 4).map(
                    (line) => `    ${style.yellow(line)}`,
                  )
                : []),
              ...plan.actions.map((action) => {
                const notes = entryActionNotes(action, written === true)
                  .map((note) => ` · ${note}`)
                  .join("");
                return `    ${entryActionWords[action._tag][written === true ? 1 : 0]}  ${actionResource(action).name}${style.dim(notes)}`;
              }),
              ...plan.skipped.flatMap((skipped) =>
                reasonRow("skip", skipped.resource.name, skipReason(plan.adapter, skipped)),
              ),
              ...(staying === undefined
                ? []
                : staying.resources.flatMap(({ name }) =>
                    reasonRow("stays", name, stayingReason(plan.adapter, staying)),
                  )),
            ];
          }),
        ],
      ];
};
