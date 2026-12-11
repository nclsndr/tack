# More figure rules

The rules of `write-reader-figures` that only one form needs, where a figure should be bold, and how to derive its data from code.

## `System`: links follow the data

Links follow the data. In a `System`, write each link the way the data or the request moves, so the drawing reads as a path. A consumer reads from a queue: the link goes from the queue to the consumer (`redis -> worker-core: XREADGROUP`), not from the consumer to the queue. An answer to the link before it, such as an acknowledgement, is `kind: "reply"`; a task queue is `kind: "async"`. The check cannot know the direction of data: you must.

## `Schema`: a role is a lens

A role is a lens. In a `Schema`, give each role a lens with `access` (`"public.*": "read"`, `"ops.job_logs": "write"`); a table it does not list is `none`. `write` covers insert, update and delete: when a role may only insert, say so in the lens note. Do not keep a grants table beside the figure. A replay is worth adding only for a real query; the roles are the cases. Write keys as `ref` on the column, so the relation ends on that column; use `links` only for a relation with no foreign key, and say so in its label. A domain model is a `Schema` whose columns have no `type`: entities, their attributes, verbs with a `cardinality`.

## Be bold where it pays

The timid defaults are three boxes in a row, a figure that restates its table, one figure of the whole system, generic verbs on links, and an ASCII drawing. Each is a sign the claim is missing. Spend the boldness on the one thing the viewer must see: the barrier between two sibling tiers, the port where two layers meet, the step where a command crosses into a new tier. Make sure the resting state, before any click, already answers the main question.

## Derive, do not type

Relations that exist in code or data come from a script, not from memory. Generate a data module next to the document and import it:

```mdx
import { links } from "./cli-imports.ts";

<ArchitectureMap id="cli-architecture" title="..." rule={{ title: "...", text: "..." }} tiers={[...]} links={links} />
```

The data module exports literal data (`export const links = [...]`). The figure check reads it without running anything, so keep it literal: no function calls, no computed values. Write the generator script beside the page and rerun it when the code changes.
