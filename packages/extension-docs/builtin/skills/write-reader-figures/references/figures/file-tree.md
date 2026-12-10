# `FileTree`

Generated from the reader's component contracts. Do not edit by hand. No prop takes a position, a size or a colour: the reader draws every figure from meaning.

Answers: What is on disk, what points where, and what is temporary?

| Prop | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Unique in the document. A short lowercase slug. On the fence line or on the wrapper. |
| `title` | Yes | The claim, as a sentence of at least 4 words. Never a topic such as "Release layout". On the fence line or on the wrapper. |
| `summary` | No | One or two sentences under the caption, in plain text: Markdown is not rendered there. |
| `rule` | No | `{ title, text }`: how to read the tree, such as "Arrows are symlinks". Wrapper only. |
| `startWith` | No | Entry ids offered as entry points. Wrapper only. |
| `lenses` | No | `{ id?, label, note, focus?: [entry ids], present?: [entry ids] }`: a moment. `present` names the `[temp]` entries that exist in it; the others are stamped absent. Wrapper only. |
| `source` | No | Never written by hand: the reader fills it from the `tree` fenced block. |
| line | | One entry per line, two spaces per level. `name/` is a directory. `name -> target` is a symlink, resolved from the link's own directory. `# text` is the note. `[key]` emphasises, `[temp]` marks an entry that exists only sometimes, `[12 MB]` is a size. `...` stands for entries left out. |
| entry id | | Its path from the top-level entry: `~/.local/share/tack/current`. A trailing slash is optional. |

What the reader draws:

- Write a fenced block with the language `tree`, in `.md` or `.mdx`, with `id` and `title` on the fence line after the language. Wrap it in `<FileTree>` only for a rule, entry points or lenses.
- One row per entry on ruled lines, names in mono, directories in semibold, key entries boxed, temporary entries dashed.
- A symlink whose target is in the tree gets an arrow in a lane right of every name, ending on the first link its path passes through. Focus on an entry inks it, its chain of links and what points at it.
- Notes in an aligned column, at most two lines. Sizes right-aligned with bars to scale with the largest.
- The ground is ruled-lines by default.

Budget, checked by `tack source check`:

- At most 60 entries. Fold the rest into `...`.
- At most 1,200 px tall at column width: about 50 rows.
- Indentation in two spaces; a tab or an odd indentation is reported with its line.

## Worked example

The plan, five lines kept out of the document:

1. Question: after an update, what is on disk, what points at what, what is temporary?
2. Claim: an update swaps one symlink, current; the releases never change.
3. Form: FileTree, because the question is what is on disk.
4. Parts: the bin link, the pointers, one release with its sizes, the temporary entries.
5. Cases: one lens per moment: during an update, after a rollback.

The figure:

````mdx
<FileTree
  id="release-on-disk"
  title="An update swaps one symlink, current; the releases never change"
  rule={{ title: "Arrows are symlinks", text: "An arrow ends where the link resolves on disk." }}
  startWith={["~/.local/bin/tack"]}
  lenses={[
    { label: "During an update", note: "staging/ and update.lock exist until the gate passes.", present: ["~/.local/share/tack/staging/", "~/.local/share/tack/update.lock"] },
    { label: "After a rollback", note: "current points at the older release and hold exists.", present: ["~/.local/share/tack/hold"], focus: ["~/.local/share/tack/current"] },
  ]}
>

```tree
~/.local/
  bin/
    tack -> ../share/tack/current/bin/tack   # created once, never rewritten
  share/tack/
    current -> releases/0.1.0+g1cfcfc7       # the pointer an update swaps [key]
    releases/
      0.1.0+g1cfcfc7/                        # one immutable release [306 MB]
        bin/tack                             # Bun plus the bundled CLI [69 MB]
        node_modules/.bun/                   # production dependencies [237 MB]
        ...
    hold                                     # after a gate failure or a rollback [temp]
    update.lock                              # only during an update [temp]
    staging/                                 # only during an update [temp]
```

</FileTree>
````
