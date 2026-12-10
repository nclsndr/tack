# Decisions and non-goals

The current shape and its design questions are recorded in [pull request #65](https://github.com/nclsndr/tack/pull/65). Its rule: **add a capability through the existing structure, not beside it.** Structure and readability come before line count.

## Decisions to keep

- **One definition per command, in two halves.** A spec (`defineCommand` from `@tackup/definitions`) in `cli/commands` and an implementation (`implement`: run and view) in `cli/routes`, beside the views it references; [command-lifecycle.md](command-lifecycle.md) has the steps. The view stays out of the spec, because the spec lives in `commands` (or in `@tackup/definitions` for an extension) and `commands` may not import `human`. An extension's implementation lives in its package and runs on the extension host, which hands it state through the extension's own host service; the core loads the package only while the extension is on.
- **A failed payload decode falls back to the generic view.** It is not a defect: a defect would turn a successful `--json` run into an internal error. The decode tests catch drift instead.
- **The mode is derived from the write reach.** A spec declares what one run writes (`nothing`, `intent`, `files`, `receipt`, `builtin-links`, `script`, `interactive`), and the mode follows; the spec type refuses a `files` command without `--apply` and plan and applied slots. Each half of an add and remove pair does its whole job, so both preview, and a test asserts that paired specs share a mode. Linking only Tack's built-in skills at user level, as `init`, `extension enable` and `extension disable` do, is the one at-once write of links.
- **A tag spells its command path.** The operator's word names the tag, the family files and the route table. A path is declared only for `state clean --pending` and the hyphenated profile words.
- **One refusal for a bare selector outside every project.** `bareSelectionRefusal` names the flags each command accepts. Target selection returns the selector it resolved beside the one requested; only the requested one reaches `--json`.
- **One target shape is reused, not unified.** `ManagedTarget` reuses `ManagedLinkTarget`. A new `Target` type beside the stored schemas would add a shape; `RunTarget` is its own persisted contract and `AdapterLayoutTarget` stays narrow because `domain/links` imports `domain/adapters`.
- **A module's folder is what it is, not who calls it.** `envelope` holds the public envelope and every mapping onto it, failures and successes alike; `routes` holds only routes.
- **The explorer runs the commands' use cases.** It checks its whole batch before the first write and refuses what `pick` refuses, in its preview as well as on apply.
- **A use case that spans several features gets its own folder.** `source add` lives in `features/registration`, because `features/sources` is a leaf that many folders read and the flow needs the snapshot, which imports `sources`. `source remove` sits in `features/removal` for the same reason.
- **Tests of several workspaces share their helpers through `@tackup/test-kit`.** A test helper that the CLI, the docs reader and the extensions all need has no home in a folder of an existing package: a workspace may not import another's files by path, and `@tackup/definitions` is closed to I/O. The kit is a private dev dependency that only tests import. The root `test/` folder is the private workspace `@tackup/test` for the same reason: it gets a charter row and declares the packages its checks import.
- **A pending link journal is an input to the profile preflight.** `recoverAfterPreflight` recovers it only after the plan passes; it is not folded into `previewOrApply`, whose callers recover before they plan.

## Weighed and declined

| Idea | Why not |
| --- | --- |
| The state location as an Effect service | It is read at render time, in the error handler and by `docs serve` after the route returns. A forgotten provide would replace an argument that cannot be forgotten. `StateOptions` carries one directory value instead. |
| One plan type for harness links and docs mounts | Partly done: a docs mount is a `mount` link owned by docs, the core plans every mount, and every payload reports one `pendingRemovals` list and owner-tagged `mounts`, so the core names no extension. Reconciliation units and mount plans stay apart: a mount has no adapter, and `keep` has no harness-link counterpart. |
| One list of every diagnostic code | It adds a large module and a runtime failure for a code built from a template. Worth doing as its own change before a stable release. |
| One shared YAML parser for the CLI and the docs reader (`packages/docs`) | It needs an exception to the layer rule or a new package; `apps/cli/test/source/yaml-parsers-agree.unit.test.ts` holds the two copies to one verdict. |

## Non-goals

These stay out unless a concrete problem asks for them:

- splitting long files for length alone;
- re-cutting the CLI by capability instead of by layer;
- porting the docs reader's browser code to Effect (its engine and corpus run in Effect);
- a service in front of `FileSystem`;
- fewer tests, or a looser coverage budget, to make a change fit.
