import { beforeAll, describe, expect, it } from "vitest";
import type { TaskContext } from "../../src/contract.ts";
import { at, holds, listAt, mustRun, resolved, tackJson } from "../extensions/machine.ts";
import { tack } from "../extensions/task-world.test-support.ts";
import { localContext } from "../task-context.test-support.ts";
import { applyBundle, bundleFile, prepareBundles, type Revision } from "./machine.ts";

/**
 * The matrix of the golden-path record `bundle-revision`: after each command, which revisions of
 * the bundle Tack still keeps, as payload folders, registered sources and the skill names they
 * hold, and which one each project's links lead into.
 */
const payloads = "/world/state/bundles";
const revisions: readonly Revision[] = [1, 2];
const skillsOf: Readonly<Record<Revision, readonly string[]>> = {
  1: ["release-notes", "review-changes", "triage-issue"],
  2: ["release-notes", "review-changes", "write-changelog"],
};
const everySkill = [...new Set(revisions.flatMap((revision) => skillsOf[revision]))];
const projects = ["app", "web"] as const;
type ProjectName = (typeof projects)[number];

type Kept = {
  exitCode: number;
  /** The revisions with a payload folder in the state directory. */
  payloads: readonly unknown[];
  /** The revisions registered as sources. */
  registered: readonly unknown[];
  /** The skills the catalog lists from a bundle, as `revision skill`. */
  names: readonly string[];
  /** The links to the bundle's skills in each project, as `skill -> revision`. */
  links: Readonly<Record<ProjectName, readonly string[]>>;
};
const sorted = <T>(values: readonly T[]) =>
  values.toSorted((left, right) => String(left).localeCompare(String(right)));

/** What Tack keeps when it holds these revisions and each project's links lead into one. */
const keeps = (state: {
  linked: Partial<Record<ProjectName, Revision>>;
  registered: readonly Revision[];
  /** The payload folders, when a revision has one without being registered. */
  payloads?: readonly Revision[];
  exitCode?: number;
}): Kept => {
  const linksOf = (name: ProjectName) => {
    const revision = state.linked[name];
    return revision === undefined
      ? []
      : sorted(skillsOf[revision].map((skill) => `${skill} -> ${revision}`));
  };
  return {
    exitCode: state.exitCode ?? 0,
    payloads: state.payloads ?? state.registered,
    registered: state.registered,
    names: sorted(
      state.registered.flatMap((revision) =>
        skillsOf[revision].map((skill) => `${revision} ${skill}`),
      ),
    ),
    links: { app: linksOf("app"), web: linksOf("web") },
  };
};

type Step = {
  after: string;
  /** Commands that must succeed, then the one the step is about. */
  commands: readonly (readonly string[])[];
  wanted: Kept;
  /** What Tack keeps today when that is not what is wanted, and the finding that says why. */
  today?: Kept;
  finding?: string;
};
const apply = (revision: Revision, name: ProjectName = "app") => [
  ...applyBundle(revision, name),
  "--force",
  "--apply",
];
const addApp = ["tack", "project", "add", "app", "--apply"];
const pilesUp = "finding 4, superseded bundle revisions removed";

const oneProject: readonly Step[] = [
  {
    after: "bundle apply of the same revision again",
    commands: [apply(1)],
    wanted: keeps({ linked: { app: 1 }, registered: [1] }),
  },
  {
    after: "bundle apply of a newer revision, which drops a skill",
    commands: [apply(2)],
    wanted: keeps({ linked: { app: 2 }, registered: [2] }),
    today: keeps({ linked: { app: 2 }, registered: [1, 2] }),
    finding: pilesUp,
  },
  {
    after: "bundle apply of the older revision, to roll back",
    commands: [apply(1)],
    wanted: keeps({ linked: { app: 1 }, registered: [1] }),
    today: keeps({ linked: { app: 1 }, registered: [1, 2] }),
    finding: pilesUp,
  },
  {
    after: "project remove",
    commands: [["tack", "project", "remove", "app", "--apply"]],
    wanted: keeps({ linked: {}, registered: [] }),
    today: keeps({ linked: {}, registered: [1, 2] }),
    finding: pilesUp,
  },
  {
    after: "state reset, with the newer revision in use",
    commands: [addApp, apply(1), apply(2), ["tack", "state", "reset", "--apply"]],
    wanted: keeps({ linked: {}, registered: [] }),
    today: keeps({ linked: {}, registered: [], payloads: [1, 2] }),
    finding: "finding 2, the files of a bundle removed by state reset",
  },
  {
    after: "bundle apply of a revision the reset left behind",
    commands: [["tack", "init", "--adapter", "claude"], addApp, apply(1)],
    wanted: keeps({ linked: { app: 1 }, registered: [1] }),
    today: keeps({ linked: {}, registered: [], payloads: [1, 2], exitCode: 1 }),
    finding: "finding 2, the same bundle applied after a state reset",
  },
];
const twoProjects: readonly Step[] = [
  {
    after: "bundle apply of a newer revision in one of two projects",
    commands: [apply(1, "web"), apply(2)],
    // The other project still needs the older one.
    wanted: keeps({ linked: { app: 2, web: 1 }, registered: [1, 2] }),
  },
  {
    after: "bundle apply of the newer revision in the second project too",
    commands: [apply(2, "web")],
    wanted: keeps({ linked: { app: 2, web: 2 }, registered: [2] }),
    today: keeps({ linked: { app: 2, web: 2 }, registered: [1, 2] }),
    finding: pilesUp,
  },
];

