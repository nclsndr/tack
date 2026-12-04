# `Chart`

Generated from the reader's component contracts. Do not edit by hand. No prop takes a position, a size or a colour: the reader draws every figure from meaning.

Answers: How much, how many, when comparing sizes is the point?

| Prop | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Unique on the page. A short lowercase slug. |
| `title` | Yes | The claim, as a sentence of at least 4 words. Never a topic such as "Release layout". |
| `data` | Yes | `{ label, value }` per bar, in order. `value` is a finite number; never invent one. |
| `unit` | No | Shown after every value, such as `s` or `MB`. |
| `scenarios` | No | `{ id, label, multiplier }`: alternatives that scale every value, such as a slower network. The first shows first. |

What the reader draws:

- One horizontal bar per value, in order, with its label and value; pointing at a bar selects it.
- A scenario switch, a multiplier and a linear or square-root scale, kept in the view state.
- A few values of different units, or values a reader must look up, stay a Markdown table.

Budget, checked by `tack source check`:

- Every value has a label and a finite number.

## Worked example

The plan, five lines kept out of the page:

1. Question: what makes a sync slow?
2. Claim: large folders dominate the time a sync takes.
3. Form: Chart, because the point is how the sizes compare.
4. Parts: three folder sizes, measured.
5. Cases: a scenario for a network home folder.

The figure:

```mdx
<Chart
  id="sync-time"
  title="Large folders dominate the time a sync takes"
  unit="s"
  data={[
    { label: "10 skills", value: 0.4 },
    { label: "100 skills", value: 1.2 },
    { label: "1,000 skills", value: 9.8 },
  ]}
  scenarios={[
    { id: "laptop", label: "Laptop SSD", multiplier: 1 },
    { id: "network", label: "Network home folder", multiplier: 4 },
  ]}
/>
```
