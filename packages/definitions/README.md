# @tackup/definitions

`@tackup/definitions` holds the contracts that Tack's core and its first-party extensions share. It
depends on `effect` alone and imports nothing else from this repository, so the core reads it
whether an extension is on or off.

It holds:

- the closed list of extensions;
- the command builder's spec half, `defineCommand`: a command's tag, whether the core or an
  extension defines it, its grammar, write reach, payload schemas and help row, and the `--apply`
  grammar part, `previewApply`;
- `defineGroup`, a command group whose parent shares flags, such as `--project`, with each of its
  commands, or carries the help of a group without a bare command, such as `tack script`;
- the builder's implementation half, `implementFor`: what a run receives and returns, and its view,
  over the types a host names;
- the extension host, `ExtensionHost`: an extension command reads state through a handle, returns
  an outcome its spec's builders make or a foreground session, and fails with an
  `ExtensionFailure` or what its host raised;
- the docs host, `DocsHost`: what the core lets the docs extension read and change;
- the slots an extension fills in the core, `ExtensionSlots`, and the view kit its text views use.

## Layout

| Folder          | Holds                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| `src/command`   | The command builder: specs, grammar parts, write reach, help rows, the implementation contract            |
| `src/extension` | The extension list, manifests and state slices, the slots, the extension host, the view kit, every spec   |
| `src/docs`      | The docs extension's commands, payloads, settings and slice, the docs host, reviews, the reader engine    |
| `src/scripts`   | The scripts extension's commands, the scripts host, script declarations, runs, run history, type files    |
| `src/profiles`  | Each extension's part of a profile                                                                        |
| `src/sources`   | A source's root and the folders a docs walk skips (`@tackup/definitions/source-edges`), a source resource |
| `src/shared`    | Names and registration IDs, code-unit order, SHA-256 and the published package name                       |

`src/index.ts` is the package's entry point.

## Test

```sh
bun --bun vitest run packages/definitions
```
