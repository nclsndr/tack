# Resource metadata and dependencies in detail

A resource may carry Tack metadata in its `metadata.tack` YAML string, which a skill or an agent holds in its frontmatter:

```yaml
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: opt-in
    projects: [PROJECT]
    dependencies:
      - quality-tools:skill:git
      - base-skills:skill:lint
```

A hook is JSON, so its `metadata.tack` is the same YAML as one JSON string: `"metadata": { "tack": "version: 1\ndependencies:\n  - base-skills:skill:lint\n" }`.

`activation` sets default selection for projects and `user-activation` for the user. Both accept `default` or `opt-in`; omitted, projects get `default` and the user gets `opt-in`. A hook that omits `activation` is `opt-in` for projects too. `projects` limits default selection to the named projects and does not restrict the user. An explicit pick wins in its own namespace, then an enabled profile that names the resource.

Dependencies are declared per resource, in `metadata.tack.dependencies`; `depends-on` in the source's `tack.yaml` is the source-level allow list. A required dependency is selected with its requester even when opt-in, and excluding it blocks the requester. See [the worked source](worked-source.md) for matching declarations and frontmatter.

Each edge is one `source:kind:name` reference, as `tack catalog` prints it: the label of the source, the kind (`skill` or `agent`; a hook can have dependencies but cannot be one) and the name. Write the source by its label, its own source included, never by registration ID. Every edge is required: a selected resource brings every resource its edges name, opt-in ones included, and an edge that cannot resolve blocks it. An edge that is not such a reference quarantines its resource with `skill-metadata-dependency-invalid` (`agent-metadata-invalid` for an agent, `hook-metadata-invalid` for a hook). These rules decide where an edge resolves:

1. An edge looks only in the source its label names, so a resource of the same name elsewhere leaves it missing.
2. A resource may depend on a resource in its own source.
3. It may depend on another source's resource only when its own source lists that source's label in `depends-on`.
4. Two registered sources with the label an edge names block it: give each its own `name`.
5. A declared source that is not registered, or not healthy, blocks the edge. An unregistered source is `source-unregistered`: fix it with `tack source add`. While a registered source cannot be read, its label is unknown, so the reason is `source-unhealthy` and lists that source's path: fix it with `tack source check <path>`.

`tack source check` applies these rules to every edge, before registration too. Checked by path, it sees only the source folders passed to it: pass each declared source's folder with the source. Checked by label, it resolves the declared sources from the registrations. It reports an edge that names no single resource at its line, as `dependency-missing`, `dependency-quarantined`, `dependency-source-undeclared` or `dependency-ambiguous`, each an error. An edge to a declared source missing from the check (`dependency-source-unchecked`, which names it) or that cannot be read (`dependency-source-unhealthy`) is a warning. An edge is ambiguous only when two sources carry its label. A check by path sees that only when both folders are among its targets; a check by label sees every registered source.
