# Onboard a machine to Tack, part 2: sources, scope and projects

Part 2 of 3 of the onboarding guide, after `tack guide onboarding`: its mode, approvals and rules hold here. Keep the hand-made entries step 1 listed.

## 3. Sources

Why: Tack links skills only from folders you register, so it needs to know where yours are.

Quick: use the folders the person named. Full: ask which folders hold their skills and whether a team repository of skills exists. Offer what you found:

- the folders the person names;
- the hand-made entries from step 1. They stay where they are and keep working. To manage one with Tack, the person moves it into a source folder later, themselves;
- a team Git repository. `source add` takes a local path, so it must be cloned first: name the clone command and folder, and include it in this step's yes.

For each folder:

1. Look inside it, such as with `find PATH -maxdepth 3 -name SKILL.md`, and say what its folders seem to hold: skills (a folder per skill with `SKILL.md`), commands, context. Full: ask the person to confirm what each folder is and which ones Tack should serve. Quick: take it from the layout, ask only about a folder it does not explain, and let the preview show the rest. Worker: use only what your instructions name.
2. With `tack.yaml`, `tack source add PATH` previews the registration: the name, counts and problems. Without one, write its declaration as JSON and preview it with `tack source add PATH --config '<json>'`, or pipe it to `--config -`. The preview checks it as `tack source check` would, then shows the `tack.yaml` it would write and what each entry finds: names, counts, problems. A bare `tack source add PATH` suggests one from the layout, and `tack guide tack-yaml` lists every key. Rerun the same command with `--apply` to register either, piping the same JSON again for `-`: it also links the source's default skills for the agents and projects already set up, as its preview shows.
   - `PATH/SKILL.md`: PATH is one skill. Offer its parent folder as a folder of skills, or `tack import add` for a remote repository. Ask.
   - Folders with `SKILL.md` at the top of PATH: PATH itself is the skills folder, `{"version": 1, "name": "skills", "skills": [{"path": "."}]}`. Each other folder there that holds commands is its own source, such as `{"version": 1, "name": "prompts", "commands": [{"path": "."}]}` for `PATH/prompts`.
   - Folders that group skills or commands, such as `skills/`, and nothing at the top: one entry per folder, each relative to PATH, such as `{"version": 1, "name": "team", "skills": [{"path": "skills"}]}`.
3. Compare each skills entry's count with `find FOLDER -name SKILL.md`. `include` or `exclude` patterns go into the same JSON, with the `manage-tack-sources` skill. To keep folders whose name starts with `_`, such as `_archive`, out of a skills entry, add `"exclude": ["**/_*/**"]` to it.
4. When others use the folder through Git, say that `tack.yaml` is written into it and must be committed for them to see it.

Show the folders together ("2 folders: ~/skills with 2 skills, ~/team with 5 skills and 1 command"), then ask once. On yes, run each previewed `tack source add` again with `--apply`, then `tack source check SOURCE` with the name it took. Fix every error the same way, showing each fix. The preview and the apply name each source, such as skills for `~/skills`: step 4's `SOURCE:NAME` picks use that name.

## 4. Scope (full only)

Why: decide which skills reach every project, and which stay out of one.

Run `tack catalog`. Explain: each project gets the default skills of every source; user scope gets only Tack's own skills unless you pick more. Commands reach Cline, Cursor, OpenCode and Pi only, and no agent receives context yet. Ask: which skills do you want everywhere, and which should stay out of a project? List the picks: `tack pick include SOURCE:NAME --user` for everywhere, and `tack pick exclude SOURCE:NAME --project PROJECT` to keep one out of a project (register the project in step 5 first). They save at once: run them after the yes.

## 5. Projects

Why: a project is the repository whose agents get the links; registering it covers every worktree.

Quick: the repository you are in. Full: propose it and ask for others. The name is the folder's name unless the person picks another. Run `tack project add NAME` from inside each repository, or with `--repository-cwd PATH`: it writes nothing and previews the registration, the hand-made entries in the project's agent folders, and under Delivery the links its `--apply` makes. Show the previews together: per project, the agents, the link count and any conflict line. A skill picked for the user shows as `skip … linked for the user`: it reaches that project through the user's folder. On yes, run each again with `--apply`: it registers the project and links it. "Except project X" skips its `--apply`.

Report the hand-made entries it lists in the project's agent folders. One named like a source skill keeps its place: Tack links that skill to every other agent folder and reports the one path. Explain the trade-off: to keep theirs on purpose, `tack pick exclude SOURCE:NAME --project NAME` removes Tack's link for every agent in that project, not only the agent whose folder holds theirs. Run it only on a yes.

Next: run `tack guide onboarding-3` and follow it.
