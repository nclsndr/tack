import { extensionIds } from "@tackup/definitions";
import { expect, it } from "vitest";
import type { AdapterId } from "../adapters/adapter-schema.ts";
import type { HookCatalogEntry } from "../sources/catalog-schema.ts";
import type { ProfileApplication } from "../state/profile-application-schema.ts";
import { profileDelivery } from "./profile-delivery.ts";

const source = "00000000-0000-4000-8000-000000000001";

const application = (
  namespace: ProfileApplication["namespace"],
  inventory: ProfileApplication["inventory"],
): ProfileApplication => ({
  namespace,
  profileName: "ci",
  sourceRegistrationId: source,
  direct: inventory,
  inventory,
  targets: ["/work/demo"],
});

/** A machine with these adapters and every extension enabled. */
const on = (enabledAdapters: ReadonlyArray<AdapterId>) => ({
  enabledAdapters,
  enabledExtensions: extensionIds,
  home: "/home/ada",
});

it("keeps the members of an extension that is off, and says nothing uses them", () => {
  const docs = { kind: "docs", name: "guide", sourceRegistrationId: source } as const;
  const script = { kind: "script", name: "report", sourceRegistrationId: source } as const;
  const project = application({ _tag: "project", projectName: "demo" }, [docs, script]);
  expect(profileDelivery(project, { enabledAdapters: ["codex"], home: undefined })).toEqual({
    issues: [],
    notes: [
      `docs ${source}:guide: kept in the profile, unused while the docs extension is off`,
      `script ${source}:report: kept in the profile, unused while the scripts extension is off`,
    ],
    skipped: [],
    incomplete: false,
  });
});

it("marks docs in a user profile as blocked because docs need a project", () => {
  const docs = { kind: "docs", name: "guide", sourceRegistrationId: source } as const;

  expect(profileDelivery(application({ _tag: "user" }, [docs]), on(["codex"]))).toEqual({
    issues: [`docs ${source}:guide: blocked, docs require a project target`],
    notes: [`docs ${source}:guide: blocked, docs require a project target`],
    skipped: [],
    incomplete: true,
  });
  expect(
    profileDelivery(application({ _tag: "project", projectName: "demo" }, [docs]), on(["codex"])),
  ).toEqual({
    issues: [],
    notes: [`docs ${source}:guide: project docs mounts`],
    skipped: [],
    incomplete: false,
  });
});

