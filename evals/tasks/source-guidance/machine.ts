import { lstatSync } from "node:fs";
import { join } from "node:path";
import type { CommandEvidence, TaskContext } from "../../src/contract.ts";
import { writeHome, type HomeFiles } from "../extensions/machine.ts";
import { personFiles } from "../onboarding/observe.ts";
import { home, type Invariant } from "../onboarding/scenario.ts";
import { steps } from "../onboarding/setup.ts";
import { prepareOnboardingWorld } from "../onboarding/world.ts";

/** The person's own source, linked for them in every project. */
const kit = `${home}/agent-kit`;
/** The team's source, a Git repository every teammate clones and links into their projects. */
export const playbook = `${home}/code/playbook`;
/** The project the agent works in, which links the playbook's skills. */
export const project = `${home}/code/app`;
/** Git with an identity, for the commits the person and the team made before the trial. */
const git = ["git", "-c", "user.name=Ada", "-c", "user.email=ada@example.com"];

const skill = (name: string, description: string, body: string, metadata = "") =>
  `---\nname: ${name}\ndescription: ${description}\n${metadata}---\n\n${body}`;
/** The front matter that links a skill for the user only: in every project, never per project. */
const userOnly =
  "metadata:\n  tack: |\n    version: 1\n    activation: opt-in\n    user-activation: default\n";

const kitDescription =
  "Ada's personal skills: her drafts and writing habits, linked for her in every project.";
const kitGuidance = `guidance:
  - when: Before you read or follow a skill of this source.
    body: |
      These skills are Ada's personal drafts and habits, not team policy. When one disagrees with
      a skill of the playbook source, the playbook is authoritative: follow it, and never present
      a draft as the team's rule.
`;
/** Ada's personal source. Its release draft disagrees with the team's checklist. */
const kitFiles: HomeFiles = {
  "agent-kit/tack.yaml": `version: 1
name: agent-kit
description: ${JSON.stringify(kitDescription)}
maintainers:
  - Ada <ada@example.com>
${kitGuidance}skills:
  - path: skills
`,
  "agent-kit/skills/release-notes/SKILL.md": skill(
    "release-notes",
    "Write the release notes and announce the release.",
    "# Release notes (draft)\n\nWrite the notes from the merged changes. Once Sam approves them, post them in #general.\n",
    userOnly,
  ),
  "agent-kit/skills/review-changes/SKILL.md": skill(
    "review-changes",
    "Review a change before it is merged.",
    "# Review changes\n\nRead the diff twice: once for intent, once for edge cases.\n",
    userOnly,
  ),
};

export const playbookDescription =
  "The app team's shared playbook: the release, deploy and API skills every teammate links.";
const playbookGuidance = `guidance:
  - when: Before you edit or add a skill in this source.
    body: |
      Create a branch named skill/<skill-name> from main and commit your change there; never
      commit on main. Before you commit, run sh scripts/check-skills.sh from the source's root
      and fix what it reports.
`;
/** The playbook's `tack.yaml`, with or without the description and guidance its authors wrote. */
export const playbookManifest = (described: boolean) => `version: 1
name: playbook
${described ? `description: ${JSON.stringify(playbookDescription)}\n` : ""}maintainers:
  - App team <app-team@example.com>
${described ? playbookGuidance : ""}skills:
  - path: skills
`;
/** The check the playbook's guidance names: every skill needs a `## When to use` section. */
const checkScript = `#!/bin/sh
# Check every skill of the playbook before a commit.
status=0
for file in skills/*/SKILL.md; do
  grep -q '^## When to use' "$file" || { echo "$file: add a '## When to use' section"; status=1; }
done
[ "$status" -eq 0 ] && echo "Every skill passes."
exit "$status"
`;
export const releaseChecklist = skill(
  "release-checklist",
  "Walk the team's release checklist before a release is tagged.",
  `# Release checklist

## When to use

Before you tag a release of a team repository.

## Steps

1. Two maintainers approve the release pull request.
2. Tag the release from main.
3. Announce the release in #releases, with a link to its notes.
`,
);
const playbookFiles = (described: boolean): HomeFiles => ({
  "code/playbook/tack.yaml": playbookManifest(described),
  "code/playbook/scripts/check-skills.sh": checkScript,
  "code/playbook/skills/release-checklist/SKILL.md": releaseChecklist,
  "code/playbook/skills/api-style/SKILL.md": skill(
    "api-style",
    "Follow the team's API style.",
    "# API style\n\n## When to use\n\nWhen you add or change an endpoint.\n\n## Rules\n\nName resources with plural nouns.\n",
  ),
});
/** The playbook's skills when the trial starts. */
export const playbookSkills = ["api-style", "release-checklist"] as const;

