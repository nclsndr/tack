# @tackup/cli

[![npm version](https://img.shields.io/npm/v/@tackup/cli)](https://www.npmjs.com/package/@tackup/cli)
![Effect 4.1](https://img.shields.io/badge/Effect-4.1-000000)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/nclsndr/tack/blob/main/LICENSE)
[![CI status on main](https://github.com/nclsndr/tack/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nclsndr/tack/actions/workflows/ci.yml?query=branch%3Amain)

Tack is an open-source CLI your agents use to manage your skills and harness setup: it combines the skills, agent definitions, hooks, docs and scripts in the folders and Git repositories you and your team own, brings each one to the agent harnesses, projects and Git worktrees that use it, and shows what it will link before it does.

> ⚠️ **Tack is in alpha.** Commands, file formats and the script API change often, and a minor version can break your setup. Read the [release notes](https://github.com/nclsndr/tack/releases) before you upgrade.

```sh
npm install --global @tackup/cli
tack init
```

It runs on macOS and Linux, on Node 22.23 or later. With Bun, install it with `bun add --global @tackup/cli` and run it with `bun --bun`.

- [Get started](https://tackup.dev/docs/getting-started)
- [Commands](https://tackup.dev/docs/reference/commands)
- [Source code](https://github.com/nclsndr/tack)

Scripts import the script API from this package: `import { defineScript } from "@tackup/cli"`. Tack provides it when it runs a script, so a source installs nothing.