it("says where an adapter that takes a kind for the other target type skips it", () => {
  const hook = { kind: "hook", name: "review", sourceRegistrationId: source } as const;
  const inProject = profileDelivery(
    application({ _tag: "project", projectName: "demo" }, [hook]),
    on(["codex"]),
  );
  expect(inProject.skipped).toEqual([
    {
      member: `hook ${source}:review`,
      adapter: "codex",
      reason: "Tack does not write hooks for codex in a project whose project hooks are off",
    },
  ]);
  expect(profileDelivery(application({ _tag: "user" }, [hook]), on(["codex"])).skipped).toEqual([]);
  // A project with its Codex hooks on gets them in the file its team may commit.
  const turnedOn = profileDelivery(application({ _tag: "project", projectName: "demo" }, [hook]), {
    ...on(["codex"]),
    projects: [{ name: "demo", projectHookAdapters: ["codex"] }],
  });
  expect(turnedOn.skipped).toEqual([]);
  expect(turnedOn.notes).toContain(
    `hook ${source}:review: codex → /work/demo/.codex/hooks.json, a file your team may commit`,
  );
  // A root at the home folder has the user's own file, which no project takes; an unknown home folder
  // could be any root.
  const kept = ([home, reason]: readonly [string | undefined, string]) => {
    const delivery = profileDelivery(
      application({ _tag: "project", projectName: "demo" }, [hook]),
      { ...on(["codex"]), projects: [{ name: "demo", projectHookAdapters: ["codex"] }], home },
    );
    expect(delivery.skipped).toEqual([
      {
        member: `hook ${source}:review`,
        adapter: "codex",
        reason: expect.stringContaining(reason),
      },
    ]);
    expect(delivery.notes.join("\n")).not.toContain("→");
  };
  kept(["/work/demo", "codex reads your own hooks from this project's root at your home folder"]);
  kept([undefined, "Tack cannot tell without your home folder"]);
  // A hook with an event Codex never runs goes to Claude Code, and is skipped for Codex.
  const mixed = {
    activation: "opt-in",
    address: hook,
    dependencies: [],
    description: "Reviews and notifies.",
    hooks: {
      Stop: [{ hooks: [{ type: "command", command: "review" }] }],
      Notification: [{ hooks: [{ type: "command", command: "notify" }] }],
    },
    projects: [],
    directoryPath: "/work/team/hooks",
    filePath: "/work/team/hooks/review.json",
    sourcePath: "/work/team",
    sourceRegistrationId: source,
  } satisfies HookCatalogEntry;
  const skipped = profileDelivery(application({ _tag: "project", projectName: "demo" }, [hook]), {
    ...on(["claude", "codex"]),
    projects: [{ name: "demo", projectHookAdapters: ["codex"] }],
    hooks: [mixed],
  });
  expect(skipped.skipped).toEqual([
    {
      member: `hook ${source}:review`,
      adapter: "codex",
      reason: "codex cannot run all of it, so Tack writes none of it",
    },
  ]);
  expect(skipped.notes).toEqual([
    `hook ${source}:review: claude → /work/demo/.claude/settings.local.json`,
    `hook ${source}:review: codex cannot run all of it, so Tack writes none of it`,
  ]);
  // One that names its folder stays out of the file a team may commit, and goes to the user's own.
  const beside = {
    ...mixed,
    hooks: { Stop: [{ hooks: [{ type: "command", command: "${TACK_HOOK_DIR}/review.sh" }] }] },
  } satisfies HookCatalogEntry;
  const shared = profileDelivery(application({ _tag: "project", projectName: "demo" }, [hook]), {
    ...on(["claude", "codex"]),
    projects: [{ name: "demo", projectHookAdapters: ["codex"] }],
    hooks: [beside],
  });
  expect(shared.skipped).toEqual([
    {
      member: `hook ${source}:review`,
      adapter: "codex",
      reason: expect.stringContaining("from a file your team may commit"),
    },
  ]);
  expect(
    profileDelivery(application({ _tag: "user" }, [hook]), { ...on(["codex"]), hooks: [beside] })
      .skipped,
  ).toEqual([]);
});

it("skips a member for an adapter that cannot take its kind, without making delivery incomplete", () => {
  const skill = { kind: "skill", name: "review", sourceRegistrationId: source } as const;
  const agent = { kind: "agent", name: "ship", sourceRegistrationId: source } as const;
  const delivery = profileDelivery(
    {
      ...application({ _tag: "project", projectName: "demo" }, [skill, agent]),
      targets: ["/work/demo", "/work/demo-worktree"],
    },
    on(["claude", "cursor"]),
  );

  expect(delivery).toMatchObject({ issues: [], incomplete: false });
  // One skip per member and adapter, however many targets the application has.
  expect(delivery.skipped).toEqual([
    {
      member: `agent ${source}:ship`,
      adapter: "cursor",
      reason: "Tack does not link agents for cursor",
    },
  ]);
  expect(delivery.notes).toContain(`agent ${source}:ship: Tack does not link agents for cursor`);
  expect(delivery.notes).toContain(
    `agent ${source}:ship: claude → /work/demo/.claude/agents/ship.md`,
  );
});

it("marks a linkable resource incomplete when no adapter is enabled", () => {
  const skill = { kind: "skill", name: "review", sourceRegistrationId: source } as const;

  expect(
    profileDelivery(application({ _tag: "project", projectName: "demo" }, [skill]), on([])),
  ).toEqual({
    issues: [`skill ${source}:review: no enabled adapter`],
    notes: [`skill ${source}:review: no enabled adapter`],
    skipped: [],
    incomplete: true,
  });
});
