# Features page, part 02 Projects: "Each project picks its own. Every worktree follows."
# Steps from the part's own lines and details (apps/website/components/features-page/content.ts):
# `tack explore --project app` (Browse and pick in the terminal), then `tack project refresh
# --project app --apply` (New worktree, same setup) and a sync. World: setup-world.sh explore.
# Preset: wide (the page's 1080px wide figure slot).

Type `title "Each project picks its own. Every worktree follows." "tack explore, then a new Git worktree. A throwaway machine, the real tack CLI."`
Enter
Wait
Show
Sleep 3s

# 1. The explorer: include the opt-in pdf, review the plan, apply.
Hide
Type `cd ~/code/app && step "Browse and pick for project app. pdf is opt-in: include it, review, apply."`
Enter
Wait
Show
Sleep 1.5s
Type "tack explore --project app"
Sleep 400ms
Enter
Sleep 2.5s
Down@600ms 3
Sleep 1s
Type "i"
Sleep 2.5s
Type "c"
Sleep 1s
# The poster: the review, "Nothing has been written", before the yes.
Screenshot @NAME@-poster.png
Sleep 3.5s
Type "y"
Sleep 3s
Type "q"
Sleep 2.5s
Type "q"
Wait
Sleep 500ms

# 2. A new worktree, found at refresh.
Hide
Type `step "A new Git worktree of app. Refresh finds it."`
Enter
Wait
Show
Sleep 1.5s
Type "git worktree add ../app-hotfix"
Sleep 400ms
Enter
Wait
Sleep 1.5s
Type "tack project refresh --project app --apply"
Sleep 400ms
Enter
Wait
Sleep 3.5s

# 3. The sync links the same set into it.
Hide
Type `step "Sync links the same set into the new worktree, pdf included."`
Enter
Wait
Show
Sleep 1.5s
Type "tack sync --project app --apply"
Sleep 400ms
Enter
Wait
Sleep 5s

# 4. Both worktrees.
Hide
Type `step "Both worktrees, the same links."`
Enter
Wait
Show
Sleep 1.5s
Type "tree ~/code/app/.claude/skills ~/code/app-hotfix/.claude/skills"
Sleep 400ms
Enter
Wait
Sleep 5s
