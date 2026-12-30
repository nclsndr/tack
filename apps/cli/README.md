# @tackup/cli

> [!WARNING]
> Tack is in alpha. Commands, file formats and the script API change often, and a minor version can
> break your setup. Read the [release notes](https://github.com/nclsndr/tack/releases) before you
> upgrade.

The `tack` executable. It publishes to npm as `@tackup/cli`; its `bin` is `dist/main.js`. The
documentation for using Tack is on [tackup.dev](https://tackup.dev/docs/): start with
[Get started](https://tackup.dev/docs/getting-started), then the
[commands](https://tackup.dev/docs/reference/commands) and the reference pages, such as the
[source format](https://tackup.dev/docs/reference/tack-yaml) and the
[automation contract](https://tackup.dev/docs/reference/automation).

## Run and build

From the repository root, run the checkout's CLI from source with `bun tack`. Give every run that
tests Tack itself a throwaway home and state directory, as [CONTRIBUTING.md](../../CONTRIBUTING.md#run-your-changes)
shows, so it never touches your real `~/.tack` or agent harness folders.

```sh
bun run --cwd apps/cli build       # dist/main.js and dist/builtins
bun run --cwd apps/cli typecheck
bun --bun vitest run apps/cli      # this package's tests
```

`bun run install:local` at the root builds, packs and installs a checkout as the global `tack`.

## Layout

| Path           | Content                                                                                            |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `src/main.ts`  | The entrypoint.                                                                                    |
| `src/cli`      | Commands, routes and the text views.                                                               |
| `src/features` | One folder per feature, such as sources, choices, reconciliation, extensions, profiles and doctor. |
| `src/domain`   | The domain model and the JSON payload schemas.                                                     |
| `src/platform` | State, the file system, Git, bundles and processes.                                                |
| `src/builtins` | The built-in source and its skills, copied into `dist/builtins` and shipped with each release.     |
| `test`         | System, host, unit and repository tests, and the shared support in `test/support`.                 |

The `tack-cli-architecture` skill in [.ai/skills](../../.ai/skills/tack-cli-architecture) explains
where code goes. The `maintain-tack` skill in [.ai/skills](../../.ai/skills/maintain-tack/SKILL.md)
names the built-in skills and [website docs](../website/docs/docs) pages that a change to a command,
a flag, an output or the source format updates in the same pull request.
