# `Schema`

Generated from the reader's component contracts. Do not edit by hand. No prop takes a position, a size or a colour: the reader draws every figure from meaning.

Answers: Which tables or entities exist, how do they relate at the level of a column, and which role may read or write what?

| Prop | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Unique in the document. A short lowercase slug. |
| `title` | Yes | The claim, as a sentence of at least 4 words. Never a topic such as "Release layout". |
| `summary` | No | One or two sentences under the caption, in plain text: Markdown is not rendered there. |
| `rule` | No | `{ title, text }`: how to read it. |
| `startWith` | No | Table names offered as entry points. |
| `tables` | Yes | The tables, or the entities. A dotted name `schema.table` puts the table in the group `schema`; the card drops the prefix. |
| `groups` | No | `{ id, label, note? }` to name and describe a group, such as a Postgres schema. |
| `links` | No | `{ from, to, label, cardinality? }` for a relation that is not a foreign key. Ends are `schema.table.column` or `schema.table`. Cardinalities: `one-to-one`, `one-to-many`, `many-to-one`, `many-to-many`. |
| `lenses` | No | `{ id?, label, note, focus?: [tables], access?: { "<table or schema.*>": level } }`. `focus` shows which tables a concern involves; `access` shows what a role may do to each, a table it does not list is `none`; `write` covers insert, update and delete, so say "insert only" in the note. Levels: `read`, `write`, `read-write`, `none`. |
| `replays` | No | `{ id?, label, steps: [{ at: name or [names], note }] }`. A step names the tables, or `schema.table.column` columns, a query touches, in order. |
| table | | `{ name, note?, columns, unique? }`. `unique` lists column sets that are unique together, such as `[["depot", "observed_at"]]`. |
| column | | `{ name, type?, key?: "pk" | "unique", ref?: "schema.table.column", nullable?, note? }`. A `ref` is a foreign key to a declared table. A table whose columns have no `type` is an entity: give every column a type, or none. |

What the reader draws:

- A card per table: the name, then one row per column with its key mark (PK, FK, UQ), its name, `?` when nullable, its type right-aligned in mono and its note on a second line.
- An entity card is lighter: the name and its attributes, no type column.
- A foreign key is a curve from the row of the referencing column to the row of the referenced column, with a crow's foot at the many end and a bar at the one end. A link that is not a key is dashed and labelled; between entities it is solid, labelled with its verb and marked by its cardinality.
- Groups are labelled regions, tinted in order. Cards are packed to keep the figure short, tables that reference each other near each other, each group as one block.
- Focus on a table inks it, what it references and what references it, and the panel says so column by column.
- An access lens stamps each table with R, W or RW and hatches the tables the role may not touch. A focus lens keeps its tables inked and fades the rest.
- The ground is dot-grid paper by default.

Budget, checked by `tack source check`:

- At most 12 tables: split a larger schema by group. At most 12 steps in a replay.
- Every `ref` and link end names a declared table or column; every table has a column; no table is declared twice; SQL tables and entity cards are not mixed.
- Text is never drawn under 11 px. At most 1,200 px tall at column width.

## Worked example

The plan, five lines kept out of the document:

1. Question: which tables hold parcels, how do they join, and who may write them?
2. Claim: every parcel chains back to a depot, and only the collector writes events.
3. Form: Schema, because the question is tables, keys and roles.
4. Parts: depots, parcels, parcel_events and the job log they share a workflow with. auth is left out.
5. Cases: a lens per role, with access.

The figure:

```mdx
<Schema
  id="parcel-schema"
  title="Every parcel chains back to a depot, and only the collector writes events"
  rule={{ title: "A line ends on the column it references", text: "A crow's foot marks the many end." }}
  startWith={["public.parcels"]}
  groups={[{ id: "public", label: "public", note: "application data" }, { id: "ops", label: "ops" }]}
  tables={[
    { name: "public.depots", columns: [
      { name: "code", type: "text", key: "pk", note: "e.g. LYS1" },
      { name: "name", type: "text" },
    ] },
    { name: "public.parcels", columns: [
      { name: "id", type: "bigserial", key: "pk" },
      { name: "depot", type: "text", ref: "public.depots.code" },
      { name: "tracking_code", type: "text" },
      { name: "carrier", type: "text", nullable: true },
    ] },
    { name: "public.parcel_events", columns: [
      { name: "id", type: "bigserial", key: "pk" },
      { name: "parcel_id", type: "bigint", ref: "public.parcels.id", note: "on delete cascade" },
      { name: "kind", type: "text" },
      { name: "workflow_id", type: "text" },
    ] },
    { name: "ops.job_logs", columns: [
      { name: "id", type: "bigserial", key: "pk" },
      { name: "workflow_id", type: "text" },
    ] },
  ]}
  links={[
    { from: "ops.job_logs.workflow_id", to: "public.parcel_events.workflow_id", label: "same workflow, no FK" },
  ]}
  lenses={[
    { label: "collector", note: "Inserts parcels and their events, nothing else.", access: { "public.parcels": "write", "public.parcel_events": "write" } },
    { label: "worker-core", note: "Reads and writes public, writes ops.job_logs.", access: { "public.*": "read-write", "ops.job_logs": "write" } },
  ]}
/>
```

## Worked example: a domain model

The plan, five lines kept out of the document:

1. Question: where does a resource come from?
2. Claim: a resource exists only because a source declares it.
3. Form: Schema with entity cards, because the question is which things exist and how they relate.
4. Parts: the three terms from the glossary that answer it, with their attributes. Selection is left out.
5. Cases: none; the verbs carry it.

The figure:

```mdx
<Schema
  id="source-domain"
  title="A resource exists only because a source declares it"
  rule={{ title: "Read the verbs along the lines", text: "A crow's foot marks the many end." }}
  tables={[
    { name: "Source", columns: [{ name: "label" }, { name: "maintainers" }] },
    { name: "Resource declaration", columns: [{ name: "kind" }, { name: "declared path" }] },
    { name: "Resource", note: "identity: source, kind, name", columns: [{ name: "kind" }, { name: "name" }] },
  ]}
  links={[
    { from: "Source", to: "Resource declaration", label: "declares", cardinality: "one-to-many" },
    { from: "Resource declaration", to: "Resource", label: "covers", cardinality: "one-to-many" },
  ]}
/>
```
