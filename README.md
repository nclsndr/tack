<p align="center">
  <img src="apps/website/docs/public/favicon.svg" width="64" height="64" alt="">
</p>

<h1 align="center">Tack</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/@tackup/cli"><img src="https://img.shields.io/npm/v/@tackup/cli" alt="npm version"></a>
  <img src="https://img.shields.io/badge/Effect-4.1-000000" alt="Effect 4.1">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6" alt="TypeScript strict">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <a href="https://github.com/nclsndr/tack/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/nclsndr/tack/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status on main"></a>
</p>

<p align="center"><strong>The CLI your agents use to manage your skills and harness setup.</strong></p>

<p align="center">
  Tell your agent what you want. It runs Tack to combine your team's skills, hooks and docs with your own, and to put them where your harnesses read them, in each project and worktree.
</p>

<p align="center">
  Claude Code, Codex, Cursor, OpenCode, Pi, Copilot and more.
</p>

<p align="center">
  <a href="https://tackup.dev/docs/getting-started">Get started</a> ·
  <a href="https://tackup.dev/docs/">Docs</a> ·
  <a href="https://tackup.dev/features">Features</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

> [!WARNING]
> Tack is in alpha. Commands, file formats and the script API change often, and a minor version can
> break your setup. Read the [release notes](https://github.com/nclsndr/tack/releases) before you
> upgrade.

## Why Tack

A team's skills end up copied into each repository, each worktree and each laptop, and never reach
the CI runner. Working alone, you copy the same skills into each project and each new worktree, or
write a link script that covers one folder. You fix one copy and the others drift.

Tack combines your own sources with your team's into one setup. It keeps one copy of each skill,
where you maintain it, and links it where it is needed: into the agent harness each teammate uses,
into every project and worktree you register, and onto a CI runner or a remote agent from one bundle
file.

Your agent runs it. Tack links its own skills into each harness you turn on, and they teach your
agent the commands, so you ask in plain words: "link the team's review skill into this project".

| You write | What your agent harnesses get                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Skills    | A link in each harness's skills folder, for you across every project or for one project.                                        |
| Agents    | A link in Claude Code's agents folder, for you across every project or for one project.                                         |
| Hooks     | Entries in Claude Code's and Codex's settings files, only for the hooks you turn on.                                            |
| Docs      | A mount at `.tack/docs` in every worktree, a local browser reader and `tack docs search`.                                       |
| Scripts   | `tack script run NAME` in any registered project, with only the secrets the script declares and a run history.                  |
| Profiles  | A reviewed set to turn on beside your own picks, or to fix a project to exactly, carried to another machine in one bundle file. |

Docs and scripts are extensions, turned on with `tack extension enable docs` or `scripts`. Apart from
`tack init` and these switches, which link Tack's own skills, a command that changes links shows its
plan first and writes nothing until you add `--apply`.
[Features](https://tackup.dev/docs/features) lists everything Tack does and does not do yet;
[Compare](https://tackup.dev/docs/compare) says when a link script, a committed folder, the `skills`
CLI, APM or dotagents fits better.

## Install

```sh
npm install --global @tackup/cli
```

Tack runs on macOS and Linux, with Node 22.23 or later or with Bun. The docs reader installs apart,
as `@tackup/docs`; `tack extension enable docs` names its install command. Then follow
[Get started](https://tackup.dev/docs/getting-started) to register your setup and link it into a
project, step by step or with one prompt to your agent.

Not sure what to do next? Run `tack doctor`. It checks your setup and ends with the commands to run.

## Documentation

The documentation lives on [tackup.dev](https://tackup.dev/docs/):

- [Get started](https://tackup.dev/docs/getting-started): install Tack and link your setup into a
  project.
- [Agent harness support](https://tackup.dev/docs/harness-support): the folders each harness reads,
  and what it gets.
- Guides for each task, such as [adding a source](https://tackup.dev/docs/guides/add-a-source),
  [onboarding a team](https://tackup.dev/docs/guides/team-onboarding),
  [linking docs](https://tackup.dev/docs/guides/link-docs),
  [running a script](https://tackup.dev/docs/guides/run-a-script) and
  [turning a profile on or sharing a fixed set](https://tackup.dev/docs/guides/profiles).
- [Every command](https://tackup.dev/docs/reference/commands), group by group, such as
  [tack source](https://tackup.dev/docs/reference/commands/source),
  [tack sync, status and doctor](https://tackup.dev/docs/reference/commands/sync) and
  [tack docs](https://tackup.dev/docs/reference/commands/docs), each with its usage, flags, output
  and examples.
- The reference: [the source format](https://tackup.dev/docs/reference/tack-yaml),
  [selection and links](https://tackup.dev/docs/reference/selection),
  [state, built-ins and extensions](https://tackup.dev/docs/reference/setup),
  [profile and bundle files](https://tackup.dev/docs/reference/profiles),
  [docs resources and the reader](https://tackup.dev/docs/reference/docs) and the
  [automation contract](https://tackup.dev/docs/reference/automation).

The [examples](examples/README.md) are small, complete sources to read or copy. The
[glossary](CONTEXT.md) defines source, resource identity, scope and activation.

## Contributing

Tack is a Bun and Effect monorepo. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set up a
checkout, run the checks and open a pull request. Report security issues privately, as
[SECURITY.md](SECURITY.md) describes.

## License

MIT, see [LICENSE](LICENSE).

<p align="center">
  <strong>Change agent harnesses. Keep your setup.</strong><br>
  Tack up any agent harness.
</p>
