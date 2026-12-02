# @tackup/extension-docs

`@tackup/extension-docs` is the docs extension of Tack: it attaches the docs registered sources
declare to a project, mounts them, and searches and serves them with the reader. It depends on
`effect`, `@tackup/definitions` and `@tackup/reader` only. It reads and changes Tack state through
the docs host the core implements, and runs its commands on the extension host, so it imports
nothing from the CLI. The user docs are on [tackup.dev](https://tackup.dev/docs/).

## Layout

| Path              | Holds                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------- |
| `src/index.ts`    | What the core loads while docs is on: its commands and slots                           |
| `src/commands.ts` | The `docs` commands, and the outcome each run reports                                  |
| `src/failure.ts`  | How a docs failure reads in the envelope                                               |
| `src/docs*.ts`    | The use cases: attach, detach, configure, inspect, target, the doctor check            |
| `src/explorer.ts` | The explorer rows of docs: what a project holds, and what a row opens                  |
| `src/slots.ts`    | What docs puts in the core's slots: mounts, status, check rules, explorer rows, doctor |
| `src/reader/`     | Search, the reader cache, the icon lookup and the figure check                         |
| `src/services/`   | The reader services                                                                    |
| `src/platform/`   | Their live layers, over the reader                                                     |
| `src/views/`      | The text views, over the core's view kit                                               |
| `builtin/`        | Its built-in source: the skills and guide sections linked while it is on               |

## Test

```sh
bun --bun vitest run packages/extension-docs apps/cli/test/docs-
```
