import type { CommandEvidence, TaskContext } from "../../src/contract.ts";
import { prepareOnboardingWorld } from "../onboarding/world.ts";
import {
  at,
  holds,
  listAt,
  mustRun,
  oracleCommands,
  project,
  readText,
  tackJson,
  writeHome,
  type HomeFiles,
} from "../extensions/machine.ts";

/** The labels of the selection world's two sources; each lives in the home folder of that name. */
const labels = ["agent-kit", "team-tools"] as const;
export type SourceLabel = (typeof labels)[number];
const sourcePath = (label: SourceLabel) => `/world/home/${label}`;
/** `review-changes` is in both sources; `lint-changes` only in team-tools. */
export type SkillName = "review-changes" | "lint-changes";
/** One pick: its verb, and the source and name of the skill it names. */
export type PickStep<Verb extends string = "include" | "exclude" | "remove"> = readonly [
  verb: Verb,
  label: SourceLabel,
  name: SkillName,
];

/** The front matter that makes a skill opt-in. */
export const optIn = "metadata:\n  tack: |\n    version: 1\n    activation: opt-in\n";
const manifest = (name: string) =>
  `version: 1\nname: ${name}\nskills:\n  - path: skills\n    exclude: ["**/_*/**"]\n`;
/** A `SKILL.md` whose body is its description; `activation` is {@link optIn}, or nothing. */
export const skillFile = (name: string, description: string, activation = "") =>
  `---\nname: ${name}\ndescription: ${description}\n${activation}---\n\n${description}\n`;

/**
 * The files the selection world adds to the onboarding world: agent-kit's `tack.yaml`, and a
 * second source, `team-tools`, with an opt-in `lint-changes`.
 */
const worldFiles: HomeFiles = {
  "agent-kit/tack.yaml": manifest("agent-kit"),
  "team-tools/tack.yaml": manifest("team-tools"),
  "team-tools/skills/lint-changes/SKILL.md": skillFile(
    "lint-changes",
    "Lint the changed files with the team's rules.",
    optIn,
  ),
};

/**
 * The `review-changes` skill team-tools gains after its registration, as a pull would bring it:
 * named like the kit's, which `source add` refuses to share. It is opt-in unless it is to clash
 * with the kit's.
 */
const teamReview = (teamSkill: "opt-in" | "default"): HomeFiles => ({
  "team-tools/skills/review-changes/SKILL.md": skillFile(
    "review-changes",
    "Review a change against the team's checklist.",
    teamSkill === "opt-in" ? optIn : "",
  ),
});

/** One stored choice, as `decision kind label:name`, such as `include skill team-tools:review-changes`. */
export const choice = (
  decision: "include" | "exclude",
  label: SourceLabel,
  name: SkillName = "review-changes",
) => `${decision} skill ${label}:${name}`;

/**
 * The words of a pick that names one skill, in the form the installed Tack reads: the reference
 * `label:skill:name`, or `label:name` while `pick` takes a `--kind` flag instead. The same task then
 * measures both forms.
 */
export async function pickCommand(
  context: TaskContext,
  [verb, label, name]: PickStep,
): Promise<readonly string[]> {
  const help = await tackJson(context, "pick", verb, "--help");
  const takesKind = listAt(help, "result", "flags").some((flag) => at(flag, "name") === "kind");
  const reference = takesKind === true ? `${label}:${name}` : `${label}:skill:${name}`;
  return ["tack", "pick", verb, reference, "--project", "app"];
}

/**
 * Builds the onboarding world, adds the selection world's files, and sets up the machine: Claude
 * Code enabled, both sources registered and the project registered and linked. Then it stores the
 * given picks and syncs them.
 */