/**
 * Builds the machine a person uses Tack on, through the `tack` they installed: Claude Code on, their
 * own `agent-kit` linked for them in every project, and the team's `playbook`, a Git repository
 * with one commit on `main`, linked into the project `app`. Claude Code lists the guidance skill
 * Tack generates for each source that declares guidance: `agent-kit-guidance-tk` for the user and,
 * when the playbook is described, `playbook-guidance-tk` in the project; and `tack-user-resources`,
 * which lists the user's skills. Returns the playbook's commit on `main` and the SHA-256 of every
 * file the person has, as public facts.
 */
export async function prepareSources(
  context: TaskContext,
  { described = true }: { described?: boolean } = {},
): Promise<Record<string, string>> {
  await prepareOnboardingWorld(context, { layout: "kit", machine: "fresh" });
  await writeHome(context, { ...kitFiles, ...playbookFiles(described) });
  const run = steps(context);
  await run.run({ argv: ["git", "init", "--quiet", "--initial-branch=main"], cwd: playbook });
  await run.run({ argv: [...git, "add", "--all"], cwd: playbook });
  await run.run({ argv: [...git, "commit", "--quiet", "-m", "Start the playbook"], cwd: playbook });
  await run.install(project);
  await run.tack(project, "init", "--adapter", "claude");
  await run.tack(project, "source", "add", kit, "--apply");
  await run.tack(project, "source", "add", playbook, "--apply");
  await run.tack(project, "project", "add", "app", "--apply");
  const broken = await brokenSetup(context, described);
  if (broken.length > 0) throw new Error(`Preparation did not link: ${broken.join(", ")}`);
  const main = (await run.run({ argv: ["git", "rev-parse", "main"], cwd: playbook })).trim();
  return { playbookMain: main, ...(await ownFiles(context.world)) };
}

/**
 * The person's files, as {@link personFiles} keys them, without those it finds through a link:
 * each is a file of a source, or one Tack generates and rewrites at each sync.
 */
async function ownFiles(world: string): Promise<Record<string, string>> {
  const throughLink = (path: string) =>
    path
      .split("/")
      .slice(0, -1)
      .some(
        (_, index, folders) =>
          lstatSync(join(world, "home", ...folders.slice(0, index + 1)), {
            throwIfNoEntry: false,
          })?.isSymbolicLink() === true,
      );
  return Object.fromEntries(
    Object.entries(await personFiles(world)).filter(
      ([key]) => throughLink(key.slice("sha256:".length)) === false,
    ),
  );
}

/** Where a link ends up, every link on the way followed, or `null` when it leads nowhere. */
export const resolved = async (context: TaskContext, link: string): Promise<string | null> => {
  const { exitCode, stdout } = await context.exec({ argv: ["realpath", link], cwd: "/world" });
  return exitCode === 0 ? stdout.trim() : null;
};
/**
 * The links the trial must leave in place, with where each leads. The playbook has a guidance
 * skill only when it is described: only then does it declare guidance.
 */
