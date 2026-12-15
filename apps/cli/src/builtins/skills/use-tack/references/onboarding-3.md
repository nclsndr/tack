# Onboard a machine to Tack, part 3: link and hand over

Part 3 of 3, after `tack guide onboarding-2`: the mode, approvals and rules of `tack guide onboarding` hold here.

## 6. Link

Why: each pick reaches the agent harnesses' folders as links back to the source files, and Git knows what to do with them.

Step 5's `--apply` linked each project. Preview `tack sync --user` when step 4 added user picks, and `tack sync --project NAME` for a project whose picks changed after its `--apply`, such as a `pick exclude` from step 5. Show them together: per target, the agents, the link count and any conflict line. On yes, rerun each with `--apply`. "Except skill X" is a pick: show it and the new preview first.

Ask about Git: ignore the links in this repository, or commit them? The links are relative: a committed link to a source outside the repository breaks for teammates; one to a source inside it works in every clone, and Tack adopts it there when it is exactly the link Tack would write. Tack writes no ignore file. To ignore them, run `tack status --project NAME --details` and add each line under "For .gitignore in project NAME" that the project's `.gitignore` lacks: one per link, from the repository root. Create `.gitignore` if there is none; never rewrite or reorder its other lines. A link is a file to Git, so its line never ends with `/`. Each skill linked later needs its own line: after a later sync, `status` warns `link-not-ignored` and you add the new lines the same way. Worker mode: ignore them unless the repository commits its links (Git tracks some of them), and report the lines you added.

## 6b. Agent instructions

Why: agents in a new clone or worktree then link these skills before they work.

For each project, offer the Tack section of its agent instructions: run `tack guide agent-instructions` and follow it for the text, the file that takes it and what a yes means.

## 7. Check and hand over

Run `tack doctor`, then `tack status --project NAME` for each project and `tack status --user`. Close with a summary:

- What is linked where, counts first: per project and for the user, the skills and the agent harnesses.
- What was left untouched and why: hand-made entries, folders not registered.
- What is still open: skipped steps, unanswered questions, and in quick mode what full setup adds (scope picks, more projects, team repositories).
- New worktrees and clones get their links when an agent follows the `prepare-tack-checkout` skill.
- Agent sessions opened before linking may need a restart to see the new skills.
- To undo, each with a preview first: `tack project remove NAME`, `tack source remove SOURCE`, or `tack state reset` for everything. They remove only links Tack made and never touch the person's files. A reset also takes out the hooks Tack wrote. The other two leave them running in the harness's settings files: when hooks are on, turn them off and sync first.
- After upgrading Tack, run `tack init` again.
