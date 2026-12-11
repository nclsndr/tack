# Document components

Authored figures, icons, callouts, tabs, terms and questions in `.mdx` documents. The `write-reader-figures` skill says when to draw; [figure-components.md](figure-components.md) lists the props of every figure component and kit element, and the token classes.

## Authored figures

Use an authored figure only when no component fits the question: a pipeline across two places on disk, a process tree, a tank that fills. You compose a `<Figure>` with one `<Drawing height>` of kit elements at explicit positions: `Box`, `Link`, `Band`, `Badge`, `Note`, `Label`. The frame still gives it the caption, cases, focus, panel, legend, text equivalent and view state.

1. Use the kit's `Drawing`. It is always 728 wide. Keep a 16 px margin and place on a 4 px grid.
2. Place kit elements. Use raw SVG (`<path>`, `<rect>`) only for the bespoke part no element covers.
3. No colour values and no inline styles. Tints (`tint={1}` to `6`) and ink come from the kit; raw SVG takes the token classes of the reference.
4. Do not size a box by eye. Let it size itself from its text; give `w` only to align a column.
5. Two text sizes. Every link has a `label`, or its style has a `legend` entry. A link never crosses a box that is not one of its ends: move the boxes.
6. The resting picture answers the question. Focus, replays and lenses come from the frame, by ids. Do not write event handlers.
7. Give an `id` to every box that takes part in focus or in a case. The text equivalent is built from them.
8. Run the figure check. It reports overlaps, text that does not fit, elements outside the drawing and crossings, and counts the raw shapes it cannot check.

## Icons

An `.mdx` document can mark a kind of thing with a Lucide icon, inline with the word it marks: `<Icon name="database" /> Postgres`. Add `label="..."` only when the icon carries meaning the text does not. Only the curated docs set works, so never write a name from memory: find one with `tack docs icons <word>`. Names say what an icon draws, so search for the object you picture (`flask` for research, `megaphone` for an announcement) or run it without a word to see them all; it also maps an old Lucide name such as `home` to `house`. Write the name as a plain string, also in a component, so the reader can bundle it. `tack source check` names every unknown icon by line with the closest names; fix them before finishing.

## Callouts, tabs and terms

Three more components work in every `.mdx` document, without an import:

```mdx
<Callout kind="warning" title="Before you commit">
  Run `tack source check` on the source that holds this document.
</Callout>

<Tabs>
  <Tab label="npm">`npm install --global @tackup/cli`</Tab>
  <Tab label="Bun">`bun add --global @tackup/cli`</Tab>
</Tabs>

A <Term title="A folder of resources Tack reads through its tack.yaml">source</Term> declares what it offers.
```

- `Callout` sets one note apart: `kind` is `note` (the default), `tip`, `warning` or `decision`, each with its icon; `title` is optional; `icon` swaps in a docs icon. One per point that must not be missed. Do not wrap ordinary paragraphs in it.
- `Tabs` holds alternatives a reader picks one of, such as per-platform steps. At least two `Tab`s, each with its own `label`. Do not hide sequential steps in tabs.
- `Term` defines a word on hover and focus; screen readers and copy get the definition after it. Define a term once, where it is first used.
- `<details><summary>…</summary>…</details>` folds long evidence; it needs no component.

`tack source check` reports an unknown `kind`, a `Tab` without a label or outside `Tabs`, a label used twice, `Tabs` with fewer than two tabs and a `Term` without `title`, by line, and so does the reader's issue list.

## Questions

When a document needs the reader's decision, ask it in place with `Question`, beside the text it is about:

```mdx
<Question id="storage" title="Where should review batches live?">

A batch holds the reader's words and local paths.

- The **state directory** is private to this machine.
- The **docs source** is versioned, and may be shared.

<Option value="state" recommended>
  In Tack's state directory
</Option>
<Option value="page">Beside the page, in the docs source</Option>

</Question>

<Question id="agents" title="Which agents should the first release teach?" multiple>
  <Option value="claude-code">Claude Code</Option>
  <Option value="codex">Codex</Option>
</Question>

<Question id="name" title="What should the command be called?" />
```

- `id` is a slug, unique in the document: the answer is named by it. `title` is the question itself.
- Put what the reader needs to decide inside the `Question`, as Markdown or MDX: what is at stake, what each option costs, code or a figure. It shows between the title and the options. Start it at the beginning of the line with blank lines around it, as above: a formatter moves Markdown indented inside a component. Keep the title one question and move the rest there.
- The reader numbers questions in page order, `#1`, `#2`, and letters options, `a`, `b`, so people cite an answer as `#2: b`. Never write numbers or letters yourself. Put a follow-up `Question` directly inside the one it depends on: it shows after that one's options, as `#2.1`.
- Give two or more `Option`s, each with a unique `value` and its label as children, directly in the `Question` with a blank line between options and context, or none for a free answer. Every question also takes a free comment.
- Mark your pick with `recommended`, which shows as a small mark after the label; say why in the context: at most one, unless the question is `multiple`.
- Write questions and options in the document itself, never in an expression or an imported file: those get no number or letter, and the reader shows them disabled with the note "This question is not part of the review".
- The reader answers in `tack docs serve` and sends the answers as one review; the `use-tack-docs` skill says how to receive it.
- Ask only what you cannot decide from the code or the request, with options that differ in substance.

`tack source check` reports a `Question` without a slug `id`, with an `id` used twice, without `title` or with one option, an `Option` without a `value`, outside a `Question` or not directly in it, a `Question` inside another but not directly in it, either one in an expression, with spread attributes or inside a sentence, a flag that is not `{true}` or `{false}`, an `Option` without a label, a `value` used twice and two recommendations in a single-choice question.
