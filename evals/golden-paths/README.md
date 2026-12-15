# Golden paths

A golden path is the ideal way for an agent to carry out one user intent with Tack: from each starting state that changes the answer, the ordered tool calls, what the agent says or asks before any write, the call budget and the end state a grader can observe. Each record here specifies the eval tasks that will verify it, and names the guide section that teaches it to agents.

Agents never read these records. They read the shipped `use-tack` skill and the guide the record names, and the CLI's preview and `Next` lines carry the path at run time. The guidance test (`apps/cli/test/repo/guidance-commands.repo.test.ts`) reads every record, so a path cannot name a command or flag the executable no longer has.

## Record format

One Markdown file per intent family, `evals/golden-paths/<id>.md`, with this front matter:

```yaml
id: adapter-toggle
version: 1
status: guide-backed # draft | guide-backed | eval-backed
guide: day-two#turn-an-adapter-on-or-off
captured: 2026-11-20 · Claude Code · 9 tool calls for the task
tags: [golden:adapter-toggle]
```

`status` is `draft` until the guide section ships, `guide-backed` once it does and `eval-backed` once eval tasks verify every path. `guide` is `TOPIC#section` for `tack guide TOPIC`, or `none` while no guide teaches it. The eval tasks of the family carry the tags, so `--tag golden:<id>` selects them.

The body has these sections:

- **Intents.** What the person wants, each with two to four real phrasings.
- **Starting states.** Three to five machine states that change the right answer, each with the commands that build it.
- **Paths.** One per state and intent: the ordered calls, the checkpoint each call must show, what the agent says before any write and when it stops to ask. A call is one agent tool call, which the eval `toolCalls` limit counts. Each path has a target and a ceiling.
- **Never.** The wrong turns seen in real sessions or replays, with the reason each one fails.
- **End state.** Facts a grader can check: enabled adapters, links present and absent per target, hand-made files unchanged.
- **Gaps.** The guide and CLI changes the ideal path needed, and whether each shipped. A gap the CLI has not closed can have a known-failing test beside the family's eval tasks: an `it.fails` that checks the missing behavior, titled with the finding or follow-up its Gaps line names, such as `finding 3`, and a one-line reason. The findings are numbered as in [#262](https://github.com/nclsndr/tack/pull/262), which describes each one. It turns red when the gap closes: make it a plain `it`, and mark the gap as shipped.

## Capture a path

1. Export a real session with its tool calls and results. The export holds machine paths and project names, so it stays in private notes and never enters this repository.
2. Mark the calls that belong to the request, classify each one as needed, redundant, a wrong turn or friction, and name its cause: missing guidance, CLI output or the agent's choice.
3. Replay the ideal path with the checkout's build in a throwaway `HOME` and `--state-dir`, and record the real output at each checkpoint.
4. Add the starting states that change the path and replay each one.
5. Write the record with neutral names (`~/code/app`, `team-skills`), and say only where the session came from: the agent, the date and the call count.
