# Page components

Authored figures, icons, callouts, tabs and terms in `.mdx` pages. The `write-reader-figures` skill
says when to draw; [figure-components.md](figure-components.md) lists the props of every figure
component and kit element, and the token classes.

## Authored figures

Use an authored figure only when no component fits the question: a pipeline across two places on
disk, a process tree, a tank that fills. You compose a `<Figure>` with one `<Drawing height>` of
kit elements at explicit positions: `Box`, `Link`, `Band`, `Badge`, `Note`, `Label`. The frame
still gives it the caption, cases, focus, panel, legend, text equivalent and view state.

1. Use the kit's `Drawing`. It is always 728 wide. Keep a 16 px margin and place on a 4 px grid.
2. Place kit elements. Use raw SVG (`<path>`, `<rect>`) only for the bespoke part no element
   covers.
3. No colour values and no inline styles. Tints (`tint={1}` to `6`) and ink come from the kit;
   raw SVG takes the token classes of the reference.
4. Do not size a box by eye. Let it size itself from its text; give `w` only to align a column.
5. Two text sizes. Every link has a `label`, or its style has a `legend` entry. A link never
   crosses a box that is not one of its ends: move the boxes.
6. The resting picture answers the question. Focus, replays and lenses come from the frame, by
   ids. Do not write event handlers.
7. Give an `id` to every box that takes part in focus or in a case. The text equivalent is built
   from them.
8. Run the figure check. It reports overlaps, text that does not fit, elements outside the
   drawing and crossings, and counts the raw shapes it cannot check.

## Icons

An `.mdx` page can mark a kind of thing with a Lucide icon, inline with the word it marks:
`<Icon name="database" /> Postgres`. Add `label="..."` only when the icon carries meaning the text
does not. Only the curated docs set works, so never write a name from memory: find one with
`tack docs icons <word>`. Names say what an icon draws, so search for the object you picture
(`flask` for research, `megaphone` for an announcement) or run it without a word to see them all;
it also maps an old Lucide name such as `home` to `house`. Write the name
as a plain string, also in a component, so the reader can bundle it. `tack check` names every
unknown icon by line with the closest names; fix them before finishing.

## Callouts, tabs and terms

Three more components work in every `.mdx` page, without an import:

```mdx
<Callout kind="warning" title="Breaking">
  `tack check` replaces `docs check`; there are no aliases.
</Callout>

<Tabs>
  <Tab label="npm">`npm install --global @tackup/cli`</Tab>
  <Tab label="Bun">`bun add --global @tackup/cli`</Tab>
</Tabs>

A <Term title="A folder of resources Tack reads through its tack.yaml">source</Term> declares what it offers.
```

- `Callout` sets one note apart: `kind` is `note` (the default), `tip`, `warning` or `decision`,
  each with its icon; `title` is optional; `icon` swaps in a docs icon. One per point that must not
  be missed. Do not wrap ordinary paragraphs in it.
- `Tabs` holds alternatives a reader picks one of, such as per-platform steps. At least two `Tab`s,
  each with its own `label`. Do not hide sequential steps in tabs.
- `Term` defines a word on hover and focus; screen readers and copy get the definition after it.
  Define a term once, where it is first used.
- `<details><summary>…</summary>…</details>` folds long evidence; it needs no component.

`tack check` reports an unknown `kind`, a `Tab` without a label or outside `Tabs`, a label used
twice, `Tabs` with fewer than two tabs and a `Term` without `title`, by line, and so does the
reader's issue list.
