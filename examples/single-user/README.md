# Single user

One person keeps their own skills in one folder, the source `personal-skills`. Each skill is on by
default in every project they add. `commit-message` also sets `user-activation: default`, so Tack
links it into their user folders, where each agent harness they enabled finds it outside a project
too. Tack links the skills and never copies them, so an edit to a linked skill is live at once.

From a checkout of this repository, copy the folder, then register it and a project of yours:

```sh
cp -R examples/single-user ~/personal-skills
tack init                                  # or name a harness: tack init --adapter claude
tack source add ~/personal-skills --apply
cd ~/app                                   # a Git repository of yours
tack project add app --apply
```

After you add a skill, run `tack sync --all --apply` to link it.
