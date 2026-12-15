# Team sharing

A team keeps its shared skills and agents in one Git repository, the source `acme-team`. The
`description`, `guidance` and `maintainers` keys tell every teammate's agents what the source holds
and how to change it. `acme-review` is on by default, `release-notes` is opt-in for the projects
that pick it, and the `reviewer` agent, which only Claude Code takes, depends on `acme-review`, so
Tack never links the agent without the skill.

Copy this folder into a Git repository of its own and push it. Each teammate then clones it,
registers it once and adds their projects:

```sh
git clone git@example.com:acme/acme-team.git ~/acme-team
tack init                                  # or name a harness: tack init --adapter claude
tack source add ~/acme-team --apply
cd ~/app                                   # a Git repository of yours
tack project add app --apply
tack pick include acme-team:skill:release-notes --project app   # optional
tack sync --project app --apply
```

When a teammate pushes a change, pull it and link what is new:

```sh
git -C ~/acme-team pull
tack sync --all --apply
```
