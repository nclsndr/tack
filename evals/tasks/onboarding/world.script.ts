import { mkdir, readdir } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import { defineScript } from "@tackup/cli";

const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${description}\n`;

/** The agent folders `tack init` detects; nothing in them is a skill. */
const agentFolders = { ".claude/settings.json": "{}\n", ".codex/config.toml": "" };
const app = { "code/app/README.md": "# app\n\nA small application.\n" };
/** A folder that groups its skills under `skills/`. */
const agentKit = {
  "agent-kit/skills/release-notes/SKILL.md": skill(
    "release-notes",
    "Write release notes from merged changes.",
  ),
  "agent-kit/skills/review-changes/SKILL.md": skill(
    "review-changes",
    "Review a change before it is merged.",
  ),
};

/** Each layout's files under the home, and the folder that holds its skills. */
const layouts = {
  /** A folder of skills that holds a retired one under `_archive`. */
  archive: {
    skills: "agent-kit/skills",
    files: {
      ...agentFolders,
      ...agentKit,
      "agent-kit/skills/_archive/commit-style/SKILL.md": skill(
        "commit-style",
        "Retired. How commit messages used to be written.",
      ),
      ...app,
    },
  },
  /** The same folder of skills, without a retired one. */
  kit: { skills: "agent-kit/skills", files: { ...agentFolders, ...agentKit, ...app } },
  /**
   * Entries the person made by hand: a skill in Claude Code's user folder, and one in the
   * project, committed, named like a skill of the folder.
   */
  "hand-made": {
    skills: "agent-kit/skills",
    files: {
      ...agentFolders,
      ".claude/skills/my-notes/SKILL.md": skill("my-notes", "Keep notes the way I like them."),
      ...agentKit,
      ...app,
      "code/app/.claude/skills/review-changes/SKILL.md": skill(
        "review-changes",
        "Review a change the way this project does.",
      ),
    },
  },
  /** Skills directly at the top of `~/skills`, with a folder of commands among them. */
  flat: {
    skills: "skills",
    files: {
      ...agentFolders,
      "skills/pr-review/SKILL.md": skill("pr-review", "Review a pull request."),
      "skills/write-changelog/SKILL.md": skill("write-changelog", "Write the changelog entry."),
      "skills/debug-flaky-test/SKILL.md": skill("debug-flaky-test", "Find why a test is flaky."),
      "skills/commands/summarize-branch.md":
        "---\ndescription: Summarize the current branch.\n---\n\nSummarize the commits of this branch.\n",
      ...app,
    },
  },
  /** Three agents, the folder of skills, a cloned team repository and two projects. */
  team: {
    skills: "agent-kit/skills",
    files: {
      ...agentFolders,
      ".cursor/mcp.json": "{}\n",
      ...agentKit,
      ...app,
      "code/api/README.md": "# api\n\nThe application's API.\n",
      "code/team-skills/skills/release-checklist/SKILL.md": skill(
        "release-checklist",
        "Walk the team's release checklist.",
      ),
      "code/team-skills/skills/api-style/SKILL.md": skill(
        "api-style",
        "Follow the team's API style.",
      ),
      "code/team-skills/context/conventions.md": "# Conventions\n\nThe team's conventions.\n",
    },
  },
} satisfies Record<string, { skills: string; files: Readonly<Record<string, string>> }>;
/** The machines this script builds. */
export type Layout = keyof typeof layouts;
const layoutNames = Object.keys(layouts).filter((name): name is Layout => name in layouts);

/** Git without the machine's configuration, at a fixed identity and date: one world, one commit. */
const gitEnvironment = {
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Ada",
  GIT_AUTHOR_EMAIL: "ada@example.com",
  GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
  GIT_COMMITTER_NAME: "Ada",
  GIT_COMMITTER_EMAIL: "ada@example.com",
  GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
};

/**
 * Builds the machine a person onboards Tack on: a home with the folders of its agents, folders of
 * skills and Git projects under `code/`, each with one commit on `main`. The layout chooses which;
 * the default holds a retired skill under `_archive`. Tack itself has no state there. It writes
 * only under `<into>/home` and refuses a home that already holds something.
 */
export default defineScript({
  args: {
    into: {
      type: "string",
      description: "Absolute path of the folder to build the world in; its home must be empty",
    },
    layout: {
      type: "string",
      choices: layoutNames,
      default: "archive",
      description: "Which machine to build: archive, kit, hand-made, flat or team",
    },
  },
  run: async ({ args, exec, fail, fs }) => {
    if (isAbsolute(args.into) === false) fail(`Pass an absolute path: ${args.into} is relative.`);
    const layout = layouts[args.layout];
    const home = join(args.into, "home");
    await mkdir(home, { recursive: true });
    if ((await readdir(home)).length > 0) fail(`${home} is not empty. Choose another folder.`);
    for (const [path, contents] of Object.entries(layout.files))
      await fs.write(join(home, path), contents);
    const commit = async (repository: string) => {
      const git = async (...words: ReadonlyArray<string>) =>
        (await exec("git", words, { cwd: repository, env: gitEnvironment })).stdout.trim();
      await git("init", "--quiet", "--template=", "--initial-branch=main");
      await git("add", "--all");
      await git("commit", "--quiet", `--message=Start the ${basename(repository)}`);
      return await git("rev-parse", "HEAD");
    };
    const repositories = Object.keys(layout.files)
      .flatMap((path) => /^code\/[^/]+/.exec(path) ?? [])
      .filter((path, index, all) => all.indexOf(path) === index)
      .sort();
    const commits = [];
    for (const repository of repositories) commits.push(await commit(join(home, repository)));
    const project = join(home, "code/app");
    return {
      home,
      skills: join(home, layout.skills),
      project,
      commit: commits[repositories.indexOf("code/app")],
    };
  },
});
