# Onboard a machine to Tack, part 3: link and hand over

Part 3 of 3 of the onboarding guide, after `tack guide onboarding-2`: the mode, approvals and
rules of `tack guide onboarding` hold here.

## 6. Link

Why: this makes the skills appear in each agent's folder, as links back to the source files.

Run `tack sync --project NAME` for each project, and `tack sync --user` when step 4 added user
picks. Show them together: per target, the agents, the link count and any conflict line. A skill
picked for the user shows as `skip … linked for the user` in each project: it reaches that project
through the user's folder. On yes, run each with `--apply`. "Except project X"
skips its sync. "Except skill X" is a pick: show it and the new preview first.

Ask about Git: the links are relative, so a committed link to a source outside the repository
breaks for teammates. A committed link to a source inside the repository works in every clone, and
Tack adopts it there when it is exactly the link Tack would write. Ignore them in this repository,
or commit them? Tack never edits `.gitignore`. To ignore them,
run `tack status --project NAME --details` and show the lines under "For .gitignore in project
NAME", as printed: one per link, from the repository root. A link is a file to Git, so its line
never ends with `/`. With docs attached, one more line names the docs mount folder, such as
`/.tack/`, and ends with `/`. Say that each skill linked later needs its own line. The person adds them, or asks
you to; create `.gitignore` if the repository has none. Worker mode: do not touch `.gitignore`;
list the question in your report.

## 6b. Agent instructions

Why: agents in a new clone or worktree of this repository then link these skills before they work.

For each project, offer the Tack section of its `AGENTS.md`, and of its `CLAUDE.md` too when it
has both and `CLAUDE.md` does not import `@AGENTS.md`: run `tack guide agent-instructions` for the
exact text and which file gets it. Say that it is their file, show the text, and say what a yes
means: agents may then run the section's
commands (`tack project refresh --apply`, `tack project add` for a new clone, `tack sync --apply`)
for this project only, without asking again. Write it only on yes, show the change and never commit
it. Worker mode: write it only when your instructions say so; otherwise list it in your report.

## 7. Check and hand over

Run `tack doctor`, then `tack status --project NAME` for each project and `tack status --user`.
Close with a summary:

- What is linked where, counts first: per project and for the user, the skills and the agents.
- What was left untouched and why: hand-made entries, folders not registered.
- What is still open: skipped steps, questions without answers, and in quick mode what full setup
  would add (scope picks, more projects, team repositories).
- New clones and worktrees get their links when an agent follows `prepare-tack-checkout`, or runs
  `tack project refresh --apply` then `tack sync --apply` from the new checkout.
- Agent sessions open before linking may need a restart to see the new skills.
- To undo, each with a preview first: `tack project remove NAME`, `tack source remove SOURCE`,
  or `tack state reset` for everything. They remove only links Tack made and never touch the
  person's files.
- After upgrading Tack, run `tack init` again.
