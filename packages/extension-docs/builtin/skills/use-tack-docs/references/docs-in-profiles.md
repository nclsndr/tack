# Docs in profiles and bundles

How docs take part in the profiles and portable bundles the `author-tack-profiles` skill teaches. Every rule of that skill holds here.

## Docs need a project

Profile docs are the same attachments that `tack docs`, `docs search`, `docs serve` and `docs target` read. Docs attach to a project only:

- While a project's profile is enabled, its docs members are attached beside the project's own attachments, which stay stored apart with the writing default. `docs detach` refuses a resource only a profile attaches with `docs-attached-by-profile`: disable the profile. It cannot be the writing default either: `docs attach` it first, or pass `--name` to `docs target`. `docs` lists such resources as attached by an enabled profile. A profile enabled for the user skips its docs.
- `profile apply` for the user with docs in the profile leaves delivery incomplete: sync and status report `profile-delivery-incomplete` and doctor's profiles check fails.
- A bundle's docs need a project target.

## Fixed contexts

Existing docs intent, like existing picks, needs `--force` on `profile apply`, from a source or a bundle. A fixed context then refuses ordinary docs edits, such as attaching, detaching or changing the default writing resource, in `tack docs` or with explore's `a`, with `profile-fixed-context`. For a user application, verify that docs parents resolve inside every authorized root.

## Authoring

A profile file inside a docs folder overlaps the docs entry, and since a docs entry takes no `exclude`, the profile file must move. `tack check` on a source folder checks its docs figures too, and runs no reader module.

## Bundles

A docs resource needs an explicit `bundle-support` entry in its source's `tack.yaml`. A bundle includes whole docs directories and their reader settings and support. `profile inspect-bundle` and `tack check` on an archive never start a reader.

Docs support must include required reader modules, assets and support outside the selected directory. Relative Markdown and MDX links, reference-style assets, HTML and JSX asset attributes and static module imports (MDX side-effect imports included) need included content. Prose, inline code and fenced examples do not declare executable imports. Incomplete reader support produces `profile-bundle-incomplete` with a repair: add the named regular content, and do not execute it to infer closure.
