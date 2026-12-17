# Onboard a machine to Tack, part 2: sources, scope and projects

Part 2 of 3, after `tack guide onboarding`: its mode, approvals and rules hold here. Keep the hand-made entries step 1 listed.

## 3. Sources

Why: Tack links skills only from folders you register.

Quick: use the folders the person named. Full: ask which folders hold their skills and whether a team repository of skills exists. Offer the folders they name; the hand-made entries from step 1, which stay and keep working (to manage one with Tack, the person moves it into a source folder later, themselves); and a team Git repository, which must be cloned first: name the clone command and folder, and include it in this step's yes.

For each folder:

1. Look inside, such as with `find PATH -maxdepth 3 -name SKILL.md`, and say what it seems to hold: skills (a folder per skill with `SKILL.md`), agents (`agents/`) or hooks (`hooks/`, `.json` files). Full: ask the person to confirm each folder and which ones Tack should serve. Quick: take it from the layout and ask only about a folder it does not explain. Worker: use only what your instructions name.
2. With a `tack.yaml`, `tack source add PATH` previews the registration. Without one, a bare `tack source add PATH` refuses and suggests a declaration from the layout: write it as JSON and preview it with `tack source add PATH --config '<json>'`, or pipe it to `--config -`. The preview checks it and shows the `tack.yaml` it would write and what each entry finds. `tack guide tack-yaml` lists every key. By layout:
   - `PATH/SKILL.md`: PATH is one skill. Ask: register its parent folder as a folder of skills, or `tack import add` for a remote repository.
   - Skill folders at the top of PATH: PATH itself is the skills folder, `{"name": "skills", "skills": [{"path": "."}]}`. Each other folder there that holds agents is its own source, such as `{"name": "agents", "agents": [{"path": "."}]}` for `PATH/agents`.
   - Folders that group skills or agents, such as `skills/`, and nothing at the top: one entry per folder, relative to PATH, such as `{"name": "team", "skills": [{"path": "skills"}]}`.
3. Compare each skills entry's count with `find FOLDER -name SKILL.md`. Add `include` or `exclude` patterns to the JSON as the `manage-tack-sources` skill says; `"exclude": ["**/_*/**"]` keeps folders such as `_archive` out.
4. When others use the folder through Git, say that the `tack.yaml` written there must be committed for them to see it.

Show the folders together ("2 folders: ~/skills with 2 skills, ~/team with 5 skills and 1 agent"), then ask once. On yes, rerun each previewed `tack source add` with `--apply`, piping the same JSON again for `-`: it registers the source and links its default skills for the agent harnesses and projects already set up. Then run `tack source check SOURCE` with the name it took, and fix every error the same way, showing each fix. Step 4's `SOURCE:KIND:NAME` picks use that name.

## 4. Scope (full only)

Why: decide which skills reach every project, and which stay out of one.

Run `tack catalog`. Explain: each project gets the default skills of every source; user scope gets only Tack's own skills unless you pick more. Agents reach Claude Code only. Hooks reach Claude Code and Codex only, and none is on until picked: offer one only when the person asks for it. Ask which skills go everywhere and which stay out of a project. The picks are `tack pick include SOURCE:KIND:NAME --user` and `tack pick exclude SOURCE:KIND:NAME --project PROJECT` (once step 5 registered the project). They save at once: run them after the yes.

## 5. Projects

Why: a project is the repository whose agent harnesses get the links; registering it covers every worktree.

Quick: the repository you are in. Full: propose it and ask for others. The name is the folder's name unless the person picks another. Run `tack project add NAME` from inside each repository, or with `--repository-cwd PATH`: it previews the registration, the hand-made entries in the project's agent harness folders, and under Delivery the links. Show the previews together: per project, the agent harness adapters, the link count and any conflict line. A skill picked for the user shows as `skip … linked for the user`: it reaches the project through the user's folder. On yes, rerun each with `--apply`, which registers and links it; "except project X" skips its `--apply`.

Report the hand-made entries it lists. One named like a source skill keeps its place: Tack links that skill to every other agent harness folder and reports the one path. To keep theirs on purpose, `tack pick exclude SOURCE:KIND:NAME --project NAME` removes Tack's link for every harness in that project, not only the one whose folder holds theirs. For a hand-made folder named like a skill Tack generates, such as `team-guidance-tk`, that is `tack pick exclude generated:skill:team-guidance-tk --project NAME`, which turns off that generated skill for the project. Explain that cost, and run it only on a yes.

Next: run `tack guide onboarding-3` and follow it.
