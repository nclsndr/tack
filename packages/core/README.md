# @tackup/core

`@tackup/core` holds Tack's script API, the one entrypoint `@tackup/core/script-api`
(`src/script-api.ts`). It is what script authors write against, and it imports nothing. Tack ships
it as `@tackup/cli`, and the script worker provides that import at run time, so a source never
installs it. It is a private workspace package.

The author guide is the built-in
[script API reference](../extension-scripts/builtin/skills/author-tack-scripts/references/script-api.md),
and the [scripts reference](https://tackup.dev/docs/reference/scripts) on the website covers run
targets, arguments, secrets, outcomes and history. How a run executes a script lives in the scripts
extension: see its [README](../extension-scripts/README.md#how-a-run-works).

## Test

```sh
bun --bun vitest run packages/core
```

`test/script-api.test.ts` covers `defineScript` and how the worker recognizes a definition, and
`test/script-api.types.ts` the types an author's editor infers.
