## Docs folders

A folder of Markdown is docs. Each folder of PATH that holds docs is its own source, such as `{"version": 1, "name": "handbook", "docs": [{"name": "handbook", "path": "."}]}` for `PATH/handbook`. Markdown at the top of PATH and nothing else makes PATH itself the docs folder, `"docs": [{"name": "NAME", "path": "."}]`. A docs name other than its folder's goes into the same JSON. Attaching docs to a project comes after setup, as the `use-tack-docs` skill says.
