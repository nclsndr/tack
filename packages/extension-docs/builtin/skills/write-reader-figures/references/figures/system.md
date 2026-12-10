# `System`

Generated from the reader's component contracts. Do not edit by hand. No prop takes a position, a size or a colour: the reader draws every figure from meaning.

Answers: Which parts run and what do they send each other? What happens when one fails?

| Prop | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Unique in the document. A short lowercase slug. |
| `title` | Yes | The claim, as a sentence of at least 4 words. Never a topic such as "Release layout". |
| `summary` | No | One or two sentences under the caption, in plain text: Markdown is not rendered there. |
| `rule` | No | `{ title, text }`: how to read it, such as "Links follow the data". |
| `startWith` | No | Node ids offered as entry points. |
| `nodes` | Yes | The parts that run, and what they touch. Kinds: `service`, `store`, `queue`, `external`, `actor`, `artifact`. |
| `groups` | No | `{ id, label, parent? }`: a boundary such as a host, a network, a trust zone or a process. A group may sit inside one other group. |
| `links` | Yes | `{ id?, from, to, label, kind? }`. The label is required: what moves, or what is done. Kinds: `call`, `async`, `reply` (default `call`). A link points the way the data or the request moves. |
| `replays` | No | `{ id?, label, steps: [{ at: id or [ids], note, broken?: [ids] }] }`. A step names the nodes and links it passes through. |
| `lenses` | No | `{ id?, label, note, focus: [ids], broken?: [ids] }`: a failure, a role or a moment. Ids name nodes and links. |
| node | | `{ id, label, kind, detail?, lines?, about?, group? }`. `detail` is one short line. `lines` are up to 6 mono lines inside the box: table names, sub-parts, settings. `about` shows in the panel when the node is pinned. |

What the reader draws:

- Shapes by kind: a service is a plain box, a store a cylinder, a queue a box with slots, an external part a dashed outline, an actor a pill, an artifact a sheet with a folded corner. The legend lists the shapes in use.
- Groups are labelled regions with a dashed border, tinted in order.
- Every link at rest, as a curve with its label on it. The kind sets the line and never changes: `call` solid, `async` dashed, `reply` dotted. Focus and cases change the ink, not the line.
- Box positions come from a layered layout that respects groups. Left to right when the whole drawing fits the column with text at full size, top to bottom otherwise, then the same with link labels on two lines. A link that would cross a box bows out around it.
- A step or a lens inks the nodes and links it names and fades the rest; broken parts are struck in red and their links end in a stop mark.
- The ground is quad-ruled paper by default.

Budget, checked by `tack source check`:

- At most 12 nodes, 6 lines in a node and 12 steps in a replay.
- Every link has a label; every node is in a link.
- Text is never drawn under 11 px. A drawing that fits no way is reported and scrolls sideways; at most 1,200 px tall.

## Worked example

The plan, five lines kept out of the document:

1. Question: how does one parcel event reach the database, and what happens when a part is down?
2. Claim: an event leaves Redis only after Postgres has it.
3. Form: System, because the question is what runs and what it sends.
4. Parts: the feed, the collector in its untrusted worker, the stream, the consumer, Postgres. The backfill job is left out.
5. Cases: a replay of one event, a lens for Postgres down.

The figure:

```mdx
<System
  id="capture-path"
  title="An event leaves Redis only after Postgres has it"
  rule={{ title: "Links follow the data", text: "A link points the way an event moves." }}
  startWith={["redis"]}
  groups={[{ id: "browser", label: "worker-browser (untrusted)" }]}
  nodes={[
    { id: "feed", label: "Carrier tracking feed", kind: "external" },
    { id: "collector", label: "collector", kind: "service", detail: "headless browser + WebSocket", group: "browser" },
    { id: "redis", label: "Redis stream", kind: "queue", detail: "about 1 day at 3 GB" },
    { id: "consumer", label: "worker-core", kind: "service", detail: "consumer" },
    { id: "pg", label: "Postgres", kind: "store", lines: ["public.parcel_events"] },
  ]}
  links={[
    { id: "capture", from: "feed", to: "collector", label: "parcel events" },
    { id: "xadd", from: "collector", to: "redis", label: "XADD" },
    { id: "read", from: "redis", to: "consumer", label: "XREADGROUP" },
    { id: "insert", from: "consumer", to: "pg", label: "INSERT" },
    { id: "ack", from: "consumer", to: "redis", label: "ack + delete", kind: "reply" },
  ]}
  replays={[
    { label: "One event", steps: [
      { at: ["feed", "capture", "collector"], note: "The collector receives the event." },
      { at: ["xadd", "redis"], note: "It waits in the stream." },
      { at: ["read", "consumer", "insert", "pg"], note: "The consumer inserts it." },
      { at: ["ack"], note: "Only then is the entry acknowledged and deleted." },
    ] },
  ]}
  lenses={[
    { label: "Postgres down", note: "Capture continues. Events wait in Redis.", focus: ["collector", "xadd", "redis"], broken: ["pg", "insert"] },
  ]}
/>
```