/** Reads what Tack keeps; a path that leads into no known revision stays as it is. */
const observe = async (context: TaskContext, exitCode: number): Promise<Kept> => {
  const digests = await Promise.all(
    revisions.map(async (revision) =>
      at(
        await tackJson(context, "bundle", "inspect", bundleFile(revision)),
        ...["result", "manifest", "identity"],
      ),
    ),
  );
  const revisionOf = (digest: string | undefined) =>
    revisions.find((_, index) => digests[index] === digest) ?? digest;
  const inPayloads = (path: unknown) =>
    typeof path === "string" && path.startsWith(`${payloads}/`)
      ? [revisionOf(path.slice(payloads.length + 1).split("/")[0])]
      : [];
  const folders = await context.exec({
    argv: ["find", payloads, "-mindepth", "1", "-maxdepth", "1"],
    cwd: "/world",
  });
  const sources = listAt(await tackJson(context, "source"), "result", "sources");
  const resources = listAt(await tackJson(context, "catalog"), "result", "resources");
  const linksOf = async (name: ProjectName) => {
    const links = await Promise.all(
      everySkill.map(async (skill) => {
        const link = `/world/home/code/${name}/.claude/skills/${skill}`;
        if ((await holds(context, "-L", link)) === false) return [];
        const target = await resolved(context, link);
        return [`${skill} -> ${String(inPayloads(target)[0] ?? target)}`];
      }),
    );
    return sorted(links.flat());
  };
  return {
    exitCode,
    payloads: sorted(folders.stdout.split("\n").flatMap(inPayloads)),
    registered: sorted(
      sources.flatMap((source) => inPayloads(at(source, "registration", "canonicalPath"))),
    ),
    names: sorted(
      resources.flatMap((resource) =>
        inPayloads(at(resource, "directoryPath")).map(
          (revision) => `${String(revision)} ${String(at(resource, "address", "name"))}`,
        ),
      ),
    ),
    links: { app: await linksOf("app"), web: await linksOf("web") },
  };
};

const scenarios = [
  { scenario: "one project", steps: oneProject, prepare: async () => {} },
  {
    scenario: "two projects on one bundle",
    steps: twoProjects,
    prepare: async (context: TaskContext) => {
      const web = "/world/home/code/web";
      await mustRun(
        context,
        ["git", "init", "--quiet", "--initial-branch", "main", web],
        "/world/home",
      );
      await mustRun(context, ["tack", "project", "add", "web", "--apply"], web);
    },
  },
] as const;

// Each scenario is one life of a machine: its steps run in order in one world, before its tests.
describe.each(scenarios)("what Tack keeps of a bundle, $scenario", ({ steps, prepare }) => {
  let first: Kept;
  const seen = new Map<string, Kept>();
  beforeAll(async () => {
    const { context, close } = await localContext();
    try {
      await prepareBundles(context);
      first = await observe(context, 0);
      await prepare(context);
      for (const { after, commands } of steps) {
        for (const command of commands.slice(0, -1)) await mustRun(context, command);
        const { exitCode } = await tack(context, ...(commands.at(-1) ?? []).slice(1));
        seen.set(after, await observe(context, exitCode));
      }
    } finally {
      await close();
    }
  }, 180_000);

  it("after bundle apply in a project without one", () => {
    expect(first).toEqual(keeps({ linked: { app: 1 }, registered: [1] }));
  });
  it.each(steps)("after $after", ({ after, wanted, today }) => {
    expect(seen.get(after)).toEqual(today ?? wanted);
  });
  /**
   * The follow-up removes a revision once nothing refers to it, in `bundle apply`, `project remove`
   * and `state reset`. Once it ships, these tests and the ones above turn red: delete the step's
   * `today` and `finding`.
   */
  it.fails.each(steps.filter(({ finding }) => finding !== undefined))(
    "$finding: after $after",
    ({ after, wanted }) => {
      expect(seen.get(after)).toEqual(wanted);
    },
  );
});
