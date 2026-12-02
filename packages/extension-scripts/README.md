# @tackup/extension-scripts

`@tackup/extension-scripts` is the scripts extension of Tack: it runs and describes the scripts
registered sources declare, keeps their run history, and writes the editor types a source's scripts
import. It depends on `effect`, `@tackup/definitions`, `@tackup/core`, `picomatch` and Sucrase only.
It reads Tack state through the scripts host the core implements, runs its commands on the extension
host, and implements the execution services over what the core tells it of the running Tack, so it
imports nothing from the CLI. The user docs are on [tackup.dev](https://tackup.dev/docs/).

## Layout

| Path                   | Holds                                                                    |
| ---------------------- | ------------------------------------------------------------------------ |
| `src/index.ts`         | What the core loads while scripts is on: its commands and slots          |
| `src/commands.ts`      | The `script` commands, and the outcome each run reports                  |
| `src/types-command.ts` | `tack types`                                                             |
| `src/failure.ts`       | How a script failure reads in the envelope                               |
| `src/execution.ts`     | The use cases: run, describe, and list, show and clear the history       |
| `src/script-types.ts`  | The editor types stub and the `tsconfig.json` beside it                  |
| `src/slots.ts`         | What scripts puts in the core's slots: the doctor check of the runs      |
| `src/services/`        | The execution services                                                   |
| `src/platform/`        | Their live layers: the worker, its supervisor and the run history        |
| `src/views/`           | The text views, over the core's view kit                                 |
| `builtin/`             | Its built-in source: the skills and guide sections linked while it is on |

## Test

```sh
bun --bun vitest run packages/extension-scripts apps/cli/test/scripts- apps/cli/src/cli/routes/script.test.ts
```
