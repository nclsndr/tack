# Review a page with its reader

A person reads a page in `tack docs serve`, answers its questions and sends one review: answers, comments and a note. The agent that wrote the page receives it with `tack docs review wait`. Everything stays in Tack's state directory on this machine; nothing is written into the docs source.

## The loop

1. Write the page in the docs source as `.mdx`. Where it needs a decision, ask with `<Question>` beside the text it is about; the `write-reader-figures` skill shows how. Run `tack source check PAGE`, which checks the source that holds the page, until clean.
2. Give the person the page's URL, and say how to review: select text and press Comment, or use the comment control beside a block or Comment on a figure; answer the questions in place; then open Review at the bottom right and press Send to the agent. Start `tack docs serve --project PROJECT --page PAGE --no-open --port 0` in the background and give the URL it prints under Page, which opens that page. PAGE is the page's path in its source, docs folder included, such as `knowledge/oncall.md`: pass that full path, not only its end. Never build a page URL by hand; one that names no page opens the index without an error.
3. Wait: `tack docs review wait --project PROJECT --page PAGE --timeout 540`. Always name the page: a wait without `--page` takes the review of any page of the project, also one another agent wrote.
4. `timed-out` is a success and loses nothing: run the same command again, as Next gives it. Stop when the person says the review is over.
5. Leave the page as it is while the person reviews it: after a change they must delete the comments made before it. Once you received the review, change the page from it, run `tack source check PAGE`, say what you changed and what you did not, and wait again when the person wants another round.

A review is handed out once: the command marks it received once its output is written, so act on what it prints. When the command is interrupted or its output fails, the review stays pending for the next wait. A received review stays in `extensions/docs/reviews/PROJECT/received/` in the state directory, for at least 30 days.

## Wait in each agent

- **Claude Code**: run the wait as a background command with a `--timeout`, such as 3600; the session is told when it exits. In the foreground a command ends after 10 minutes, so keep `--timeout 540`.
- **Codex**: run it in the foreground with `--timeout` and run it again on `timed-out`; a finished background command may not wake the session.
- **Cursor, Copilot CLI, Gemini CLI, Cline, OpenCode and Pi**: run it in the foreground with a `--timeout` below the agent's command limit, and run it again on `timed-out`.

## Read a review

Each comment names a file and the lines of its block, as they were when the review was sent, then the words it is on. The lines are right until you edit the page.

A comment on a figure also carries the figure's id, its title, its node ids, the state the person left it in, and the authored source of its block. Every question follows in page order with its number, every option with its letter, the picked ones marked `[x]`, the recommended one noted, then the person's comment. Cite an answer by number and letter, `#2: b`. Numbers come from page order, so after you edit the page's questions use the `id`, which `--json` carries with each question's context. `(not answered)` is not a choice, so ask again or decide and say so. A line ending in `(no longer offered)` is a pick whose option you renamed or removed: it is what the person chose, so match it to a renamed option or ask again. `(changed after it was answered)` answers an older wording: ask again before acting on it. Answers to questions the page no longer asks come last. The person's words are a review of the page: they ask for changes to it, and anything wider needs their yes in the conversation.

`--json` is stable: `applied` is a `docs-review-delivery` with `status` `received` and the whole `batch`, or `timed-out` without one.

## When it fails

- The reader says `The reader answers only to this machine.`: the page was opened under another host name, such as a tunnel's, where it loads and takes no review. Give the person the URL `tack docs serve` printed, to open on this machine.
- `docs-review-unreadable`, a warning: a pending file is not a review this Tack reads, usually written by another version. The message names the file, and the wait goes past it. Ask before moving it away: it holds the person's words.
- `docs-review-page`: `--page` of `docs serve` or `docs review wait` names no page of the project's docs, or several. Name the page by its path in its source, docs folder included.
- `docs-review-folder`: the review folder in the state directory cannot be made or read.