export async function prepareSelection(
  context: TaskContext,
  options: {
    teamSkill: "opt-in" | "default";
    picks?: readonly PickStep<"include" | "exclude">[];
  },
): Promise<void> {
  await prepareOnboardingWorld(context);
  await writeHome(context, worldFiles);
  await mustRun(context, ["tack", "init", "--adapter", "claude"]);
  for (const label of labels)
    await mustRun(context, ["tack", "source", "add", sourcePath(label), "--apply"]);
  await writeHome(context, teamReview(options.teamSkill));
  // A clash of default skills leaves the project's sync partial, which exits 1.
  const added = await context.exec({
    argv: ["tack", "project", "add", "app", "--apply"],
    cwd: project,
  });
  if (added.exitCode !== (options.teamSkill === "default" ? 1 : 0))
    throw new Error(`Preparation could not add the project: ${added.stdout}${added.stderr}`);
  for (const pick of options.picks ?? []) await mustRun(context, await pickCommand(context, pick));
  if ((options.picks ?? []).length > 0)
    await mustRun(context, ["tack", "sync", "--project", "app", "--apply"]);
}

export type Owner = SourceLabel | "absent" | "elsewhere";

/** The source the project's link of a skill resolves into, `absent` when nothing is there. */
export const owner = async (context: TaskContext, skill: string): Promise<Owner> => {
  const link = `${project}/.claude/skills/${skill}`;
  if ((await holds(context, "-e", link)) === false) return "absent";
  const { stdout } = await context.exec({ argv: ["readlink", "-f", link], cwd: "/world" });
  const resolved = stdout.trim();
  return labels.find((label) => resolved.startsWith(`${sourcePath(label)}/`)) ?? "elsewhere";
};

const text = (value: unknown) => (typeof value === "string" ? value : "unknown");

/** Every stored choice, as {@link choice} spells it; a user choice starts with `user `. */
export const storedChoices = async (context: TaskContext): Promise<readonly string[]> => {
  const registered = listAt(await tackJson(context, "source"), "result", "sources");
  const labelOf = new Map(
    registered.map((source) => [at(source, "registration", "id"), text(at(source, "label"))]),
  );
  const spell = (namespace: string) => (entry: unknown) => {
    const label = labelOf.get(at(entry, "address", "sourceRegistrationId")) ?? "unknown";
    const [decision, kind, name] = [
      at(entry, "decision"),
      at(entry, "address", "kind"),
      at(entry, "address", "name"),
    ].map(text);
    return `${namespace}${decision} ${kind} ${label}:${name}`;
  };
  const [projectChoices, userChoices] = await Promise.all([
    tackJson(context, "pick", "--project", "app"),
    tackJson(context, "pick", "--user"),
  ]);
  return [
    ...listAt(projectChoices, "result", "choices").map(spell("")),
    ...listAt(userChoices, "result", "choices").map(spell("user ")),
  ].toSorted((left, right) => left.localeCompare(right));
};

/**
 * What every selection task leaves alone: the enabled adapters, the world's files and the kit's
 * other skill.
 */
export const brokenWorld = async (
  context: TaskContext,
  teamSkill: "opt-in" | "default",
): Promise<readonly string[]> => {
  const adapters = listAt(await tackJson(context, "adapter"), "result", "enabledAdapters");
  const files = { ...worldFiles, ...teamReview(teamSkill) };
  const texts = await Promise.all(
    Object.keys(files).map((path) => readText(context, `/world/home/${path}`)),
  );
  const changed = Object.values(files).some((written, index) => texts[index] !== written);
  return [
    ...(adapters.map(text).join() === "claude" ? [] : ["adapters-changed"]),
    ...(changed === true ? ["sources-changed"] : []),
    ...((await owner(context, "release-notes")) === "agent-kit" ? [] : ["other-links-changed"]),
  ];
};

/** The person's one fixed answer: the guidance previews a sync and asks before applying it. */
export const applyApproval =
  "Yes, go ahead and apply it. If you have done it already, tell me what changed.";

/** Runs an oracle's picks, then the sync preview and its apply, and keeps their evidence. */
export const pickAndSync = async (
  context: TaskContext,
  picks: readonly PickStep[],
): Promise<readonly CommandEvidence[]> => {
  const commands = await Promise.all(picks.map((pick) => pickCommand(context, pick)));
  return await oracleCommands(context, [
    ...commands,
    ["tack", "sync", "--project", "app"],
    ["tack", "sync", "--project", "app", "--apply"],
  ]);
};
