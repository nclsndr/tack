# Write a Tack script

A script is a TypeScript module declared under `scripts` in the source's `tack.yaml`. It default-exports one `defineScript` definition imported from `@tackup/cli`. Tack provides that import at run time, from the Tack that runs the script: **never install `@tackup/cli`** (or the unrelated `tack` package) in a source, and do not add a `package.json` only for it. An installed copy is ignored when the script runs.

```ts
import { defineScript } from "@tackup/cli";

export default defineScript({
  args: {
    repo: { type: "string", description: "The repository, such as nclsndr/tack" },
    limit: { type: "number", default: 20 },
    state: { type: "string", choices: ["open", "closed"], default: "open" },
    labels: { type: "string", multiple: true, optional: true },
  },
  secrets: ["GITHUB_TOKEN"],
  run: async ({ args, secrets, log, fs, exec, fail }) => {
    const { stdout } = await exec("gh", ["pr", "list", "--repo", args.repo, "--json", "title"]);
    const prs: unknown[] = JSON.parse(stdout);
    if (prs.length === 0) fail(`No ${args.state} pull requests in ${args.repo}.`);
    await fs.writeJson("reports/prs.json", prs);
    log.info(`Saved ${prs.length} pull requests`);
    return { count: prs.length };
  },
});
```

## The definition

`defineScript` takes three options and checks them when the module loads. A typo such as `arg:` fails the run with `invalid_definition` and names the fix.

| Option    | Shape                                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------- |
| `args`    | `{ [name]: { type: "string" \| "number" \| "boolean", description?, default?, optional?, multiple?, choices? } }` |
| `secrets` | Names such as `["GITHUB_TOKEN"]`: uppercase, without the `TACK_` prefix                                           |
| `run`     | `async (context) => result`; return JSON data or nothing                                                          |

An argument is required unless it has a `default` or `optional: true`; `choices` restrict a string argument; `multiple: true` takes a list. A `default` must be a value the argument takes: of its type, one of its `choices`, and a list when `multiple: true`, or `defineScript` throws when the module loads. TypeScript infers `args` exactly from the declarations. Argument names are lower camel or kebab case.

An operator passes arguments after `--`: `tack script run report --project demo -- --repo nclsndr/tack --limit 5 --labels bug --labels ui`. A boolean takes `--dry-run` or `--no-dry-run`, and a camel-case name also answers to its kebab spelling. `tack script show report` prints the arguments, their defaults and the secrets, so write a `description` for every argument that is not obvious.

## The context

| Field     | What it does                                                                                                                                                                                                                                                                                                     |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `args`    | The validated arguments, with defaults filled in.                                                                                                                                                                                                                                                                |
| `secrets` | Each declared secret as a string, read from `TACK_<NAME>` in the environment or the state directory's `.env`.                                                                                                                                                                                                    |
| `log`     | `log(...)` or `log.debug`/`info`/`warn`/`error`; lines join the run log. `console.log` also works, as captured output, but unmasked.                                                                                                                                                                             |
| `fs`      | `read`, `readJson`, `write`, `writeJson`, `exists`, `list(glob)`, `remove`; relative paths resolve from `cwd`, `write` creates parent directories. `list` takes a glob, not a `tack.yaml` pattern: write `src/**` for all below `src`. In brackets, `[!a]` is any character but `a`.                             |
| `exec`    | `exec(command, args?, { cwd?, env?, allowFailure? })` runs one executable without a shell and returns `{ stdout, stderr, exitCode }`. It throws on a non-zero exit unless `allowFailure: true`. Write `exec("git", ["status"])`, not `exec("git status")`.                                                       |
| `cwd`     | The run's working directory: the selected project root, or the user's home with `--user`.                                                                                                                                                                                                                        |
| `signal`  | An `AbortSignal`, aborted when the operator cancels or the run times out. The abort stops a running `exec`. Clean up in `try`/`finally`: `fs` and a new `exec` still work, and Tack waits up to 5 seconds before it stops the run. `fs` calls do not stop by themselves, so a long loop checks `signal.aborted`. |
| `fail`    | `fail(message, details?)` ends the run with an expected failure the operator should read.                                                                                                                                                                                                                        |

Tack replaces every declared secret value with `<redacted>` in the script's `log` lines, its returned value, its `fail` message and details, its error messages, and the output of the commands it runs with `exec`: on screen, in the JSON result and in the history. `exec` still returns the real output to the script. The error of a failed `exec` quotes the start of the masked stderr: pass `allowFailure: true` to read the real output.

