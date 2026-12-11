# Team sharing

A team keeps its shared skills and agents in one Git repository, the source `acme-team`. Each
teammate clones it and registers it once with `tack source add`; after a `git pull`, `tack sync`
links what is new. The `description`, `guidance` and `maintainers` keys tell every teammate's agents
what the source holds and how to change it. `code-review` is on by default, `release-notes` is
opt-in for the projects that pick it, and the `reviewer` agent depends on `code-review`, so Tack
links the skill wherever it links the agent.
