# `ArchitectureMap`

Generated from the reader's component contracts. Do not edit by hand. No prop takes a position, a size or a colour: the reader draws every figure from meaning.

Answers: How is the code organised, what may use what, and which parts does a command pass through?

| Prop | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Unique in the document. A short lowercase slug. |
| `title` | Yes | The claim, as a sentence of at least 4 words. Never a topic such as "CLI architecture". |
| `summary` | No | One or two sentences under the caption, in plain text: Markdown is not rendered there. |
| `rule` | Yes | `{ title, text }`: the one rule that position encodes, such as "Imports point down". |
| `tiers` | Yes | Top to bottom. Each entry is a tier, or an array of two sibling tiers that share one band. |
| `links` | Yes | `{ from, to, label? }`: `from` uses `to`. Each end is a node id or a tier id. Import it from a generated data file when it comes from code. |
| `barriers` | No | `{ between: [tierId, tierId], label }` for two sibling tiers that must not use each other. Drawn as a wall. |
| `startWith` | No | Node ids offered as entry points. Two to four. |
| `replays` | No | `{ id?, label, steps: [{ at: nodeId, note }] }`: a real command or request, step by step. |
| `lenses` | No | `{ id?, label, note, focus: [ids], blocked?: [ids] }`: a named subset in focus, such as a failure or a role. |
| tier | | `{ id, label, path?, note?, nodes }`. `path` and `note` show in the tier's margin. |
| node | | `{ id, label, detail?, about? }`. `detail` is one short line under the label (a path, a role). `about` shows in the panel when the box is pinned. |

What the reader draws:

- Tiers as bands, top to bottom. The margin of a band shows its label, path, note and a `uses` line computed from the links.
- Boxes of one tier share one size and fill balanced rows. A label that repeats the tier path drops it: `features/status` in `features/` prints as `status`.
- Sibling tiers share a band; a barrier draws a wall between them with its label.
- No link at rest. Pointing at a box or focusing it shows its links: uses solid, used by dashed, one further hop muted. Click or Enter pins it.
- A box with more than 24 links in one direction draws one bundle per tier, with a count; the panel lists every link.
- The ground is quad-ruled paper by default.

Budget, checked by `tack source check`:

- At most 60 boxes and 8 tier rows.
- At most 12 steps in a replay.
- At most 1,200 px tall at column width.
- A link that points up, or crosses a barrier, is drawn in the warning style and reported.

## Worked example

The plan, five lines kept out of the document:

1. Question: where does code belong in this web app, and what may a page touch?
2. Claim: a page never reads the database; it asks an API route, which owns every query.
3. Form: ArchitectureMap, because the question is what may use what.
4. Parts: the folders of src/ in four tiers; API and jobs as siblings with a barrier.
5. Cases: one replay, placing an order, from the page to the row.

The figure:

```mdx
import { links } from "./web-imports.ts";

<ArchitectureMap
  id="web-architecture"
  title="A page never reads the database: it asks an API route, which owns every query"
  summary="Each box is one folder of src/. The links come from the import graph."
  rule={{ title: "Imports point down", text: "An import points down the map or stays inside its tier." }}
  tiers={[
    { id: "pages", label: "Pages", path: "pages/", note: "what the browser loads", nodes: [
      { id: "pages-home", label: "pages/home" },
      { id: "pages-account", label: "pages/account", detail: "signed in only" },
    ] },
    [
      { id: "api", label: "API", path: "api/", note: "route handlers", nodes: [
        { id: "api-orders", label: "api/orders", about: "The only writer of orders." },
      ] },
      { id: "jobs", label: "Jobs", path: "jobs/", note: "scheduled work", nodes: [
        { id: "jobs-billing", label: "jobs/billing" },
      ] },
    ],
    { id: "data", label: "Data", path: "db/", note: "queries and schema", nodes: [
      { id: "db-orders", label: "db/orders" },
    ] },
  ]}
  barriers={[{ between: ["api", "jobs"], label: "share nothing but the database" }]}
  links={links}
  startWith={["pages-account", "api-orders"]}
  replays={[
    { id: "place-order", label: "Place an order", steps: [
      { at: "pages-account", note: "The form posts to /api/orders." },
      { at: "api-orders", note: "Validates the order and opens a transaction." },
      { at: "db-orders", note: "Inserts the order row." },
    ] },
  ]}
/>
```
