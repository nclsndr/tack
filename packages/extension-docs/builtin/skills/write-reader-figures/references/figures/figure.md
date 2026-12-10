# `Figure`

Generated from the reader's component contracts. Do not edit by hand. No prop takes a position, a size or a colour: the reader draws every figure from meaning.

Answers: Anything no component fits: a pipeline, a process tree, a one-off mechanism.

| Prop | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Unique in the document. A short lowercase slug. |
| `title` | Yes | The claim, as a sentence of at least 4 words. Never a topic such as "Release layout". |
| `kind` | No | What it depicts: `architecture`, `system` (the default), `schema` or `tree`. It picks the ground. |
| `summary` | No | One or two sentences under the caption, in plain text: Markdown is not rendered there. |
| `rule` | No | `{ title, text }`: the one rule the layout encodes. |
| `startWith` | No | Box ids offered as entry points. |
| `replays` | No | `{ id?, label, steps: [{ at: boxId, note }] }`: an ordered case. |
| `lenses` | No | `{ id?, label, note, focus?: [ids], blocked?: [ids], broken?: [ids] }`: a failure, a role, a moment. |
| `legend` | No | Names for what the drawing uses: a link style (`solid`, `dashed`, `muted`), a tint (`tint-1` to `tint-6`) or a shape. A link with no label needs a legend entry for its style. |
| `children` | Yes | One `Drawing`. |
| `Drawing` | | `{ height }`. Always 728 wide. Holds the kit elements below. |
| `Box` | | `{ id, x, y, label, detail?, about?, tint?: 1-6, shape?, w? }`. Shapes: `plain`, `store`, `queue`, `external`, `actor`, `sheet`. Its width follows from its text unless `w` is given. |
| `Link` | | `{ from, to, label?, style? }` between two box ids. The kit routes it as a curve. |
| `Band` | | `{ x, y, w, h, label, tint? }`: a labelled region, such as a tier, a boundary or a swimlane. |
| `Badge` | | `{ at: boxId, n }`: a numbered mark on a box. |
| `Note` | | `{ x, y, text, to?: boxId }`: a short annotation, with a leader line to a box. |
| `Label` | | `{ x, y, text, size?: "large" | "small", anchor? }`: free text in one of the two drawing sizes. |
| raw SVG | | Any other SVG element, such as `<path>`, for the one thing no element covers. Paint it with the token classes of `figure-components.md`. |

What the reader draws:

- The same frame as every figure: caption, cases, focus, panel, legend, text equivalent and view state, from the ids. Write no event handler.
- Links show at rest up to 12 boxes; above that, only the links of the box in focus.
- Bands first, then raw SVG, then links, notes, boxes and labels.
- The ground follows `kind`: quad-ruled for a system.

Budget, checked by `tack source check`:

- At most 24 boxes and 12 steps in a replay.
- At most 1,200 px tall.
- The check reports boxes that overlap, text that does not fit its box, an element outside the drawing, a link that crosses a box that is not one of its ends, and unknown ids. It counts raw shapes it cannot check.

## Worked example

The plan, five lines kept out of the document:

1. Question: what happens between running the update and the new release being active?
2. Claim: nothing outside staging/ changes until the gate passes.
3. Form: an authored Figure, because no component draws a pipeline across two places on disk.
4. Parts: the export, the gate, the pointer swap; the two directories as bands.
5. Cases: a replay of a good update, a lens for a failed gate.

The figure:

```mdx
<Figure
  id="update-pipeline"
  kind="system"
  title="Nothing outside staging/ changes until the gate passes"
  rule={{ title: "Left to right", text: "Each step runs only when the one before it passed." }}
  startWith={["gate"]}
  legend={{ dashed: "only when the checkout is clean" }}
  replays={[{ label: "A good update", steps: [
    { at: "export", note: "git archive into a clean tree." },
    { at: "gate", note: "The built release is run for real." },
    { at: "swap", note: "current moves to the new release." },
  ] }]}
  lenses={[{ label: "The gate fails", note: "Nothing outside staging/ changed.", focus: ["export"], broken: ["gate"], blocked: ["swap"] }]}
>
  <Drawing height={200}>
    <Band x={16} y={12} w={452} h={176} label="staging/<uuid>" />
    <Band x={484} y={12} w={228} h={176} label="~/.local/share/tack" />
    <Box id="export" x={32} y={60} label="git archive" detail="clean tree, no .git" />
    <Box id="gate" x={260} y={60} label="gate-release" detail="5 min cap" />
    <Box id="swap" x={500} y={60} label="swap current" tint={2} shape="sheet" />
    <Link from="export" to="gate" label="release/" />
    <Link from="gate" to="swap" label="passes" />
    <Note x={260} y={160} text="fails: the commit is held" to="gate" />
  </Drawing>
</Figure>
```
