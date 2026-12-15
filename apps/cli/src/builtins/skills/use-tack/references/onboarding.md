# Onboard a machine to Tack

Follow this when Tack was just installed or someone asks you to set it up. Do the steps in order, and skip a step whose outcome already holds. This part holds steps 1 and 2; each part ends with the command for the next.

## Mode

- Guided (default): a person reads your replies. Ask the questions marked Ask.
- Worker: only when your instructions say no person will answer (unattended, a worker or CI run), or the environment variable `CI` is set. Do not explain or ask; take answers from your instructions. Skip a step they do not answer and list it in your final report. Never guess a source folder or a project.

Depth, chosen after step 1:

- Quick: steps 1, 3, 5, 6, 6b and 7, for the folders and the project the person named.
- Full: every step, adding scope picks, more projects and team repositories.
- When the request names the folders and the project, start quick and say full is available. Otherwise ask in one line, such as: "Quick setup links ~/skills into this project. Full setup also covers which skills go everywhere, more projects, team repositories and Git. Which one?" Worker mode is always quick.

## Talking to a person (guided)

- Before each step, say in one plain sentence why it matters (each step gives the why) and what it changes on their machine.
- Use plain words: "a folder of skills", "links back to your files", "your agents". Name a Tack term only with its meaning beside it.
- Report a preview by its counts first ("8 links for Claude Code and Codex, 1 folder of yours left alone"), then what needs a decision: conflicts, hand-made entries, missing skills. Give the full list when asked.

## Approvals

- One yes per step that changes something: steps 1, 3, 4, 5, 6 and 6b.
- Before asking, show every preview of the step together, and name each command of the step that writes at once (`init`, `pick`).
- The person may answer "yes except X": drop X and apply the rest. When dropping X changes another command (an adapter flag, a pick), show that command and its new preview, and ask again.
- Never apply or run anything that was not shown in that step.
- Worker mode: your instructions are the approval. Apply only what they ask for.

## Always

- Never move, copy, rename or delete a skill, a source file or a hand-made entry. During setup, never run `tack state reset`, `--force`, `rm` or `mv` on the person's folders. Edit `.gitignore` only to add the lines of step 6.
- A hand-made entry (a file or folder in an agent harness's folder that Tack did not make) never stops setup: report it, leave it, continue.
- A `! partial` result means the command ran and one item needs attention: report the item and go on.

## 1. Machine

Why: Tack keeps a record of what it links, and gives your agents the skills to run Tack.

`tack init` writes at once and has no preview. Prefer `tack init --adapter ID`, one `--adapter`, an agent harness adapter, per agent harness the person uses (claude, cline, codex, copilot, cursor, gemini, opencode, pi); plain `tack init` enables the adapter of every harness whose folder it finds. Say what it does: it creates Tack's record in `~/.tack`, enables those adapters, links Tack's own skills into their harnesses and lists the hand-made entries it leaves alone. On yes (a request that says to run `tack init` is that yes), run it and report the adapters, the links and the hand-made entries. Keep that hand-made list for steps 3 and 7. To add or drop a harness later, use `tack adapter enable ID` or `tack adapter disable ID`, which preview every target. Then ask quick or full.

## 2. The model (full only)

Why: these terms explain every later question.

- A source is a folder you keep that holds skills, agents or hooks; its `tack.yaml` says what it holds.
- A project is a Git repository whose agent harnesses get links, in every worktree.
- User scope means every project on this machine; project scope, one repository.
- Tack writes links that point back to your files, previews each change, and removes only links it made. Hooks, programs an agent harness runs by itself, are the exception: Tack writes the ones you pick into the harness's settings file.

Next: run `tack guide onboarding-2` and follow it.
