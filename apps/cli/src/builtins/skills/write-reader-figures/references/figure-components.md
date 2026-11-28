# Figure components

Generated from the reader's component contracts. Do not edit by hand.
No prop takes a position, a size or a colour: the reader draws every figure from meaning.
Each component has a page with its props, what the reader draws, its budget and a worked
example. Read the page of the component you write.

- [`ArchitectureMap`](figures/architecture-map.md): How is the code organised, what may use what, and which parts does a command pass through?
- [`FileTree`](figures/file-tree.md): What is on disk, what points where, and what is temporary?
- [`System`](figures/system.md): Which parts run and what do they send each other? What happens when one fails?
- [`Schema`](figures/schema.md): Which tables or entities exist, how do they relate at the level of a column, and which role may read or write what?
- [`Figure`](figures/figure.md): Anything no component fits: a pipeline, a process tree, a one-off mechanism.
- [`Walkthrough`](figures/walkthrough.md): In what order do steps or decisions apply, when a reader follows them one at a time?
- [`Chart`](figures/chart.md): How much, how many, when comparing sizes is the point?

## Token classes

Classes a source may use in its own components, its MDX and the raw SVG of an authored figure.
The reader styles them in both appearances. Never write a colour value.

- Colours, for `bg`, `text`, `border`, `fill` and `stroke`: `paper`, `sheet`, `rule`, `rule-strong`, `ink`, `body`, `muted`, `faint`, `pen`, `pen-wash`, `red`, `red-wash`. For example `stroke-muted` or `fill-sheet`.
- Fonts: `font-mono`, `font-sans`.
- Grounds: `tack-ground-quad-ruled`, `tack-ground-ruled-lines`, `tack-ground-dot-grid`.
- Tints, inside a figure: `tack-tint-1`, `tack-tint-2`, `tack-tint-3`, `tack-tint-4`, `tack-tint-5`, `tack-tint-6`, `tack-tint-fill`, `tack-tint-edge`. Pick one with `tack-tint-N` and paint with `tack-tint-fill` and `tack-tint-edge`.
