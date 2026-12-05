# Resource metadata and dependencies in detail

The main skill says where Tack reads metadata and why a dependency may block a resource. This reference holds the metadata keys and the rules that decide where a dependency edge resolves.

Skills and commands may carry Tack metadata in the `metadata.tack` YAML string of their frontmatter:

```yaml
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: opt-in
    projects: [PROJECT]
    dependencies:
      - kind: skill
        name: git
      - kind: skill
        name: lint
        source: base-skills
```

`activation` sets default selection for projects and `user-activation` for the user. Both accept `default` or `opt-in`; omitted, projects get `default` and the user gets `opt-in`. `projects` limits default selection to the named projects and does not restrict the user. An explicit pick wins in its own namespace, then an enabled profile that names the resource.

Dependencies are declared per resource, in `metadata.tack.dependencies`. `depends-on` in the source's `tack.yaml` is the source-level allow list: a resource may always depend on its own source, and on another source only when its source lists that source's label in `depends-on`. Declare the source relationship explicitly before adding a cross-source edge. See [the worked source](worked-source.md) for matching declarations and skill frontmatter.

An edge names a `kind` (`skill` or `command`) and a `name`, and optionally a `source`. Every edge is required: a selected resource brings every resource its edges name, opt-in ones included, and an edge that cannot resolve blocks it. An edge takes no other key; one that still carries `optional` quarantines its resource with `skill-metadata-dependency-invalid` (`command-metadata-invalid` for a command): remove the key, or remove the edge. These rules decide where an edge resolves:

1. A resource may depend on a resource in its own source.
2. It may depend on another source's resource only when its own source lists that source's label in `depends-on`.
3. An edge without `source` looks in its own source first, then in the declared sources. Several matches block the requester: add `source: LABEL` to the edge.
4. An edge with `source` must name its own source or a declared one.
5. A declared source that is not registered, or not healthy, blocks the edge. An unregistered source is `source-unregistered`: fix it with `tack source add`. While a registered source cannot be read, its label is unknown, so the reason is `source-unhealthy` and lists that source's path: fix it with `tack source check <path>`.

`tack source check` applies these rules to every edge, before registration too. Checked by path, it sees only the source folders passed to it: pass each declared source's folder with the source. Checked by label, it resolves the declared sources from the registrations. It reports an edge that names no single resource at its line, as `dependency-missing`, `dependency-quarantined`, `dependency-source-undeclared` or `dependency-ambiguous`, each an error. An edge that resolves nowhere in the check while a declared source is missing from it (`dependency-source-unchecked`, which names it) or cannot be read (`dependency-source-unhealthy`) is a warning. An edge that resolves is not checked against a missing source, which could still make it ambiguous: pass every declared source.
