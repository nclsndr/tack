# Features page, "Under everything": "No link changes until you say so." Replaces the static
# `tack sync --project app` preview beside that heading (previewFigure in
# apps/website/components/features-page/content.ts). World: setup-world.sh preview, where a
# teammate's `release` skill was just pulled into ~/agent-setup and is not linked yet.
# Preset: figure (the 620px slot the static preview fills, at its 12px text).

Type `title "No link changes until you say so." "Preview, then --apply. A throwaway machine, the real tack CLI."`
Enter
Wait
Show
Sleep 3s

# 1. The preview.
Hide
Type `cd ~/code/app && step "A teammate's release skill just arrived. Preview the sync."`
Enter
Wait
Show
Sleep 1.5s
Type "tack sync --project app"
Sleep 400ms
Enter
Wait
Sleep 1s
# The poster: the preview, "Nothing was written".
Screenshot @NAME@-poster.png
Sleep 4.5s

# 2. Nothing on disk changed.
Hide
Type `step "Nothing was written: app still links the old set."`
Enter
Wait
Show
Sleep 1.5s
Type "tree .claude/skills"
Sleep 400ms
Enter
Wait
Sleep 3.5s

# 3. Apply.
Hide
Type `step "--apply writes exactly that plan."`
Enter
Wait
Show
Sleep 1.5s
Type "tack sync --project app --apply"
Sleep 400ms
Enter
Wait
Sleep 4.5s

# 4. The new link.
Hide
Type `step "Now app links release too."`
Enter
Wait
Show
Sleep 1.5s
Type "tree .claude/skills"
Sleep 400ms
Enter
Wait
Sleep 4s
