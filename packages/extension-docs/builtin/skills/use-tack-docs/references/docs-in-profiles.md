# Docs in profiles and bundles

How docs take part in the profiles and bundles the `author-tack-profiles` skill teaches; its rules hold here.

## Docs need a project

Profile docs are the same attachments that `tack docs`, `docs search`, `docs serve` and `docs target` read, and they attach to a project only:

- While a project's profile is enabled, its docs members are attached beside the project's own attachments. `docs` lists them as attached by an enabled profile. `docs detach` refuses one with `docs-attached-by-profile`: disable the profile. It cannot be the writing default either: `docs attach` it first, or pass `--name` to `docs target`. A profile enabled for the user skips its docs; while docs is off, they wait unused.
- `profile apply` for the user with docs in the profile leaves delivery incomplete: sync and status report `profile-delivery-incomplete` and doctor's profiles check fails.
- A bundle's docs need a project target.

## Fixed targets

Existing docs intent, like existing picks, needs `--force` on `profile apply` or `bundle apply`. A fixed target then refuses docs edits (attach, detach, the writing default, explore's `a`) with `profile-fixed-context`. For a user application, verify that docs parents resolve inside every authorized root.

## Authoring

A profile file inside a docs folder overlaps the docs entry and must move, since a docs entry takes no `exclude`. `tack source check` checks the docs figures, compiles the modules that documents and reader settings name, and runs none of them.

## Bundles

A docs resource needs an explicit `bundle-support` entry in its source's `tack.yaml`. A bundle includes whole docs folders with their reader settings and support; `bundle inspect` and `bundle check` never start a reader. Support must include the reader modules, assets and files outside the folder that relative Markdown and MDX links, asset references, HTML and JSX asset attributes and static module imports name; prose, inline code and fenced examples declare nothing. Missing support produces `profile-bundle-incomplete` with a repair: add the named content, never execute it to infer closure.