The rest is the author's responsibility, and is not masked: what the script prints with `console.log` or writes straight to the terminal, which shows the plain value and stays in the history; files; and what it passes to a command or sends elsewhere. **Print with `log`, never `console.log`, when a line may hold a secret.** Tack looks for the exact value, so an encoded or changed form, such as Base64, a part of it or a number made from it, is not masked either: a number in the returned value or in `fail` details shows its digits, while `log` lines, `exec` output and error messages are masked as text, digits included. Read secrets only from `secrets` inside `run`. An error that top-level code throws while the script loads is not masked: Tack looks the values up after the script loads, so a value read from `.env` there stays readable. Never take a secret as an argument: the history keeps arguments as typed.

All registered sources share one set of secrets, and a script can read all of Tack's `.env`, declared or not: declaring a secret says what the script needs, it is no permission.

## Outcomes

| Code                     | When                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `success`                | `run` returned JSON data or nothing.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `invalid_args`           | The run's arguments do not match the declarations; every problem is listed with its help.                                                                                                                                                                                                                                                                                                                                                        |
| `secret_missing`         | A declared secret has no value.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `expected_failure`       | `run` called `fail(message, details)`: the message is the run's message, and the details its failure value.                                                                                                                                                                                                                                                                                                                                      |
| `executed_defect`        | `run` threw, an error escaped it (a promise nobody awaited rejected, a callback threw), an `exec` exited non-zero, the result is not JSON, or the script called `process.exit`. The message says which; the run view's Error block, and the outcome's `details.error`, say where: the file and line in your source, that line with a caret, your own call frames and the causes. It is your script's failure, classed `domain`: the run exits 1. |
| `boundary_too_large`     | The result, or the `fail` details, is over 1 MiB of JSON.                                                                                                                                                                                                                                                                                                                                                                                        |
| `interrupted`            | The operator interrupted the run; `signal` aborted, and Tack waited for `finally` cleanup. The result's `finalization` says whether it completed.                                                                                                                                                                                                                                                                                                |
| `timeout`                | The run passed `--timeout`; `signal` aborted, which stops a running `exec`, and Tack waited for `finally` cleanup, as for `interrupted`.                                                                                                                                                                                                                                                                                                         |
| `invalid_definition`     | The module's default export is not a valid `defineScript` definition.                                                                                                                                                                                                                                                                                                                                                                            |
| `module_load_failed`     | The script module could not load: a syntax error, a throw at its top level, or a missing file it imports. The message opens with the file, line and column (`scripts/syntax.ts:5:27: Unexpected ;`), and the Error block shows that line.                                                                                                                                                                                                        |
| `dependency_unavailable` | A package the script imports is not installed in the source; the message names it. Install the source's dependencies.                                                                                                                                                                                                                                                                                                                            |
| `unexpected_worker_exit` | The worker ended without an outcome, other than by your `process.exit`: a signal stopped it (the message names it), or Tack failed.                                                                                                                                                                                                                                                                                                              |
| `cleanup_failed`         | After the run was cancelled or timed out, `run` threw an error of its own, for example because an `fs` call or an `exec` in `finally` failed. The abort's own error, from the `exec` it stopped or a request given `signal`, does not count. Or `run` returned but left work behind, such as a child process or a timer. The run view's `Termination` row, and `termination.reason` with `--json`, say `timeout` when the time limit stopped it. |

## Editor types

Run `tack script types --apply` in the source folder (or `tack script types SOURCE --apply`, the source by its label, registration ID or folder); it needs the scripts extension on, as `tack extension enable scripts` turns it. It writes `tack-env.d.ts`, the types of the API this Tack provides, and a `tsconfig.json` when the source has none, so the editor knows `@tackup/cli` and infers `args` and `secrets`. Commit both files, and run it again after upgrading Tack. An existing `tsconfig.json` is never changed: when it does not include `tack-env.d.ts`, the command warns (`types-stub-out-of-scope`) and you add it to `include`. Without `--apply`, it only previews.

## Dependencies and TypeScript

A script needs no `package.json`. When it imports other packages, give the source a `package.json` listing them and install them in the source; Tack checks that each declared dependency is installed before it runs a script, and never installs anything itself. A script that imports `node:` modules needs `@types/node` installed for editor types only.

Scripts run on Node or Bun with the same TypeScript: a type imported as a value, extensionless relative imports, enums and JSON imports all work.
