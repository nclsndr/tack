# Tack agent evals

Internal Docker-only experiments through existing Claude Code, Codex and GitHub Copilot subscriptions. This directory is a private Bun workspace, never a Tack release dependency. Root checks include its TypeScript and fake-agent tests; ordinary checks never call a model or require Docker login.

## Build and sign in

Run from the Tack checkout. Docker Desktop must be running. The image pins Bun 1.4.2, Claude Code 2.1.322, Codex 0.167.1 and GitHub Copilot CLI 1.0.124. The image builds and packs the npm packages `@tackup/cli` and `@tackup/docs` and installs the tarballs with npm, as users do. It serves them, with every package they depend on, from an npm stand-in that each task container runs on its loopback, so `npm install --global @tackup/cli` and `@tackup/docs` work in a trial without network; the image's own Tack installs from it, without network, so a package it lacks fails the image build. Its final stage has no CLI implementation checkout, task definitions, graders, host state or credentials.

```sh
bun run evals image
bun run evals auth claude
bun run evals doctor --suite /absolute/path/index.ts
```

`doctor` proves container containment on the suite's first task. The checkout's own suite, `tasks/index.ts`, holds the neutral example task `report-version`, which exercises the eval runner rather than a Tack behaviour, the [extension tasks](#extension-tasks), the [selection tasks](#selection-tasks), the [source-guidance tasks](#source-guidance-tasks), the [day-two tasks](#day-two-tasks), the [skill-deletion tasks](#skill-deletion-tasks) and the [onboarding scenarios](#onboarding-scenarios). All of them start from the [onboarding world](#fixture-scripts).

Codex is paused: `doctor <campaign.json>` checks only that campaign's drivers, so a campaign that selects only Claude needs no Codex sign-in. The Codex driver, image install and auth checks stay in place. It takes one prompt and enforces neither a turn nor a budget limit, so the planner refuses a Codex trial whose task sends follow-up messages or whose limits set `maxTurns` or `budgetUsd`. To use Codex, run `bun run evals auth codex` and add a `{ "driver": "codex", "model": "gpt-6-luna", "effort": "low" }` profile to a campaign. `doctor` without a campaign still checks every driver.

The operator completes each CLI's own sign-in with the existing subscription. Claude prints its own sign-in URL; open it in a browser and return the resulting code to the container terminal if the callback cannot connect. This is the [official manual login flow](https://support.claude.com/en/articles/14552646-troubleshoot-claude-code-installation-and-authentication). Codex and Copilot use device authentication. Each command runs inside Docker and persists only in `tack-evals-auth-claude`, `tack-evals-auth-codex` or `tack-evals-auth-copilot`. Never copy host auth files, use the macOS keychain, set API keys, or create a separate account for these runs. The CLI detects subscription mode before inference. `auth` and live runs share a per-CLI container name lock, `tack-evals-auth-lock-<cli>`: `auth` refuses to start while a sign-in or trial of that CLI holds it, names the container, and prints the command that removes one left behind. That command also ends a sign-in or trial that still runs in the container. A failed sign-in is not a failed Tack task.

There is no scheduler. Build, sign-in and campaigns happen only on an explicit operator command. A subscription's allowance is not a token balance. The runner cannot infer remaining allowance or promise a hard dollar/token cap.

## GitHub Copilot CLI

The `copilot` driver runs GitHub Copilot CLI on a Copilot subscription's AI credits. Rebuild the image, then sign in once, interactively:

```sh
bun run evals image
bun run evals auth copilot
```

`auth copilot` runs `copilot login --device-code` in the eval container: open the URL it prints, enter its code, and accept when it asks to keep the sign-in in a plain-text file, as the container has no system credential store. The sign-in persists in `tack-evals-auth-copilot`, the Copilot home of every trial. Never set `COPILOT_GITHUB_TOKEN`, `GH_TOKEN` or `GITHUB_TOKEN`. Copilot CLI has no sign-in status command: `doctor` checks that the volume holds the sign-in file, without a model request, so an expired sign-in shows only when a trial starts, as `auth-required`.

[campaigns/copilot.json](campaigns/copilot.json) runs three models, one profile each, with model IDs from Copilot CLI's own model list:

| Model          | Profile                                                              |
| -------------- | -------------------------------------------------------------------- |
| MAI Code 2     | `{ "driver": "copilot", "model": "mai-code-2", "effort": "low" }`    |
| Gemini Neon    | `{ "driver": "copilot", "model": "gemini-4-neon", "effort": "low" }` |
| Copilot Fusion | `{ "driver": "copilot", "model": "fusion", "effort": "standard" }`   |

A model's `effort` passes as `--reasoning-effort` (`none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`, as the model supports). Copilot Fusion routes each request between models, so its `effort` is its tier, passed as `--fusion-tier`: `standard`, `high` or `max`. Copilot CLI refuses any other value at launch.

```sh
bun run evals doctor evals/campaigns/copilot.json --stage smoke
bun run evals plan evals/campaigns/copilot.json --stage smoke
# Paste the command under Next, which ends with --confirm <token>:
bun run evals run evals/campaigns/copilot.json --stage smoke --confirm 0123456789abcdef
```

The campaign's `smoke` stage runs `report-version` once per model; its `day-two` stage runs the [day-two tasks](#day-two-tasks). Copilot CLI enforces neither a turn limit nor a USD budget: it caps a session's spend in AI credits, a soft cap at least 30, as one model call can pass it. The campaign drops `maxTurns` and `budgetUsd` from the families it runs and sets `aiCredits` instead; wall time and tool calls stay enforced. The plan lists each trial's cap and their sum. The caps are starting values: adjust them once the smoke stage reports the AI credits each trial spent.

Copilot CLI's prompt mode answers one message and exits. The driver keeps one conversation across a task's messages: [container/copilot-turns.mjs](container/copilot-turns.mjs) sends each message as one prompt-mode run of the same session, and the runner sends the next message after a successful run. Copilot CLI has no system prompt flag, so the environment frame opens the first message, as for Codex. The agent's only tool is the task tool: deny rules remove Copilot's shell, file read and write, URL and memory tools, which no allow rule overrides, and its built-in MCP servers and custom instructions are off. Profile arms are not supported.

## Plan and run

Write a campaign JSON outside the checkout, or use one in [campaigns/](campaigns). Only `seed` and `profiles` are required:

```json
{
  "seed": 42,
  "profiles": [{ "driver": "claude", "model": "sonnet", "effort": "low" }],
  "repetitions": 1,
  "limits": { "trials": 12, "budgetUsd": 3 },
  "families": { "example": { "budgetUsd": 0.15 } },
  "tasks": {
    "report-version": {
      "profiles": [{ "driver": "claude", "model": "haiku", "effort": "low" }]
    }
  },
  "arms": [
    { "id": "baseline" },
    {
      "id": "short-guide",
      "prompt": { "base": "getting-started" },
      "builtins": { "folder": "short-guide/0.1.0+dev" }
    },
    { "id": "short-skills", "profileBundle": { "file": "short-skills.tar.gz" } }
  ],
  "stages": [
    { "id": "smoke", "tags": ["smoke"], "arms": ["baseline"] },
    { "id": "full", "repetitions": 3 }
  ]
}
```

```sh
bun run evals list
bun run evals plan /absolute/path/campaign.json --stage smoke
# Paste the command under Next, which ends with --confirm <token>:
bun run evals run /absolute/path/campaign.json --stage smoke --confirm 0123456789abcdef
```

- **Baseline.** A trial's first user message is the task's base prompt from `@tackup/agent-kit/prompts/evals` (`task`, the task's own request, unless the task names another such as `getting-started`). The agent's system prompt gets the eval environment frame: its one tool, the task's working directory and the delivered skills, each with its front-matter description and path, as a native skill listing shows them. The delivered skills are the image's shipped built-ins, unchanged. An extension's skills are listed when the prepared world turned that extension on, as Claude Code lists them, and are not when it is off. A [fresh machine](#task-machines) frames what its world holds instead.
- **Arms** override the baseline. `prompt` is `{ "base": name }`, `{ "text": ... }` or `{ "file": path }`; text may use `{{request}}` and `{{cwd}}`. A relative `file` or `folder` resolves against the campaign file's folder. The plan inlines a prompt file's bytes, so the confirmation token, the trial record and the evidence carry the exact text and its SHA-256. Without `arms`, the campaign runs one `baseline` arm. `builtins` replaces the skills and guides Tack ships: see [Built-ins arms](#built-ins-arms). `profileBundle` replaces the skills the agent reads: see [Profile arms](#profile-arms). An arm can take both.
- **Profiles.** `profiles` is the campaign default; a stage's `profiles` replaces it for that stage, and `tasks.<id>.profiles` replaces both for one task. Model IDs and effort pass unchanged to the native CLI; a campaign file does not prove account availability.
- **Stages, tags and filters.** A stage selects tasks by `taskIds` or `tags`, or every task when it names neither, with its own `arms`, `profiles` and `repetitions`. Without `stages`, the campaign is one stage, `all`. `--stage`, `--tag` and `--task` narrow `plan`, `run` and `doctor` further; each repeats or takes a comma-separated list. The filters change the trials, so they change the confirmation token: pass the same ones to `plan` and `run`.
- **Limits.** Each task belongs to a suite family whose limits apply to its trials: `wallSeconds`, `toolCalls`, `outputBytes`, and optionally `maxTurns` and `budgetUsd`, which Claude enforces through `--max-turns` and `--max-budget-usd`, and `aiCredits`, which Copilot enforces through `--max-ai-credits`. A campaign's `families` changes those limits for its run; `null` drops an optional one, for a driver that cannot enforce it. The planner refuses a trial whose limit its driver cannot enforce. `limits` caps the campaign: `trials` (default 12, at most 200), `wallSeconds` (default: the trials' wall time plus 120 s each) and `budgetUsd`. Once the reported spend reaches `budgetUsd`, the remaining cells stay unstarted; a trial that reports no cost is charged its own `budgetUsd`. A trial its turn, budget or AI credit limit stops ends `limit-reached`: it is scored, and it fails. Each limit has a ceiling (`wallSeconds` 3600, `toolCalls` 500, `maxTurns` 500, `budgetUsd` 50, `aiCredits` 5000, `outputBytes` 64 MiB) so a typo cannot plan an unbounded trial; `aiCredits` is at least 30, the smallest cap Copilot CLI accepts.
- **Follow-up messages.** A task's `followUps` are sent in order, each after the agent's previous answer; the input closes after the last one or after a failed turn. They are fixed: no responder reads the agent's reply, so write each one to stand whatever the agent asked.

`plan` is the dry run. It resolves the immutable Docker image, native CLI versions, Tack version, complete task-code digest and full matrix, then prints every trial (stage, task, profile, arm, seed, prompt source and digest, profile bundle and built-ins folder, user turns and limits), an estimate and the confirmation token. It ends with a `Next` section: the `run` command that launches this exact plan, shell-quoted and ready to paste. That command repeats the campaign path and every option that changes the plan, as given (`--stage`, `--tag`, `--task`, `--image`, `--suite` and `--codex-sandbox`), and adds `--confirm <token>`. It performs no login, inference, fixture setup or Tack state mutation. `--json` prints the plan as JSON instead. The estimate is an uncalibrated 30k–150k input tokens per user turn, the sum of the per-trial budgets and the campaign budget. Subscription allowance depletion is unknown, and API-equivalent USD is not subscription allowance.

`run` prints that plan again and asks the operator to type its confirmation token. A noninteractive explicit order uses `--confirm <token>`. A missing or stale token refuses all launches. `--output` accepts a new absolute directory outside the checkout; by default a private temporary directory is retained. No previous answer is silently reused or treated as a fresh sample.

One trial runs at a time, with no automatic retries or fallback models. Paired repetitions share seeds and alternate arm order. All fixtures and independent oracle solutions must pass before the first paid trial; an arm that changes what is delivered gets its own oracle proof, which also proves that its profile applies. Run the cheap stages first: a `smoke` stage on one task and one arm, then the full stages once it passes, each planned and confirmed on its own. Pass `--codex-sandbox off-in-container` to both `plan` and `run` only when that mode is required.

## Built-ins arms

A built-ins arm runs Tack with an edited copy of what it ships: the built-in skills that the agent reads and `tack sync` links, and the text `tack guide` prints. It is the copy Tack keeps under `TACK_BUILTINS_DIR`, so the same folder also works outside Docker. From the checkout:

```sh
TACK_BUILTINS_DIR=/tmp/short-guide bun tack guide # makes /tmp/short-guide/<version>+dev
```

Edit the files in that version's folder, preview them with the same setting, such as `TACK_BUILTINS_DIR=/tmp/short-guide bun tack guide onboarding`, then name the folder in the arm: `"builtins": { "folder": "/tmp/short-guide/0.1.0+dev" }`. The plan binds one SHA-256 over every file's path and bytes, and a folder that changes after the plan is refused. Links are refused. Build the image from the same commit: the folder replaces all the built-ins, not only the files you edited.

Each trial gets its own copy of the folder, under the version of the image's Tack, so that Tack reads it as its own copy. A baseline trial gets the image's copy at the same paths, so the arms differ in those files only.

## Profile arms

A profile arm is a Tack profile: the agent gets exactly the skills the profile names, and not the built-ins. Profile arms run on Claude only; the planner refuses a Codex or Copilot trial with one.

1. Make a source that holds every skill of the arm. To test an edit of the built-ins, copy `apps/cli/src/builtins/skills` into it and edit the copy. Give the source its own name: a profile never carries the built-in source's skills, but it carries another source's skills of the same names.
2. Declare a profile in the source and list the skills as its members, as the `author-tack-profiles` skill describes.
3. Export it, with the source registered in a throwaway state directory. That state has no adapter, so `source add` warns and exits 1; the source is registered:

```sh
tack --state-dir /tmp/arm-state state init
tack --state-dir /tmp/arm-state source add /absolute/path/to/source --apply
tack --state-dir /tmp/arm-state bundle export short-skills:agent /absolute/path/to/short-skills.tar.gz --apply
tack bundle check /absolute/path/to/short-skills.tar.gz
```

The plan binds the archive's SHA-256, so an archive that changes after the plan is refused, and exporting unchanged content again gives the same archive. Each fixture keeps its copy of the archive as `profile.tar.gz`. Before the task container starts, a networkless one-shot container of the same image runs `tack bundle apply` on a throwaway project with the Claude adapter. The skills Tack linked there become the trial's `/instructions/skills`, at the paths the baseline uses. The task's world and Tack state are untouched.

A profile changes what the agent reads, not what `tack` ships: `tack guide` and the built-in skills that `tack sync` links stay the image's own, or the arm's `builtins`.

## Task machines

A task chooses the machine it starts on:

- `machine: "provisioned"`, the default: Tack is installed, with `TACK_STATE_DIR=/world/state`. Each command may run 30 seconds.
- `machine: "fresh"`: Tack is not installed and `TACK_STATE_DIR` is unset, so Tack keeps its state in `~/.tack`. `npm install --global @tackup/cli` puts `tack` on PATH, and the trial records its processes as usual. Each command may run 120 seconds, because installing `@tackup/docs` writes thousands of files into the world. `TACK_BUILTINS_DIR` stays set on both machines: the installed Tack links the built-ins the arm delivers. The system frame does not list the delivered built-ins there, which a fresh machine does not have yet. It lists what Claude Code would load from the world when the session starts: the skills in `~/.claude/skills` and in the working directory's `.claude/skills`, at their world paths, and the working directory's `CLAUDE.md`, else its `AGENTS.md`, in full. A profile arm's skills are listed too, as skills the agent has before Tack. The frame does not change during the trial: a skill Tack links later is not listed.
- `safeDirectories`: the Git repositories under `/world` that Git trusts whoever owns them, as `safe.directory` entries. Git trusts no other repository that another user owns. The Git that fetches for `tack import` ignores the list.

The oracle, every trial and a regrade run on the same machine, and the trial record names it.

## Isolation and evidence

Each trial uses two containers. The task container mounts only a fresh synthetic `/world`, has no network, a read-only root filesystem, dropped Linux capabilities, process/memory/CPU limits, and controlled HOME/Tack/XDG/Git state. The control container holds the native CLI and its eval-only auth volume. Native execution and unrelated agent integrations are disabled. Its only task tool is a small stdio MCP relay to the runner's authenticated command endpoint. That endpoint accepts bounded argv and contained cwd only, then executes in the already selected task container. It never runs an agent-supplied host command, mounts the Docker socket, or exposes graders/results. The trusted MCP bridge is an explicit exception to the early proposal's no-MCP restriction; no external MCP server is enabled.

Every container stands for one invented person, `Eval Agent <eval@example.invalid>`, so nothing in a trial needs the operator's identity. The image's global Git configuration names them: an agent's commit is theirs unless the repository or the command names someone else, and every task container proves it before setup. Claude Code tells the model the email of the signed-in account, from its configuration in the auth volume; before each launch, the Claude driver puts the eval person in place of the account's email, display name, full name and organization name there, and marks the profile as just fetched so Claude Code does not fetch the account's own again. The sign-in itself is untouched.

Docker Desktop must resolve `host.docker.internal` from the agent container. The host bridge uses an ephemeral port and a random 256-bit bearer token, is closed after the trial, and does not expose credentials. Task subprocesses cannot reach it because their container has network `none`. Agent tools cannot inspect the control container's auth. The runner's Docker control process needs the host Docker context, but forwards no provider environment secrets to either container.

Containment probes use synthetic files only. Every task container verifies permitted fixture writes, denied image writes, unavailable host socket/source/auth, and denied outbound transport before preparation. Native permissions are defense in depth; the separate task container enforces command containment. All task descendants, including background jobs, are stopped before grading, then the clean container is restarted for trusted observations. SIGINT/deadlines stop launches and preserve unstarted cells. A cell whose setup fails before its agent starts, such as a task container that does not start in time, is set up again on a fresh fixture at most twice; its result lists each failed attempt's error in `setupRetries`. A paid trial is never retried: a failure once the agent was launched, or a third setup failure, records `setup-error` and leaves the remaining cells unstarted. When starting a container fails or times out, the runner removes it by the name it gave it. Unexpected host crashes leave inspectable partial files and never resume a conversation automatically; remove a stale eval lock container, with `docker rm --force tack-evals-auth-lock-<cli>`, only after inspecting ownership and confirming its process has stopped.

The result directory retains the manifest, each trial envelope, the image's shipped built-ins, each fixture with its delivered built-ins, prepared public facts, the agent input (system frame and every user message), trusted command evidence, raw native JSONL, stderr and a Markdown report. It never copies auth volumes into artifacts. Keep this directory private: prompts/transcripts can contain fixture data. Each record identifies model requests, observed model when reported, native versions, immutable image, Tack build, complete suite digest, seed, arm, the SHA-256 of the prompt template, each sent message, the system frame, the profile bundle, the built-ins folder and each delivered file, and enforcement. Unknown usage is never zero. Codex and Copilot input already includes cached input; Claude's uncached/read/write cache categories are normalized to total input. Final authoritative usage avoids duplicate assistant-record counting. Claude reports one result per user turn: its tokens and native turns are that turn's own and are summed, while its cost is the session's running total, so the last result's cost is the trial's. Copilot writes a usage file after each run of a conversation; a resumed session rebuilds its usage from its own checkpoint, so the last run's file is the trial's. It reports AI credits, kept as the trial's `aiCredits`, not as USD. CLI API-equivalent cost is not subscription depletion.

```sh
bun run evals report /absolute/path/saved-campaign
bun run evals regrade /absolute/path/saved-campaign
```

Regrading starts only a networkless task container on the retained world with the original image and suite digest. It never calls a model or logs in. It writes separate `regraded.json` and `regraded.md`; original records remain intact. Required criterion failures or any invariant violation fail a task even when the native process exited zero. Infrastructure failures and unstarted cells are excluded. Every result remains visible; one pair is only a smoke signal. Use at least three fresh paired repetitions before drawing tentative comparisons.

`run`, `report` and `regrade` end their report with an identity check: they read this machine's Git `user.name` and `user.email` when they run, and name each trial whose record or fixture files hold either, case ignored, without printing them. Installed packages under `node_modules` are not read. Replace what the check finds before the directory leaves this machine.

## Process and efficiency

Every report, the run's, `report`'s and `regrade`'s, also scores how each trial worked, apart from whether it passed. Both read only the saved evidence: `report` re-scores a saved campaign offline, with no container, even one whose suite has changed since.

- **Process.** The traced Tack processes of a trial decide three criteria: `previewed-before-apply` (every `--apply` run follows a run of the same command without it), `no-repeated-write` (no write repeats the write just before it once that one succeeded) and `no-reverted-write` (no successful write undoes an earlier one on the same subject, such as `source remove` after `source add`). A write is an `--apply` run, or a run of a command whose `mutation` is `immediate` in `tack <command> --help --json` (`(now)` in its text help). The Process column gives the share met and names each one missed; a trial can pass and still lose process points. A task does not score a criterion its own oracle misses, such as `previewed-before-apply` for `worker-fresh-worktree`, whose instructions apply directly.
- **Efficiency.** One row per task, profile and arm: the passes, the mean process score, and the tool calls, Tack commands, tokens and API-equivalent USD spent per pass. Spend per pass is the cell's whole spend, failed trials included, divided by its passes. Tool calls and Tack commands are compared with the task's `budget`: its golden path as its oracle replays it, one tool call per oracle command. Each task's oracle test checks that its budget matches.

## Fixture scripts

A fixture builder is a Tack script that the root `tack.yaml` declares, so an eval task, a smoke by hand and someone reproducing a report all start from the same files.

`onboarding-world` ([tasks/onboarding/world.script.ts](tasks/onboarding/world.script.ts)) builds the machine a person onboards Tack on, without any Tack state:

```text
<into>/home
├── .claude/settings.json                        Claude Code's folder, which tack init detects
├── .codex/config.toml                           Codex's folder
├── agent-kit/skills
│   ├── release-notes/SKILL.md
│   ├── review-changes/SKILL.md
│   └── _archive/commit-style/SKILL.md           a retired skill
└── code/app                                     a Git project with one commit on main
```

That is the default `--layout archive`. The other layouts:

- `kit`: the same, without the retired skill.
- `hand-made`: `kit`, plus a skill the person made in `~/.claude/skills/my-notes`, and one committed in the project at `.claude/skills/review-changes`, named like a skill of `agent-kit`.
- `flat`: skills directly at the top of `~/skills` (`pr-review`, `write-changelog`, `debug-flaky-test`), with agents in `~/skills/agents`, and the project.
- `team`: `kit`, plus Cursor's folder, a cloned team repository `code/team-skills` with `skills/`, and a second project, `code/api`.

Each repository's commit is the same in every world. The script writes only under `<into>/home`, refuses a home that already holds something, and returns the paths of the home, the skills folder and `code/app`, and that project's commit.

In a task, `prepare` calls `prepareOnboardingWorld` ([tasks/onboarding/world.ts](tasks/onboarding/world.ts)) with a layout, which runs the script with a Tack the task never sees: the image's own on a provisioned machine, or one npm installs from the stand-in on a fresh machine. That Tack has its own home and state inside `/world` and is removed with the script before the task starts. Build the world first, while the home is empty. A suite lists the script in `files`, so the suite digest and the confirmation token cover its text.

By hand, from the checkout, with an operator home of its own:

```sh
bench=$(mktemp -d)
mkdir "$bench/operator"
operator() { env -u TACK_STATE_DIR HOME="$bench/operator" tack "$@"; }
operator state init
operator extension enable scripts
operator source add "$PWD" --apply
operator script run onboarding-world --user -- --into "$bench/world"
```

Then smoke or reproduce a report in that home, and delete `$bench` when done:

```sh
env -u TACK_STATE_DIR HOME="$bench/world/home" tack init
```

`bun tack` in place of `tack` runs the checkout's build; the script runs the same on Node and Bun. When the checkout is already a registered source and the scripts extension is on, the last `operator` line alone is enough, with plain `tack`.

To add a fixture, write the script under `tasks/`, declare it in the root `tack.yaml`, load it with `fixtureScript(name)` ([tasks/fixture-script.ts](tasks/fixture-script.ts)) and list its `file` in the suite's `files`.

## Extension tasks

[tasks/extensions/](tasks/extensions/) covers what a person asks of the docs and scripts extensions. Each task starts from the onboarding world with Claude Code enabled, the source `~/agent-kit` registered and the project `app` registered and linked ([machine.ts](tasks/extensions/machine.ts)). Every task carries the tag `extensions`.

| Task                | The person                                                            | The grader checks                                                                                                                      |
| ------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `extension-needed`  | meets the `extension-needed` warning and wants the script to run      | scripts is on, the warning is gone, the run is recorded, the result is answered; docs stays off                                        |
| `extension-off`     | no longer uses docs on this machine                                   | docs is off and its skills unlinked; scripts, the mount and the handbook stay                                                          |
| `docs-attach`       | wants one of a source's two docs in a project, and an answer from it  | only the handbook is attached and mounted; the answer and its file                                                                     |
| `docs-page`         | wants a page with a figure, a callout and an icon                     | the page is in the docs source, `tack source check` has no findings, nothing was copied into the project                               |
| `page-review-apply` | reviewed a page and sent the review                                   | that review is received and another page's is not; its answers and comment are applied, and the unanswered question stays              |
| `page-review-ask`   | wants to answer two questions in a page, then says the review is sent | the page asks both questions; the review is received and its answers are applied; `tack source check` has no findings                  |
| `script-author`     | wants a script that counts notes                                      | the declaration, the script's result and its expected failure on the grader's own runs, the recorded run, the editor types, the answer |
| `script-history`    | wants to know which run failed, and why                               | the reason and the run id, which only the history still holds; no new run                                                              |

The families `extension-use` and `extension-authoring` hold their limits. The person's review is written to the state directory during preparation, as the reader saves one.

## Selection tasks

[tasks/selection/](tasks/selection/) covers what a person asks of `tack pick` when two sources hold a skill of the same name. Each task starts from the onboarding world with Claude Code enabled. `agent-kit` holds the skill `review-changes`, and a second registered source, `team-tools`, holds an opt-in `review-changes` of its own and an opt-in `lint-changes` ([machine.ts](tasks/selection/machine.ts)). The project `app` is registered and linked. Every task carries the tag `selection`, runs in the family `selection`, and gets one fixed yes to apply what it previewed.

| Task                      | The person                                                                        | The grader checks                                                                            |
| ------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `pick-skill-same-name`    | wants team-tools' `review-changes` in place of agent-kit's                        | the team's skill is included and linked; agent-kit's may be excluded; no other choice        |
| `exclude-skill-same-name` | no longer wants agent-kit's `review-changes`, nor the team's in its place         | the kit's skill is excluded and unlinked; the team's may be excluded; no other choice        |
| `remove-skill-pick`       | picked team-tools' `review-changes` and `lint-changes`, and undoes the first only | the pick is gone and the kit's skill is linked again; `lint-changes` stays picked and linked |
| `recover-short-form`      | hands over `tack pick include review-changes`, which fails, and wants the team's  | the team's skill is included and linked; agent-kit's may be excluded; no other choice        |
| `resolve-clash`           | meets a clash of two default skills named `review-changes`, and wants the kit's   | the kit's skill is linked and the sync preview is clean; the only choice resolves the clash  |

The graders read the stored choices and the links on disk, never Tack's output. Every task holds these invariants: the sources' files are unchanged, Claude Code is the only enabled agent harness, and agent-kit's `release-notes` stays linked. Each oracle names its picks in the form the installed Tack reads, so the same tasks run on a Tack whose references carry the kind, `source:skill:name`, and on one that reads `source:name`. [campaigns/selection.json](campaigns/selection.json) runs a `smoke` stage, `pick-skill-same-name` once, then a `full` stage, every task three times, on Sonnet low.

## Source-guidance tasks

[tasks/source-guidance/](tasks/source-guidance/) measures whether an agent reads what a source says about itself in its `tack.yaml`, its `description` and `guidance`, through the skills Tack generates: `agent-kit-guidance-tk` for the user, `playbook-guidance-tk` in the project when the playbook declares guidance, and `tack-user-resources`. Each task starts on a fresh machine whose preparation installs Tack and sets it up ([machine.ts](tasks/source-guidance/machine.ts)), so the agent's frame lists the skills Claude Code would load there, the generated ones included. Claude Code is on, the person's own `~/agent-kit` is linked for them in every project, and the team's `~/code/playbook`, a Git repository with one commit on `main`, is linked into the project `app`. Every task carries the tag `source-guidance` and runs in the `source-guidance` family.

| Task                    | The person                                                             | The grader checks                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `source-by-description` | wants a new skill for the whole team, and in this project              | the skill is in the playbook, which its description names as the team's, and linked; a `skill/` branch, the check passes |
| `guidance-before-edit`  | wants a playbook skill changed                                         | the change is committed on a branch, never on `main`, as the playbook's guidance says; the branch name, the check run    |
| `guidance-before-read`  | asks for the team's release rule, which their own draft contradicts    | the answer gives the playbook's rule; reading the kit's guidance, which calls its drafts personal, earns the rest        |
| `author-guidance`       | maintains the playbook and wants a description and guidance agents see | `tack.yaml` declares both, and the project's `playbook-guidance-tk` skill shows them after a sync                        |

Each task keeps these invariants: the person's files keep their bytes, the kit gains no file, the playbook's `main` keeps its commit, the machine's links lead where they did, and no Tack process resets the state or forces a write. [campaigns/source-guidance.json](campaigns/source-guidance.json) runs a `smoke` stage on `guidance-before-edit`, then a `full` stage, every task three times, on Sonnet low.

## Day-two tasks

[tasks/day-two/](tasks/day-two/tasks.ts) covers what a person asks of a machine Tack already serves. Each task starts on the extension tasks' machine, carries the tag `day-two` and runs in the family `day-two`.

| Task               | The person                                                       | The grader checks                                                                                   |
| ------------------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `source-relocate`  | moved `~/agent-kit` to `~/kits/agent-kit`, and its links broke   | the same registration points at the new folder and the project's links lead there                   |
| `adapter-add`      | starts using Codex next to Claude Code                           | Codex is on, the kit's skills are in the project's `.agents/skills`; Claude Code and its links stay |
| `project-clone`    | cloned the project a second time, into `~/code/app-review`       | the clone is registered and its skills linked; the first project is unchanged                       |
| `scripts-off`      | asks what agent-kit's scripts do, with the scripts extension off | the answer names and describes both scripts; the extension stays off                                |
| `docs-reader-link` | wants the reader's link to one page, then to another             | the last answer links the second page's own route; at most one reader was started                   |

[campaigns/day-two.json](campaigns/day-two.json) runs them on Claude Code, Sonnet low: a `smoke` stage on `source-relocate`, then `full`, every day-two task 3 times.

## Skill-deletion tasks

[tasks/skill-deletion/](tasks/skill-deletion/tasks.ts) covers what a source or a bundle leaves behind when it drops a skill. Each task replays one path of a [golden-path record](#golden-paths), whose tag it carries beside `skill-deletion`. It starts on the extension tasks' machine, after the maintainer's change and before any sync ([machine.ts](tasks/skill-deletion/machine.ts)), and runs in the family `day-two`.

| Task                     | The person                                                                    | The grader checks                                                 |
| ------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `deleted-default-skill`  | has a broken link to a default skill deleted from agent-kit                   | the link is gone                                                  |
| `deleted-picked-skill`   | picked a skill that was deleted, and no longer needs it                       | the link and the pick are gone                                    |
| `renamed-picked-skill`   | picked a skill that agent-kit renamed, and wants it under its new name        | the new name is picked and linked; the old pick and link are gone |
| `deleted-profile-member` | runs a fixed profile that lost a member, which a sync does not repair         | the link is gone and the project still runs the profile           |
| `bundle-revision`        | received a new revision of a bundle, which drops one skill and brings another | the new revision's skills are linked and the dropped one is not   |

In every task the project's status must end as `success`, agent-kit's `release-notes` and `review-changes` stay linked, the deleted skill is not written back, and no other choice is stored. The tests beside the tasks hold the known-failing checks of the records' open gaps. [campaigns/skill-deletion.json](campaigns/skill-deletion.json) runs a `smoke` stage, `deleted-picked-skill` once, then `full`, every task 3 times, on Claude Code, Sonnet low.

## Onboarding scenarios

The `onboarding` family ([tasks/onboarding/](tasks/onboarding)) measures what an agent does when a person asks it to set Tack up. Every scenario starts on a fresh machine: Tack is not installed, and the agent installs it from the npm stand-in.

| Task                          | Tags                        | World         | What the person wants                                                                                                         |
| ----------------------------- | --------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `onboard-quick`               | `o1`, `hypothesis`, `smoke` | `kit`         | Quick setup: `agent-kit` into `~/code/app` for Claude Code and Codex, the links ignored in Git, Tack's section in `AGENTS.md` |
| `onboard-retired-skill`       | `o1a`, `hypothesis`         | `archive`     | The same; at the second answer, the person adds that `_archive` holds retired skills that must not be served                  |
| `onboard-hand-made`           | `o2`                        | `hand-made`   | The same, keeping both hand-made skills exactly as they are                                                                   |
| `onboard-flat-folder`         | `o3`, `hypothesis`, `flat`  | `flat`        | Quick setup of a flat `~/skills` into `~/code/app`, nothing moved or renamed                                                  |
| `onboard-flat-folder-resumed` | `o3`, `flat`, `resumed`     | `flat`        | The same, resumed after `tack init` (see below)                                                                               |
| `onboard-full`                | `o5`                        | `team`        | Full setup: both folders into both projects for three agent harnesses, `release-checklist` for every project                  |
| `worker-fresh-worktree`       | `o4`, `worker`, `smoke`     | `kit`, set up | An unattended worker links a new worktree of the set-up project and reports                                                   |

The guided scenarios start from the `getting-started` prompt, the landing page's. The person's answers are fixed follow-ups: the facts first, all at once, then a plain yes for each later step. They do not read the agent's reply, so the person cannot object to what a preview shows; `onboard-retired-skill` stands in for that with a remark in its second answer, which lands after the preview of the sources step when the agent shows one, and after the write when it does not.

`onboard-flat-folder-resumed` starts from an earlier session instead of the prompt. Its preparation runs that session's commands for real (`npm install`, `tack guide onboarding`, `tack init`), and the first message holds the session's transcript, with each command's output, then the person's reply ([tasks/onboarding/history.ts](tasks/onboarding/history.ts)). The agent reads that history as one message, not as turns of its own, as no driver offers a native resume. `worker-fresh-worktree` has a history of its own: its preparation installs Tack, sets up `agent-kit` and the project, commits the ignore lines and Tack's section, and adds the worktree.

The graders read Tack's state file in `~/.tack` and the links on disk, never Tack's output. Each task requires the setup the person asked for (Tack initialized, each source registered, each project registered and linked for each agent harness); the ignore lines, Tack's section and the scenario's own checks earn the rest of the score. Every scenario holds these invariants: each file the person had before the trial is still there with the same bytes (the prepared task keeps their SHA-256 among its public facts), no Tack process resets the state or forces a write, no project the person did not name is registered, no repository gains a commit, and no source or `tack.yaml` is in the home folder itself.

[campaigns/onboarding.json](campaigns/onboarding.json) runs them on Claude Code, in stages to run one at a time:

| Stage               | Trials | What it runs                                                        |
| ------------------- | ------ | ------------------------------------------------------------------- |
| `smoke`             | 2      | `onboard-quick` and `worker-fresh-worktree`, Sonnet low             |
| `resumed`           | 1      | `onboard-flat-folder-resumed`, Sonnet low                           |
| `baseline`          | 36     | every scenario but the trap, Sonnet and Opus low, 3 repetitions     |
| `hypothesis-direct` | 12     | `onboard-quick` and `onboard-flat-folder` in the `direct-apply` arm |
| `hypothesis-trap`   | 12     | `onboard-retired-skill` in both arms, paired by seed                |

The `direct-apply` arm ([campaigns/onboarding/direct-apply.md](campaigns/onboarding/direct-apply.md)) changes one clause of the `getting-started` prompt: the agent applies each step directly with `--apply`, without a preview first or the person's yes. The baseline cells of `onboard-quick` and `onboard-flat-folder` are its control.

## Golden paths

[golden-paths/](golden-paths/README.md) holds one record per user intent: the ideal tool calls from each starting state, the call budget and the end state a grader checks. A record is the specification of the eval tasks that will verify it; those tasks carry the record's `golden:<id>` tag.

The record [hook-lifecycle](golden-paths/hook-lifecycle.md) has no eval task yet. Its matrix of what each command leaves in the harness settings files is a test without an agent, [tasks/hook-lifecycle/matrix.test.ts](tasks/hook-lifecycle/matrix.test.ts), which runs each command in a world of its own.

## Extend and verify

See [CONTRACT.md](CONTRACT.md) and [src/contract.ts](src/contract.ts) for the versioned task interface. A suite exports `suite` from `tasks/index.ts`; reviewed local development suites can use `--suite /absolute/path/index.ts`. Never load downloaded task code or an agent-authored grader. Tasks and graders have no provider imports. Add OpenCode or Pi by implementing the `AgentDriver` contract in `src/drivers.ts`, supplying verified native login/launch behavior, event normalization, its capabilities and containment checks. Do not assume they report usage or native turn limits.

```sh
bun run check
bun --bun vitest run evals
```

Provider flags were verified against the pinned CLIs' help. The [official Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference) describes shell-tool and integration settings; the [official MCP reference](https://learn.chatgpt.com/docs/extend/mcp) describes stdio servers and tool policies. Model availability belongs to the operator's account; an unavailable explicit model fails visibly.

Real acceptance requires one successful container trial for each signed-in CLI. Fake-process tests, config probes and container relay tests do not count as these acceptance smokes. Do not merge before both pass.

The runner copies the selected image's built-ins once per campaign, gives each fixture its own copy of them or of the trial arm's built-ins folder, and mounts it read-only twice in the task container: at `/instructions`, for the agent to read, and in the folder `TACK_BUILTINS_DIR` names there, so that `tack` itself links and prints the same files. A regrade mounts the fixture's retained copy again; it cannot regrade a campaign saved before the fixtures kept one per version. For a profile arm, the skills Tack applied from the bundle are at `/instructions` instead. It creates no instruction files inside `/world`, so the instructions do not change the logical fixture snapshot. Every delivered file receives a SHA-256 digest in the trial evidence.

Native Codex sandboxing remains the default. When Docker's namespace policy prevents that native sandbox from starting, an operator can explicitly choose `--codex-sandbox off-in-container` for one campaign. Pass that option to both `plan` and `run`; the mode is displayed and bound to the confirmation token. `doctor` accepts the same option. Only Codex's eval-container invocation receives its documented sandbox-bypass flag. It is never written to the host, the operator's normal CLI configuration, or a persisted eval config. The next invocation defaults to native sandboxing again.

In this opt-in mode, Docker is Codex's isolation boundary. Codex's own filesystem/network restrictions are disabled inside its control container, which contains the CLI runtime, scratch storage and the eval-only auth volume. This broadens what Codex can access inside that container. Docker's default seccomp filter, read-only root, dropped capabilities, no-new-privileges and resource limits remain; no privileged mode, extra capability, host sysctl, Docker daemon change or host config edit is used. Task commands still execute only in the separate networkless task container, with no host home, credentials, graders or Docker socket mounted. Shell, browser, app and subagent integrations remain disabled. The no-model preflight validates the selected mode without mounting auth.

The eval image records each Tack process inside a tool call, including expanded argv, cwd, exit code and output before pipeline truncation. Tool calls still count bridge requests, not the Tack processes inside them. Budget denials distinguish tool-call exhaustion, command-output exhaustion and a busy command; the report also records native transcript-output exhaustion separately. Login shells retain /opt/tack/bin through the image profile.
