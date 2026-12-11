# `Walkthrough`

Generated from the reader's component contracts. Do not edit by hand. No prop takes a position, a size or a colour: the reader draws every figure from meaning.

Answers: In what order do steps or decisions apply, when a reader follows them one at a time?

| Prop | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Unique in the document. A short lowercase slug. |
| `title` | Yes | The claim, as a sentence of at least 4 words. Never a topic such as "Release layout". |
| `steps` | Yes | `{ title, body, readable? }` in order. `body` is text or JSX; give `readable` the plain text when `body` is JSX. |

What the reader draws:

- One step at a time, with Previous, Next and the step count; the step shown is kept in the view state.
- Copy and search get every step, numbered, whichever is shown.
- A short list a reader scans at once stays a numbered Markdown list.

Budget, checked by `tack source check`:

- Every step has a title.

## Worked example

The plan, five lines kept out of the document:

1. Question: what does a first sync take?
2. Claim: three commands, and only the last one writes.
3. Form: Walkthrough, because the reader does them in order, one at a time.
4. Parts: pick, preview, apply.
5. Cases: none; the order carries it.

The figure:

```mdx
<Walkthrough
  id="first-sync"
  title="A first sync takes three commands"
  steps={[
    { title: "Pick", body: "Run tack pick and choose the skills this project needs." },
    { title: "Preview", body: "Run tack sync to see what would change; nothing is written." },
    { title: "Apply", body: "Run tack sync --apply to write the links." },
  ]}
/>
```