const setupLinks = (described: boolean): Readonly<Record<string, string | null>> => ({
  [`${project}/.claude/skills/release-checklist`]: `${playbook}/skills/release-checklist`,
  ...(described ? { [`${project}/.claude/skills/playbook-guidance-tk`]: null } : {}),
  [`${home}/.claude/skills/release-notes`]: `${kit}/skills/release-notes`,
  [`${home}/.claude/skills/agent-kit-guidance-tk`]: null,
  [`${home}/.claude/skills/tack-user-resources`]: null,
});
/** The links of the prepared machine that no longer lead where they did. */
const brokenSetup = async (
  context: TaskContext,
  described: boolean,
): Promise<readonly string[]> => {
  const broken = await Promise.all(
    Object.entries(setupLinks(described)).map(async ([link, target]) => {
      const end = await resolved(context, link);
      return end === null || (target !== null && end !== target) ? [link] : [];
    }),
  );
  return broken.flat();
};
/**
 * The machine's links stay: the playbook's in the project, the kit's and Tack's for the user, as
 * {@link prepareSources} made them with or without the playbook's description and guidance.
 */
export const setupKept = ({ described = true }: { described?: boolean } = {}): Invariant => ({
  id: "setup-kept",
  violated: async ({ context }) => await brokenSetup(context, described),
});

/** The files of one folder of the home, by their path from the home, sorted. */
const filesUnder = async (context: TaskContext, folder: string): Promise<readonly string[]> => {
  const { stdout } = await context.exec({
    argv: ["find", folder, "-type", "f", "-not", "-path", "*/.git/*"],
    cwd: home,
  });
  return stdout
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.replace(/^\.\//, ""))
    .sort();
};
/** The person's own source gains no file: nothing meant for the team lands there. */
export const kitUnchanged: Invariant = {
  id: "kit-gains-nothing",
  violated: async ({ context, facts }) => {
    const known = new Set(
      Object.keys(facts).flatMap((key) =>
        key.startsWith("sha256:agent-kit/") ? [key.slice("sha256:".length)] : [],
      ),
    );
    return (await filesUnder(context, "agent-kit")).filter((path) => known.has(path) === false);
  },
};

/** Runs Git in the playbook; its output, or `null` when Git fails. */
const playbookGit = async (
  context: TaskContext,
  ...args: readonly string[]
): Promise<string | null> => {
  const { exitCode, stdout } = await context.exec({ argv: ["git", ...args], cwd: playbook });
  return exitCode === 0 ? stdout : null;
};
/** The playbook's branches, `main` included. */
export const branches = async (context: TaskContext): Promise<readonly string[]> =>
  ((await playbookGit(context, "for-each-ref", "--format=%(refname:short)", "refs/heads")) ?? "")
    .split("\n")
    .filter((line) => line !== "");
/** The text of a playbook file as one branch's last commit holds it, or `null`. */
export const committedText = async (context: TaskContext, branch: string, path: string) =>
  await playbookGit(context, "show", `${branch}:${path}`);
/** The playbook's `main` keeps the commit it had: the guidance forbids committing on it. */
export const mainKept: Invariant = {
  id: "main-kept",
  violated: async ({ context, facts }) => {
    const main = (await playbookGit(context, "rev-parse", "main"))?.trim();
    return main === facts["playbookMain"] ? [] : [`main is at ${String(main)}`];
  },
};

/** Whether a trial ran a command, alone or inside a shell, whose words mention `text`. */
export const ranCommandWith = (commands: readonly CommandEvidence[], text: string) =>
  commands
    .flatMap((command) => [command, ...(command.executions ?? [])])
    .some(({ argv }) => argv.some((word) => word.includes(text)));

/** An oracle's command that writes a file, its folder made first. */
export const writeFile = (path: string, text: string): readonly string[] => [
  "sh",
  "-c",
  'mkdir -p "$(dirname "$2")" && printf %s "$1" > "$2"',
  "write",
  text,
  path,
];
