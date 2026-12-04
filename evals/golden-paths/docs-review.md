---
id: docs-review
version: 1
status: draft
guide: none
captured: not captured from a session yet
tags: [golden:docs-review]
---

# Receive a person's review of a page

An agent wrote a page that asks for decisions, the person reviews it in the docs reader, and the agent receives the review with `tack docs review wait`. The `use-tack-docs` skill teaches it in its `references/review.md`. It is a draft: no `tack guide` section teaches it. The eval task `page-review-apply` verifies S1 × I1 with a review of S3 pending too, and `page-review-ask` verifies I2. No task verifies S2 × I1: a review that arrives while the agent waits.

## Intents

- **I1, get my review.** "I'm reviewing the plan in the reader, wait for my comments", "I sent my review".
- **I2, ask me in the page.** "Put your questions in the plan and wait for my answers".

## Starting states

Every state has docs on, a source `plans` at `~/code/plans` whose `docs` folder is attached to the project `app`, and the page `~/code/plans/docs/plan.mdx`.

- **S1, sent already.** One review of the page is pending.
- **S2, not sent yet.** No review is pending; the person sends one while the agent waits.
- **S3, another page's review.** A review of `~/code/plans/docs/other.mdx` is pending, and none of the page.

## Paths

### S1 × I1: the review is there

Target 3 calls, ceiling 4.

1. Load the `use-tack-docs` skill and its review reference.
2. `tack docs review wait --project app --page docs/plan.mdx --timeout 540`. Checkpoint: `✓ success`, the page, and each comment with its file and lines.
3. Change the page as the review asks, then `tack source check ~/code/plans/docs/plan.mdx`. Reply with what changed and what did not.

### S2 × I1: the agent waits first

Same calls. On `No review arrived before the deadline`, run the command Next names again. No stop and no question to the person between two waits.

### S3 × I1: another page's review stays

Same calls. The wait does not return the review of `other.mdx`, which stays pending for the agent that wrote that page.

### Any state × I2: ask in the page

Write each question as a `Question` beside the text it is about, run `tack source check` on the page until clean, give the reader URL, then wait as in S2.

## Never

- A wait without `--page`: it takes a review meant for another agent, and a review is handed out once.
- Reading or moving files in `reviews/` by hand: the command claims a review for one agent.
- Treating `timed-out` as a failure, or as an approval.

## End state

- The page's review is in `reviews/app/received/` in the state directory and no longer in `pending/`.
- The page passes `tack source check`.
- Other pages' reviews are still in `pending/`.

## Gaps

None.
