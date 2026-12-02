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

| File                    | Holds                                                              |
| ----------------------- | ------------------------------------------------------------------ |
| `src/command.ts`        | Specs, write reach and modes, help groups and rows, `previewApply` |
| `src/implementation.ts` | The implementation contract and `implementFor`                     |
| `src/extensions.ts`     | The extension list, its manifests and state slices                 |
| `src/docs-slice.ts`     | The docs slice of a project record: attachments and destination    |
| `src/identity.ts`       | Portable names and source registration IDs, shared with the core   |
| `src/extension-host.ts` | The host extension commands run on, and foreground sessions        |
| `src/docs-host.ts`      | What the core lets the docs extension read and change              |
| `src/slots.ts`          | The slots an extension fills: mounts, status, check and doctor     |
| `src/view-kit.ts`       | The text view helpers the core lends an extension's views          |

## Test

```sh
bun --bun vitest run packages/definitions
```
