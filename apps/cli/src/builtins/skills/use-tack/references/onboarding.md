# Onboard a machine to Tack

Follow this when Tack was just installed or someone asks you to set it up. Do the steps in order. Skip a step whose outcome already holds: `tack init` and `tack status` show what holds. The guide has three parts, and each ends with the command for the next: steps 1 and 2 here.

## Mode

Who reads your replies:

- Guided (default): a person reads them. Ask the questions marked Ask.
- Worker: only when your instructions say no person will answer (unattended, non-interactive, a worker or CI run), or the environment variable `CI` is set. Do not explain or ask. Take answers from your instructions. When a step needs an answer they do not give, skip that step and list it in your final report. Never guess a source folder or a project.

Depth, chosen after step 1:

- Quick: steps 1, 3, 5, 6, 6b and 7, for the folders and the project the person named.
- Full: every step, including the model, scope picks, more projects and team repositories.
- Start quick when the request already names the folders and the project, and say full is available. Otherwise offer both in one line, such as: "Quick setup links ~/skills into this project in a few commands. Full setup also covers which skills go everywhere, more projects, team repositories and Git. Which one?" Worker mode is always quick.

## Talking to a person (guided)

- Before each step, say in one plain sentence why it matters to them, then what it changes on their machine. Each step below gives the why.
- Use plain words: "a folder of skills", "links back to your files", "your agents". Name a Tack term (source, project, user scope) only with its meaning beside it.
- Report a preview with its counts first ("8 links for Claude Code and Codex, 1 folder of yours left alone"), then the detail that needs a decision: conflicts, hand-made entries, missing skills. Give the full list when asked.
- End with step 7's summary.

## Approvals

- One yes per step that changes something: Machine, Sources, Scope, Projects, Link, and the agent instructions of step 6b.
- Before asking, show every preview of the step together, and name every command of the step that writes at once (`init`, `pick`).
- The person may answer "yes except X". Drop X and apply the rest. When dropping X changes another command (an adapter flag, a pick), show that command and its new preview, and ask again.
- Never apply or run anything that was not shown in that step.
- Worker mode: your instructions are the approval. Apply only what they ask for, and stop at anything beyond it.

## Always

- Never move, copy, rename or delete a skill, a source file or a hand-made entry. During setup, never run `tack state reset`, `--force`, `rm` or `mv` on the person's folders. Never edit `.gitignore` unless the person asks you to in step 6.
- A hand-made entry (a file or folder in an agent's folder that Tack did not make) never stops setup. Report it, leave it, and continue with everything else.
- A `! partial` result means the command ran and one item needs attention. Report the item and go on.

## 1. Machine

Why: Tack keeps a record of what it links, and gives each of your agents the skills to run Tack.

`tack init` writes at once and has no preview. Prefer `tack init --adapter ID`, one `--adapter` per agent the person uses (claude, cline, codex, copilot, cursor, gemini, opencode, pi): it enables exactly those. Plain `tack init` is the fallback: it enables every agent whose folder it finds. Say what it does: it creates Tack's record in `~/.tack`, enables those agents, links Tack's own skills into them, and lists the hand-made entries it leaves alone. It touches nothing else. On yes, run it, and report what it did: the agents, the links and the hand-made entries. When the person's request already says to run `tack init`, that is step 1's yes: run it, then report what it did. `tack adapter enable ID` and `tack adapter disable ID` preview adding or dropping one later; a rerun of `tack init` never does either. Then ask quick or full (see Mode). Keep the hand-made list for steps 3 and 7.

## 2. The model (full only)

Why: these few terms explain every later question.

- A source is a folder you keep that holds skills, commands or context. Its `tack.yaml` says what it holds.
- A project is a Git repository whose agents get links, in every worktree.
- User scope means every project on this machine. Project scope means one repository.
- Tack writes links that point back to your files, shows each change before making it, and removes only links it made.

Next: run `tack guide onboarding-2` and follow it.
