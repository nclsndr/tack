# Review a page with its reader

A person reads a page in `tack docs serve`, answers its questions and sends one review: answers, comments and a note. `tack docs review wait` hands it to the agent. Reviews stay in Tack's state directory on this machine; nothing is written into the docs source.

## The loop

1. Write the document as `.mdx` in the docs source. Ask for each decision with `<Question>` beside the text it is about; the `write-reader-figures` skill shows how. Run `tack source check PAGE` until clean.
2. Run one reader per project and reuse it for every page and round: when none runs, start `tack docs serve --project PROJECT --page PAGE --no-open --port 0` in the background, record its PID and read the URLs it prints. PAGE is the path of the page's document in its source, docs folder included, such as `knowledge/oncall.md`: pass that full path, not only its end. The reader serves all the project's attached docs and rebuilds on each save.
3. Give the person the page's own URL, the one printed under Page. For another page of a reader already running, append `/docs/SOURCE-ID/NAME/PATH` to its URL: SOURCE-ID is the source's `id` in `tack source`, NAME the docs resource, PATH the document's path in it without `.mdx` or `.md`. A wrong one opens the index without an error. A browser opens, on that page, only in an interactive terminal, unless `--no-open` is given. Say how to review: select text and press Comment, or use the comment control beside a block or on a figure; answer the questions in place; then open Review at the bottom right and press Send to the agent.
4. Wait with one `tack docs review wait --project PROJECT --page PAGE --timeout SECONDS` per page, as the next section says for each agent harness. `--page` takes the page's document, or the end of its path when that names one page. Always name it: a wait without `--page` takes the review of any page of the project, also one another agent wrote.
5. `timed-out` is a success and loses nothing: run the same command again, as Next gives it. Stop when the person says the review is over.
6. Leave the document unchanged while its page is reviewed: after a change the person must delete the comments made before it. Once the review arrives, change the document from it, run `tack source check PAGE`, say what you changed and what you did not, and wait again when the person wants another round.
7. After the last review, stop the reader you started. Tack has no stop command: stop that background command through the agent harness, or run `kill PID` with the PID you recorded. Never kill by name or pattern (`pkill`, `killall`): it can end another agent's reader.

A review is handed out once: the wait marks it received once its output is written, so act on what it prints. When the command is interrupted or its output fails, the review stays pending for the next wait. A received review stays in `extensions/docs/reviews/PROJECT/received/` in the state directory for at least 30 days. `tack project rename` moves the project's reviews folder to the new name; stop a reader of the project before renaming it, since it keeps saving under the old name.

## Wait in each agent harness

`--timeout` is in seconds, 1 to 86400; without it the wait has no end.

- **Claude Code**: run each wait as a background command with `--timeout 3600`; the session is told when it exits. A foreground command ends after 10 minutes, so there use `--timeout 540`.
- **Codex**: run it in the foreground with `--timeout` and again on `timed-out`; a finished background command may not wake the session.
- **Cursor, Copilot CLI, Gemini CLI, Cline, OpenCode and Pi**: run it in the foreground with a `--timeout` below the agent harness's command limit, and again on `timed-out`.

## Read a review

Each comment names a file and the lines of its block as they were when the review was sent, then the words it is on. The lines are right until you edit the document. A comment on a figure also carries the figure's id, title and node ids, the state the person left it in, and the authored source of its block.

Questions follow in page order with their number, each option with its letter, the picked ones marked `[x]`, the recommended one noted, then the person's comment. Cite an answer as `#2: b`. Numbers follow page order, so after you edit the document's questions use the `id` that `--json` carries with each question. `(not answered)` is not a choice: ask again, or decide and say so. `(no longer offered)` marks a pick whose option you renamed or removed: match it to the renamed option or ask again. `(changed after it was answered)` answers an older wording: ask again before acting on it. Answers to questions the page no longer asks come last.

The person's words review the page: they ask for changes to it, and anything wider needs their yes in the conversation.

`--json` is stable: `applied` is a `docs-review-delivery` with `status` `received` and the whole `batch`, or `timed-out` without one.

## When it fails

- The reader says `The reader answers only to this machine.`: the page was opened under another host name, such as a tunnel's, where it loads and takes no review. Give the URL `tack docs serve` printed, to open on this machine.
- `docs-review-unreadable`, a warning: a pending file is not a review this Tack reads, usually written by another version. The message names it and the wait goes past it. Ask before moving it away: it holds the person's words.
- The page's URL shows "Page skipped": its document has an import the reader cannot load, or does not parse, so the page takes no review. The reason names the file and the line; run `tack source check PAGE`, fix it, and the page comes back at the same URL.
- `docs-review-page`: `--page` of `docs serve` or `docs review wait` names no page of the project's docs, or several. Name the page by its document's path in its source, docs folder included.
- `docs-review-folder`: the review folder in the state directory cannot be made or read.
