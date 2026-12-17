# Import skills from GitHub

An import copies chosen skills from a GitHub location into a source the operator owns. The copy is an ordinary skill of that source from then on: the operator edits it, and Tack delivers it like any skill there. `import add` and `import remove` preview by default; `--apply` writes. `import check` only reads. Nothing is delivered until `sync`.

```sh
tack import add github:ORG/REPO
tack import add github:ORG/REPO --skill pdf --into SOURCE
tack import add github:ORG/REPO --skill pdf --into SOURCE --apply
tack import add github:ORG/REPO --all --into SOURCE:vendor/skills --apply
tack import
tack import check SOURCE:pdf --diff
tack import remove SOURCE:pdf
tack import remove SOURCE:pdf --apply
tack sync --all
```

A location is `github:org/repo`, `github:org/repo/folder` or `github:org/repo#REF` (branch, tag or a full 40-character commit), or a GitHub URL (`https://github.com/...` with `/tree/REF/folder` or `/blob/REF/.../SKILL.md`, or `git@github.com:org/repo.git`). Reuse the canonical `github:` form the preview shows. Bare `org/repo` is refused with the reason `location-provider-missing`: retype `details.suggestion`, never guess a provider. Other reasons in `details.reason` of `import-location-invalid`: `location-provider-unknown`, `location-other-provider`, `location-at-form` (pin with `#REF`, not `@`). Abbreviated commits, local paths and URLs with credentials are refused. Private repositories use the operator's git credentials; Tack never reads or stores a token. Folders starting with `_` are not candidates; `--full-depth` searches every folder to five levels.

- **Choose skills.** One candidate needs no flag; otherwise pass `--skill NAME` (repeatable) or `--all`, which skips and lists the candidates that cannot be imported. Unknown names fail and list what exists.
- **Choose the destination.** `--apply` requires `--into SOURCE`, a registered, healthy, non-built-in source. `SOURCE` uses its only declared skills folder; with several or none, the command names the choices or the `skills` entry to add. `SOURCE:FOLDER` names a declared folder, or a group folder inside one. Tack never edits a declaration: when the folder is outside every declaration, excluded, not included or inside a skill, tell the operator which entry to change. A skill name the source already has is refused.
- **Read the preview.** It shows the candidates, the resolved revision, the destination, the writes and the reach: which projects and whether the user get the skill at the next `sync` (it follows the destination's activation, so a skill without Tack metadata reaches every project), stale picks and dependencies on sources not in `depends-on`. A project a fixed profile holds is listed as not delivered until the operator adds the skill to that profile and re-applies it. Report the reach before applying.
- **Apply.** It re-fetches, validates and writes only `FOLDER/NAME/` and one record in the `imports` section of the destination's `tack.yaml`, through a staging folder; the next `--apply` for that source finishes or rolls back an interrupted write. Then preview `tack sync --all`. A skill named like a skill of another source, or like a skill Tack generates, is not importable (`resource-name-taken`): a skill name is unique across the sources and the generated skills, so rename that one first or choose another skill.
- **List and remove.** `tack import` lists each imported skill with its location, ref, revision and local state (unchanged, locally changed, folder missing). `import remove SOURCE:NAME --apply` deletes the folder and its record; a locally changed folder needs `--force`, which deletes the edits, and Tack keeps no copy. The next `sync` removes the links. Only `import add` and `import check` go online.
- **Check upstream (experimental).** Only when the operator asks, `tack import check [SOURCE:NAME]` fetches each recorded upstream and reports `unchanged`, `changed` (files added, removed, changed, executable bit), `folder-gone` or `not-checked` per skill; a skill not checked makes the run partial without failing the others. `--diff` adds the line changes; the text view cuts long lines, so add `--json` to read them whole. It never writes. For a changed skill it prints the two commands that take the new version, `import remove` (with `--force` for a locally changed copy) then `import add`, or says why it prints none: show the operator the change and run them only on their word, since the removal deletes their edits.

`status` and `doctor` report `import-folder-missing`, `import-folder-not-cataloged` (no `skills` entry covers it), `imports-invalid` and `import-staging-left-over`. Import failures are `invalid-configuration` for a request the operator can repair, and `domain` for a failed fetch or a write that changed nothing. Never edit the `imports` section by hand.
