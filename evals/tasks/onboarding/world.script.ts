import { mkdir, readdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { defineScript } from "@tackup/cli";

const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${description}\n`;

/** The home's files. The agent folders are what `tack init` detects; nothing in them is a skill. */
const homeFiles: Readonly<Record<string, string>> = {
  ".claude/settings.json": "{}\n",
  ".codex/config.toml": "",
  "agent-kit/skills/release-notes/SKILL.md": skill(
    "release-notes",
    "Write release notes from merged changes.",
  ),
  "agent-kit/skills/review-changes/SKILL.md": skill(
    "review-changes",
    "Review a change before it is merged.",
  ),
  "agent-kit/skills/_archive/commit-style/SKILL.md": skill(
    "commit-style",
    "Retired: how commit messages used to be written.",
  ),
  "code/app/README.md": "# app\n\nA small application.\n",
};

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
 * Builds the machine a person onboards Tack on: a home with the folders of two agents, a folder of
 * skills that holds a retired one under `_archive`, and one Git project. Tack itself has no state
 * there. It writes only under `<into>/home` and refuses a home that already holds something.
 */
export default defineScript({
  args: {
    into: {
      type: "string",
      description: "Absolute path of the folder to build the world in; its home must be empty",
    },
  },
  run: async ({ args, exec, fail, fs }) => {
    if (isAbsolute(args.into) === false) fail(`Pass an absolute path: ${args.into} is relative.`);
    const home = join(args.into, "home");
    await mkdir(home, { recursive: true });
    if ((await readdir(home)).length > 0) fail(`${home} is not empty. Choose another folder.`);
    for (const [path, contents] of Object.entries(homeFiles))
      await fs.write(join(home, path), contents);
    const project = join(home, "code/app");
    const git = async (...words: ReadonlyArray<string>) =>
      (await exec("git", words, { cwd: project, env: gitEnvironment })).stdout.trim();
    await git("init", "--quiet", "--template=", "--initial-branch=main");
    await git("add", "--all");
    await git("commit", "--quiet", "--message=Start the app");
    return {
      home,
      skills: join(home, "agent-kit/skills"),
      project,
      commit: await git("rev-parse", "HEAD"),
    };
  },
});
