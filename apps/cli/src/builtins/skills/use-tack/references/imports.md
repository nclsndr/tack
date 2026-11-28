# Import skills from GitHub

Copying skills from a GitHub location into a source the operator owns.

Replace uppercase arguments with values obtained from inspection. Examples use the installed
`tack`; a source run swaps in the form `use-tack` gives. Read the text view; add `--json` only
when a program parses a stable payload.

## Import skills from GitHub

An import copies chosen skills from a GitHub location into a source the operator owns. The copy is
an ordinary skill of that source from then on: the operator edits it, and Tack delivers it like any
skill there. `import add` and `import remove` preview by default; `--apply` writes. Nothing is
delivered and no state changes until `sync`.

```sh
tack import add github:ORG/REPO
tack import add github:ORG/REPO --skill pdf --into SOURCE
tack import add github:ORG/REPO --skill pdf --into SOURCE --apply
tack import add github:ORG/REPO --all --into SOURCE:vendor/skills --apply
tack import
tack import remove SOURCE:pdf
tack import remove SOURCE:pdf --apply
tack sync --all
```

A location names its provider: `github:org/repo`, `github:org/repo/folder` or `github:org/repo#REF`
(branch, tag or a full 40-character commit). A URL names its host and is accepted too: an
`https://github.com/...` URL (`/tree/REF/folder`, or `/blob/REF/.../SKILL.md`) or
`git@github.com:org/repo.git`. `github` is the only provider. Bare `org/repo` is refused with the
reason `location-provider-missing`: retype `details.suggestion`, which is the same location with
the `github:` prefix, and never guess a provider. An unknown prefix is `location-provider-unknown`,
a URL on another host is `location-other-provider`, and `@` is refused everywhere
(`location-at-form`; pin with `#REF`). These reasons are in `details.reason` of the
`import-location-invalid` diagnostic. Abbreviated commit IDs, local paths and URLs with credentials
are refused. The preview shows the canonical `github:` location even for a URL, and that is the form
to reuse. Private repositories use the operator's own git credentials;
Tack never reads or stores a token. Folders whose name starts with `_` in the location are not
candidates, and `--full-depth` searches every folder to five levels.

- **Choose skills.** One candidate needs no flag. Otherwise pass `--skill NAME` (repeat for several)
  or `--all`; unknown names fail and list what exists. A candidate that cannot be imported shows
  the catalog's own reason; `--all` skips those and lists them.
- **Choose the destination.** `--apply` requires `--into SOURCE`, a registered, healthy source that
  is not the built-in one (label or registration ID). `SOURCE` uses the source's only declared
  skills folder; with several, or none, the command is refused and names the choices or the
  `skills` entry to add. `SOURCE:FOLDER` names one declared folder, or a group folder inside one,
  which import creates. Tack never adds or edits a declaration: if the folder is outside every
  declaration, excluded by its patterns, not selected by its include patterns, or inside a skill,
  tell the operator which entry to change by hand. A skill name that the source already has, in any
  declared skills folder, is refused.
- **Read the preview.** `plan` holds the candidates and verdicts, the resolved `revision`, the
  `destination`, the `writes` (folder and file counts) and the `reach`: which projects and whether
  the user namespace will receive the skill at the next `sync`, name collisions with another
  source, old picks that would select nothing, and dependencies on sources the destination does
  not declare in `depends-on`. The copy follows the destination's normal activation, so a skill
  without Tack metadata reaches every project at the next `sync`. A project a fixed profile holds
  is listed apart as not delivered, with its profile: the skill reaches it only after the operator
  adds it to that profile and re-applies the profile with the command the preview names. Report the
  reach to the operator before applying.
- **Apply.** It re-resolves the ref, fetches, validates against the live destination and writes
  only `FOLDER/NAME/` and one record in the `imports` section of the destination's `tack.yaml`,
  byte for byte, through a staging folder. An interrupted write is finished or rolled back by the
  next `import add --apply` or `import remove --apply` for that source. The result lists the paths
  written; run `tack sync --all` to preview delivery. A same-name skill in another source
  is allowed and surfaces at `sync` as a `collision`, as when registering a second source with it;
  `pick include SOURCE:NAME` for the one to keep, or `pick exclude SOURCE:NAME`, resolves it.
- **List and remove.** `tack import` lists every imported skill with its location, ref,
  revision and local state: unchanged, locally changed, or folder missing. A location reads
  `<provider>:<text>`; a record whose provider this release does not know still lists and removes. Local edits are
  allowed. `import remove SOURCE:NAME --apply` deletes the folder and its record; a locally changed
  folder is refused until `--force`, which deletes the edits too, and Tack keeps no copy. The next
  `sync` removes the links. `import`, `import remove`, `source`, `catalog`, `status` and `doctor`
  work offline; only `import add` fetches.

`status` and `doctor` report an imported skill whose folder is gone (`import-folder-missing`), one no
`skills` entry covers (`import-folder-not-cataloged`), an `imports` section Tack cannot read
(`imports-invalid`) and a leftover staging folder (`import-staging-left-over`); local edits are only
counted. Import failures are `invalid-configuration` for a request the operator can repair, and `domain` for
a fetch that failed (network, authentication, a ref or revision the remote does not serve) or a
write that changed nothing. Never edit the `imports` section by hand.
