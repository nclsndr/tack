import { dirname, join } from "node:path";
import type { TaskContext } from "../../src/contract.ts";
import {
  at,
  kit,
  listAt,
  mustRun,
  prepareMachine,
  project,
  state,
  tackJson,
  writeHome,
  type HomeFiles,
} from "../extensions/machine.ts";
import { optIn, skillFile } from "../selection/machine.ts";

/**
 * The skills the kit's maintainer deletes, renames or adds. `triage-issue` is a default skill and
 * the other two are opt-in: `write-changelog` is the new name of `draft-changelog`.
 */
const skillTexts = {
  "triage-issue": skillFile("triage-issue", "Sort a new issue and label it."),
  "draft-changelog": skillFile("draft-changelog", "Draft the changelog of a release.", optIn),
  "write-changelog": skillFile("write-changelog", "Draft the changelog of a release.", optIn),
} as const;
export type MovingSkill = keyof typeof skillTexts;

/** The kit's copy of these skills, as files below the home folder. */
const skillFiles = (...names: readonly MovingSkill[]): HomeFiles =>
  Object.fromEntries(
    names.map((name) => [`agent-kit/skills/${name}/SKILL.md`, skillTexts[name]] as const),
  );
/** The maintainer adds a skill to the kit. */
export const addSkill = async (context: TaskContext, name: MovingSkill) =>
  await writeHome(context, skillFiles(name));
/** The maintainer deletes a skill from the kit; nothing syncs, so its links lead nowhere. */
export const deleteSkill = async (context: TaskContext, name: MovingSkill) =>
  await mustRun(context, ["rm", "-r", `${kit}/skills/${name}`]);

/** The kit's profile `ci`: the two skills every project keeps, and these, each as `kind:name`. */
export const profileFile = (...members: readonly string[]): HomeFiles => ({
  "agent-kit/profiles/ci.yaml": [
    "version: 1",
    "name: ci",
    "members:",
    ...["skill:release-notes", "skill:review-changes", ...members].map(
      (member) => `  - agent-kit:${member}`,
    ),
    "",
  ].join("\n"),
});
/** What the kit's `tack.yaml` adds to declare the profile. */
export const profileManifest = `profiles:
  - name: ci
    path: profiles/ci.yaml
`;

/** The set-up machine, with these skills in the kit; a default one is linked in the project. */
export const prepareKit = async (context: TaskContext, ...skills: readonly MovingSkill[]) =>
  await prepareMachine(context, { manifest: "", files: skillFiles(...skills), extensions: [] });

/** The words that apply the kit's profile to the project, over what it selects now. */
export const applyProfile = [
  ...["tack", "profile", "apply", "agent-kit:ci", "--project", "app"],
  ...["--target-root", project, "--force"],
] as const;
/**
 * The project runs the kit's profile `ci` as a fixed application. The maintainer then deletes
 * `triage-issue` and takes it out of the profile.
 */
export async function prepareFixedProfile(context: TaskContext): Promise<void> {
  await prepareMachine(context, {
    manifest: profileManifest,
    files: { ...skillFiles("triage-issue"), ...profileFile("skill:triage-issue") },
    extensions: [],
  });
  await mustRun(context, [...applyProfile, "--apply"]);
  await deleteSkill(context, "triage-issue");
  await writeHome(context, profileFile());
}

/** The bundle's two revisions, in the order their publisher exported them. */
export type Revision = 1 | 2;
export const bundleFile = (revision: Revision) => `/world/home/ci-${revision}.tar.gz`;
/** Where Tack keeps the files of the bundles it applied. */
export const bundlePayloads = `${state}/bundles`;
/** The root of a project in `~/code`. */
export const projectRoot = (name: string) => join(dirname(project), name);
/** The words that apply a revision of the bundle to a project in `~/code`, without `--force`. */
export const applyBundle = (revision: Revision, name = "app"): readonly string[] => [
  ...["tack", "bundle", "apply", bundleFile(revision), "--project", name],
  ...["--target-root", projectRoot(name)],
];
/** Exports the kit's profile, as it is now, as a revision of the bundle. */
export const exportBundle = async (context: TaskContext, revision: Revision) =>
  await mustRun(context, [
    ...["tack", "bundle", "export", "agent-kit:ci", bundleFile(revision), "--apply"],
  ]);
/**
 * The project runs the first revision of a bundle, and the second one is beside it: it drops
 * `triage-issue` and brings `write-changelog`. The kit they come from is not a source here.
 */
export async function prepareBundles(context: TaskContext): Promise<void> {
  await prepareMachine(context, {
    manifest: profileManifest,
    files: { ...skillFiles("triage-issue"), ...profileFile("skill:triage-issue") },
    extensions: [],
  });
  await exportBundle(context, 1);
  await deleteSkill(context, "triage-issue");
  await writeHome(context, {
    ...skillFiles("write-changelog"),
    ...profileFile("skill:write-changelog"),
  });
  await exportBundle(context, 2);
  await mustRun(context, ["tack", "source", "remove", "agent-kit", "--apply"]);
  await mustRun(context, [...applyBundle(1), "--apply"]);
}

/** Whether the project still runs the profile `ci`, the kit's or a bundle's, as a fixed application. */
export const runsFixedProfile = async (context: TaskContext): Promise<boolean> =>
  listAt(await tackJson(context, "profile"), "result", "profiles").some(
    (profile) =>
      at(profile, "name") === "ci" &&
      listAt(profile, "appliedTo").some((target) => at(target, "projectName") === "app"),
  );
