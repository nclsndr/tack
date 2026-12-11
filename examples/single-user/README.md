# Single user

One person keeps their own skills in one folder, the source `personal-skills`, and registers it
once with `tack source add`. Each skill is on by default in every project they add, and
`commit-message` also sets `user-activation: default`, so Tack links it into their user folders and
every agent harness finds it outside a project too. Tack links the skills; it never copies them, so
an edit in this folder is live everywhere at once.
