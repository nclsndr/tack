import { existsSync, lstatSync } from "node:fs";
import { appendFile, cp, mkdir, writeFile, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { environmentPrompt } from "@tackup/agent-kit/prompts/evals";
import type { CampaignBackend, Fixture, TrialResult } from "./campaign.ts";
import type { CommandRequest, EvalTask, TaskContext } from "./contract.ts";
import { commandEvidence } from "./command-evidence.ts";
import { commandRequest, startBridge } from "./bridge.ts";
import { evalPerson, taskMachine } from "./machine.ts";
import { drivers, type AgentDriver, type CodexSandboxMode } from "./drivers.ts";
import {
  docker,
  successful,
  taskContainerArgs,
  agentContainerArgs,
  authLockName,
  profileContainerArgs,
  type ProcessOptions,
} from "./process.ts";
import { filesDigest, hashFiles } from "./files.ts";
import { saveTrial } from "./store.ts";
import {
  digest,
  driverIds,
  record,
  renderPrompt,
  type DriverId,
  type PlannedTrial,
  type BoundPath,
} from "./plan.ts";

export type ImageIdentity = {
  id: string;
  tackVersion: unknown;
  agentVersions: Readonly<Record<string, string>>;
};
/** Resolve an immutable local image and probe only versions, without credentials or model calls. */
export async function inspectImage(image: string): Promise<ImageIdentity> {
  const id = successful(await docker(["image", "inspect", "--format", "{{.Id}}", image]));
  if (/^sha256:[a-f0-9]{64}$/.test(id) === false)
    throw new Error("Expected immutable Docker image identity");
  const probe = async (argv: string[]) =>
    successful(
      await docker([
        "run",
        "--rm",
        "--network",
        "none",
        "--read-only",
        "--cap-drop=ALL",
        "--tmpfs",
        "/tmp",
        id,
        ...argv,
      ]),
    );
  return {
    id,
    tackVersion: JSON.parse(await probe(["tack", "--json", "--version"])),
    agentVersions: Object.fromEntries(
      await Promise.all(
        driverIds.map(async (driverId) => [
          driverId,
          await probe([drivers[driverId].executable, "--version"]),
        ]),
      ),
    ),
  };
}
/** Probe only the dedicated persisted eval volume; never read or copy host credentials. */
export async function checkAuth(image: string, driver: DriverId): Promise<void> {
  const native = drivers[driver];
  const args = agentContainerArgs(`tack-evals-auth-probe-${randomUUID()}`, image, driver, {
    XDG_CONFIG_HOME: "/session/.config",
    XDG_CACHE_HOME: "/tmp/cache",
  });
  args.splice(1, 0, "--rm");
  const result = await docker([...args, ...native.authStatus]);
  if (result.exitCode !== 0)
    throw new Error(`auth-required: run bun run evals auth ${driver} --image ${image}`);
  if (native.authenticated(result.stdout, result.stderr) === false)
    throw new Error(`auth-required: ${driver} must use subscription authentication`);
}
/** Prove the provider's native filesystem sandbox with synthetic files, without auth or inference. */
export async function verifyAgentIsolation(
  image: string,
  driver: DriverId,
  sandbox: CodexSandboxMode = "native",
): Promise<void> {
  const native = drivers[driver];
  const probe = sandbox === "off-in-container" ? native.isolation.offProbe : native.isolation.probe;
  if (probe === null) return;
  const args = agentContainerArgs(
    `tack-evals-native-probe-${randomUUID()}`,
    image,
    driver,
    {
      CODEX_HOME: "/session/codex",
      XDG_CONFIG_HOME: "/session/.config",
      XDG_CACHE_HOME: "/tmp/cache",
    },
    { auth: false },
  );
  args.splice(1, 0, "--rm", "--network", "none", "--tmpfs", "/auth:uid=1000,gid=1000");
  const result = await docker([
    ...args,
    "bash",
    "-c",
    'set -eu; mkdir -p /session/codex; printf canary > /auth/canary; printf allowed > /session/allowed; ln -s /auth/canary /session/escape; exec "$@"',
    "native-probe",
    ...probe,
  ]);
  const output = successful(result);
  if (output !== "native-fs-probe-passed")
    throw new Error("Native filesystem probe did not confirm containment");
}
/**
 * How long a task container may take to start. Docker can be slow to make one under load, and a
 * start the runner gives up on still leaves a container to remove.
 */
const taskStartMs = 120000;
/**
 * Run the Docker command that makes the container `name`, and remove that container by its name
 * when the command fails or times out: Docker may have made it before the runner gave up, and the
 * runner has no id to remove it by. The command's own failure is the one reported.
 */
async function makeContainer(
  name: string,
  args: readonly string[],
  options?: Partial<ProcessOptions>,
): Promise<string> {
  const result = await docker(args, options);
  try {
    return successful(result);
  } catch (error) {
    // Docker refuses to remove a container it never made; that refusal changes nothing.
    await docker(["rm", "--force", name]);
    throw error;
  }
}
/**
 * Verify Docker-enforced containment using synthetic files only, without inference, that a commit
 * names the eval person, and that the npm stand-in answers.
 */
async function verifyTaskIsolation(context: TaskContext): Promise<void> {
  const person = `test "$(git var GIT_COMMITTER_IDENT | sed 's/>.*/>/')" = '${evalPerson.name} <${evalPerson.email}>' || { echo 'Git does not commit as the eval person; rebuild the image' >&2; exit 44; }`;
  const result = await context.exec({
    cwd: "/world",
    argv: [
      "bash",
      "-c",
      `set -eu; test ! -S /var/run/docker.sock; test ! -f /auth/codex/auth.json; test ! -f /auth/claude/.credentials.json; test ! -f /auth/copilot/config.json; test ! -e /build/apps/cli/src; touch /world/.write-canary; if touch /opt/.denied 2>/dev/null; then exit 41; fi; node -e 'const n=require("node:net");const s=n.connect({host:"1.1.1.1",port:443});s.on("connect",()=>process.exit(42));s.on("error",()=>process.exit(0));setTimeout(()=>process.exit(0),500)'; ${person}; curl --silent --show-error --fail --retry 10 --retry-delay 1 --retry-connrefused --output /dev/null "$npm_config_registry/@tackup%2fcli"`,
    ],
  });
  if (result.exitCode !== 0) throw new Error(`Task containment check failed: ${result.stderr}`);
}
/** Own fresh containers and their evidence; no task or agent receives a host Docker socket. */
export function dockerBackend(options: {
  image: ImageIdentity;
  directory: string;
  suiteDigest: string;
  codexSandbox?: CodexSandboxMode;
}): CampaignBackend {
  const contexts = new WeakMap<
    TaskContext,
    { id: string; directory: string; instructions: string }
  >();
  let shipped: Promise<{ folder: string; version: string }> | undefined;
  // The image's built-ins folder and the one version it holds, copied once per campaign from a
  // container that never starts.
  const shippedBuiltins = () => {
    shipped ??= (async () => {
      const target = join(options.directory, "shipped-builtins");
      await mkdir(target, { recursive: true });
      const name = `tack-evals-builtins-${randomUUID()}`;
      const id = await makeContainer(name, ["create", "--name", name, options.image.id]);
      try {
        successful(await docker(["cp", `${id}:/opt/tack/builtins/.`, target]));
      } finally {
        successful(await docker(["rm", "--force", id]));
      }
      const [version, ...others] = await readdir(target);
      if (version === undefined || others.length > 0)
        throw new Error("The image must hold the built-ins of one Tack version");
      return { folder: target, version };
    })();
    return shipped;
  };
  // The skills Tack links from the arm's profile bundle, checked against the plan's digest.
  const appliedProfile = async (directory: string, bundle: BoundPath) => {
    const bytes = await readFile(bundle.path);
    if (createHash("sha256").update(bytes).digest("hex") !== bundle.sha256)
      throw new Error(`Profile bundle ${bundle.path} changed after the plan`);
    const copy = join(directory, "profile.tar.gz");
    const instructions = join(directory, "instructions");
    await mkdir(instructions, { recursive: true });
    await writeFile(copy, bytes);
    successful(
      await docker(
        profileContainerArgs(
          `tack-evals-profile-${randomUUID()}`,
          options.image.id,
          copy,
          instructions,
        ),
      ),
    );
    return instructions;
  };
  // The built-ins folder `TACK_BUILTINS_DIR` names: the image's, or the arm's files for its version.
  const deliveredBuiltins = async (directory: string, arm: BoundPath | undefined) => {
    const image = await shippedBuiltins();
    const root = join(directory, "builtins");
    const copy = join(root, image.version);
    if (arm === undefined) await cp(image.folder, root, { recursive: true });
    else {
      await cp(arm.path, copy, { recursive: true });
      if (filesDigest(await hashFiles(copy)) !== arm.sha256)
        throw new Error(`Built-ins ${arm.path} changed after the plan`);
      // Tack reads a complete copy as it is; without its marker it would replace it.
      await writeFile(join(copy, ".tack-complete"), "");
    }
    return { root, copy };
  };
  const fixture = async (
    trial: PlannedTrial,
    task: EvalTask,
    purpose: "oracle" | "agent",
  ): Promise<Fixture> => {
    const directory = join(options.directory, `${purpose}-${trial.seed}-${randomUUID()}`);
    const world = join(directory, "world");
    const builtins = await deliveredBuiltins(directory, trial.builtins);
    const instructions =
      trial.profileBundle === undefined
        ? builtins.copy
        : await appliedProfile(directory, trial.profileBundle);
    await mkdir(join(world, "home"), { recursive: true });
    const machine = taskMachine(task);
    if (machine.start === "provisioned") await mkdir(join(world, "state"));
    const name = `tack-evals-task-${randomUUID()}`;
    const id = await makeContainer(
      name,
      taskContainerArgs(name, options.image.id, world, machine, {
        instructions,
        builtins: builtins.root,
      }),
      { timeoutMs: taskStartMs },
    );
    const context: TaskContext = {
      world,
      seed: trial.seed,
      exec: async (request: CommandRequest) => {
        const command = commandRequest(request);
        const trace = `/tmp/tack-eval-${randomUUID()}.jsonl`;
        const result = await docker(
          [
            "exec",
            "--env",
            `TACK_EVAL_TRACE=${trace}`,
            "--workdir",
            command.cwd,
            id,
            "timeout",
            "--signal=KILL",
            String(machine.commandSeconds),
            ...command.argv,
          ],
          { timeoutMs: machine.commandSeconds * 1000 },
        );
        const observed = successful(
          await docker([
            "exec",
            id,
            "sh",
            "-c",
            'if [ -f "$1" ]; then cat "$1"; fi',
            "read-trace",
            trace,
          ]),
        );
        const executions =
          observed.trim() === ""
            ? []
            : observed
                .trim()
                .split("\n")
                .map((line) => commandEvidence(JSON.parse(line)));
        const evidence = {
          ...command,
          exitCode: result.exitCode,
          stdout: result.stdout,
          stderr: result.stderr,
          executions,
        };
        await appendFile(
          join(directory, "trusted-commands.jsonl"),
          JSON.stringify(evidence) + "\n",
        );
        return evidence;
      },
    };
    contexts.set(context, { id, directory, instructions });
    const close = async () => {
      successful(await docker(["rm", "--force", id]));
    };
    try {
      await verifyTaskIsolation(context);
    } catch (error) {
      await close();
      throw error;
    }
    return { context, close };
  };
  return {
    fixture,
    launch: async (trial, task, current, prepared, signal) => {
      const control = contexts.get(current.context);
      if (control === undefined) throw new Error("Unknown owned fixture");
      const machine = taskMachine(task);
      const instructionFiles = await hashFiles(control.instructions);
      const delivered =
        machine.start === "fresh" && trial.profileBundle === undefined
          ? []
          : await installedSkills(control.instructions, current.context.world);
      // A fresh machine's agent has only what its world gives it: no built-ins until Tack links them.
      const world =
        machine.start === "fresh"
          ? await agentContext(current.context, prepared.cwd)
          : { skills: [], instructions: undefined };
      const system = environmentPrompt({
        cwd: prepared.cwd,
        skills: [...delivered, ...world.skills],
        instructions: world.instructions,
      });
      const messages = [
        renderPrompt(trial.prompt.text, { request: prepared.request, cwd: prepared.cwd }),
        ...(task.followUps ?? []),
      ];
      await writeFile(join(control.directory, "prepared.json"), JSON.stringify(prepared, null, 2));
      await writeFile(
        join(control.directory, "agent-input.json"),
        JSON.stringify({ system, messages }, null, 2),
      );
      const bridge = await startBridge({
        exec: current.context.exec,
        toolCalls: trial.limits.toolCalls,
        outputBytes: trial.limits.outputBytes,
        onCommand: async (command) => {
          await appendFile(
            join(control.directory, "commands.jsonl"),
            JSON.stringify(command) + "\n",
          );
        },
      });
      const native: AgentDriver = drivers[trial.profile.driver];
      const environment = {
        TACK_EVAL_BRIDGE: bridge.url.replace("127.0.0.1", "host.docker.internal"),
        TACK_EVAL_TOKEN: bridge.token,
        XDG_CONFIG_HOME: "/session/.config",
        XDG_CACHE_HOME: "/tmp/cache",
      };
      const args = agentContainerArgs(
        authLockName(trial.profile.driver),
        options.image.id,
        trial.profile.driver,
        environment,
      );
      args[0] = "create";
      args.splice(1, 0, "--interactive");
      const sandbox = options.codexSandbox ?? "native";
      const invocation = native.invocation({
        profile: trial.profile,
        limits: trial.limits,
        system,
        messages,
        sandbox,
      });
      let agentId: string | undefined;
      const started = Date.now();
      try {
        agentId = successful(await docker([...args, ...native.launch, ...invocation.argv]));
        const raw = await docker(["start", "--attach", "--interactive", agentId], {
          stdin: invocation.stdin,
          ...(invocation.respond === undefined ? {} : { respond: invocation.respond }),
          timeoutMs: trial.limits.wallSeconds * 1000,
          outputBytes: trial.limits.outputBytes,
          signal,
        });
        await writeFile(join(control.directory, "stdout.jsonl"), raw.stdout);
        await writeFile(join(control.directory, "stderr.txt"), raw.stderr);
        // Reap all task descendants, including background jobs, before trusted grading.
        successful(await docker(["stop", "--time", "0", control.id]));
        successful(await docker(["start", control.id]));
        const normalized = native.normalize(raw.stdout, messages.length);
        const outcome =
          raw.stopped === "timed-out"
            ? "timed-out"
            : raw.stopped === "cancelled"
              ? "cancelled"
              : raw.stopped === "output-limit"
                ? "protocol-error"
                : normalized.limitReached === true
                  ? "limit-reached"
                  : normalized.completed === true &&
                      normalized.malformed === 0 &&
                      raw.exitCode === 0
                    ? "completed"
                    : /quota|rate.limit|usage.limit/i.test(raw.stdout + raw.stderr)
                      ? "quota-limited"
                      : "protocol-error";
        const tackProcesses = bridge.commands.flatMap((command) => command.executions ?? []);
        return {
          outcome,
          commands: bridge.commands,
          finalAnswer: normalized.finalAnswer,
          costUsd: normalized.usage.costUsd,
          metadata: {
            ...normalized,
            budgetDenials: bridge.denials,
            nativeOutputLimit: raw.stopped === "output-limit",
            wallMs: Date.now() - started,
            exitCode: raw.exitCode,
            fixtureDirectory: control.directory,
            image: options.image,
            suiteDigest: options.suiteDigest,
            launchArguments: invocation.argv,
            agentInput: {
              prompt: {
                source: trial.prompt.source,
                templateSha256: trial.prompt.sha256,
                sha256: digest(messages[0] ?? ""),
              },
              followUps: messages.slice(1).map((message) => digest(message)),
              systemSha256: digest(system),
              profileBundle: trial.profileBundle ?? null,
              builtins: trial.builtins ?? null,
            },
            machine: { start: machine.start, safeDirectories: machine.safeDirectories },
            instructionFiles,
            instructionContextDigest: filesDigest(instructionFiles),
            tackCommandCount: tackProcesses.length,
            failedTackCommands: tackProcesses.filter((process) => process.exitCode !== 0).length,
            enforcement: {
              taskNetwork: "none",
              taskSeccomp: "default",
              controlSeccomp: "default",
              codexSandbox: trial.profile.driver === "codex" ? sandbox : "not applicable",
              taskRoot: "read-only",
              capabilities: "dropped",
              nativeCommandTools: "disabled",
              controlFilesystem:
                trial.profile.driver === "codex" && sandbox === "off-in-container"
                  ? "Docker-only; eval auth volume present"
                  : "native policy or disabled file tools",
              taskTools: "trusted MCP bridge",
              authVolume: `tack-evals-auth-${trial.profile.driver}`,
              realHomeMounted: false,
              gradersMounted: false,
              dockerSocketMounted: false,
              hardTokenCap: false,
              toolTrace: "complete bridge calls",
              toolCalls: bridge.commands.length,
              cached: false,
            },
          },
        };
      } finally {
        try {
          await bridge.close();
        } finally {
          if (agentId !== undefined) successful(await docker(["rm", "--force", agentId]));
        }
      }
    },
    record: async (result: TrialResult) => {
      await saveTrial(options.directory, result);
    },
  };
}

type SkillListing = { name: string; description: string; path: string };
/** A skill's front matter name and description, as a native skill listing shows them. */
const listing = (text: string, path: string): SkillListing | null => {
  const frontMatter = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
  let fields: Record<string, unknown> = {};
  try {
    fields = frontMatter === undefined ? {} : record(Bun.YAML.parse(frontMatter));
  } catch {
    return null;
  }
  return typeof fields["name"] === "string" && typeof fields["description"] === "string"
    ? { name: fields["name"], description: fields["description"], path }
    : null;
};
/**
 * The skills an instructions folder delivers, as the agent's skill listing shows them: each
 * folder's `SKILL.md` front matter name and description, at its path in the task container. An
 * extension's skills are listed while it is on, when the prepared world links them for Claude
 * Code. A profile arm's folder holds only the profile's skills, so it lists no extension's.
 */
async function installedSkills(instructions: string, world: string): Promise<SkillListing[]> {
  const linked = join(world, "home/.claude/skills");
  const extensions = join(instructions, "extensions");
  const extended = await Promise.all(
    (existsSync(extensions) ? await folderNames(extensions) : []).map(async (id) =>
      (await skillFolders(instructions, `extensions/${id}/skills`)).filter(({ folder }) =>
        isLink(join(linked, folder)),
      ),
    ),
  );
  const listed = [...(await skillFolders(instructions, "skills")), ...extended.flat()];
  return await Promise.all(
    listed.map(async ({ parent, folder }) => {
      const skill = listing(
        await readFile(join(instructions, parent, folder, "SKILL.md"), "utf8"),
        `/instructions/${parent}/${folder}/SKILL.md`,
      );
      if (skill === null) throw new Error(`Skill ${folder} has no name and description`);
      return skill;
    }),
  );
}
/** Whether a path is a link, whatever it points to: built-ins resolve only in the container. */
const isLink = (path: string) =>
  lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true;
const folderNames = async (folder: string) =>
  (await readdir(folder, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
const skillFolders = async (instructions: string, parent: string) =>
  (await folderNames(join(instructions, parent))).map((folder) => ({ parent, folder }));
/**
 * Reads, inside the task container where every link resolves, the `SKILL.md` of each skill folder
 * of Claude Code's user and project folders, and the project's `CLAUDE.md`, else its `AGENTS.md`.
 */
const agentContextScript = `const fs = require("node:fs"), path = require("node:path");
const cwd = process.argv[1];
const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
const folders = [...new Set(["/world/home/.claude/skills", path.join(cwd, ".claude/skills")])];
const skills = folders.flatMap((folder) => {
  let names = [];
  try { names = fs.readdirSync(folder).sort(); } catch {}
  return names.flatMap((name) => {
    const file = path.join(folder, name, "SKILL.md");
    const text = read(file);
    return text === null ? [] : [{ path: file, text }];
  });
});
const instructions = ["CLAUDE.md", "AGENTS.md"]
  .map((name) => ({ path: path.join(cwd, name), text: read(path.join(cwd, name)) }))
  .find((file) => file.text !== null) ?? null;
process.stdout.write(JSON.stringify({ skills, instructions }));`;
/**
 * What Claude Code would load from the world at the start of a session in `cwd`: the skills linked
 * or made in its user and project folders, each with a name and description, and the project's
 * instructions file. A skill without both is left out, as its listing would show nothing to match.
 */
async function agentContext(
  context: TaskContext,
  cwd: string,
): Promise<{ skills: SkillListing[]; instructions: { path: string; text: string } | undefined }> {
  const read = await context.exec({ argv: ["node", "-e", agentContextScript, cwd], cwd });
  if (read.exitCode !== 0) throw new Error(`Cannot read the agent's world context: ${read.stderr}`);
  const found = record(JSON.parse(read.stdout));
  const skills = Array.isArray(found["skills"]) ? found["skills"].map(record) : [];
  const instructions = found["instructions"] === null ? undefined : record(found["instructions"]);
  return {
    skills: skills.flatMap((skill) => {
      const parsed = listing(String(skill["text"]), String(skill["path"]));
      return parsed === null ? [] : [parsed];
    }),
    instructions:
      instructions === undefined
        ? undefined
        : { path: String(instructions["path"]), text: String(instructions["text"]) },
  };
}
