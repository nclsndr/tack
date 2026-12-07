import { describe, expect, it } from "vitest";
import type { State } from "../../domain/state/state-schema.ts";
import { allExtensions } from "#test/support/views.ts";
import { destinationText, stagedState } from "./edit.ts";
import { stateFormat } from "../../domain/state/state-format.ts";

const sourceRegistrationId = "00000000-0000-4000-8000-000000000001";
const skill = (name: string) => ({ kind: "skill", name, sourceRegistrationId }) as const;
const docs = (name: string) => ({ sourceRegistrationId, name }) as const;
const attachment = (name: string, attached: boolean) =>
  ({ kind: "attachment", address: { kind: "docs", ...docs(name) }, attached }) as const;
const slots = allExtensions.flatMap(({ id, slots: { explorer } }) =>
  explorer === undefined ? [] : [{ owner: id, fill: explorer }],
);

const state = (overrides: Partial<State["data"]> = {}): State => ({
  format: stateFormat,
  data: {
    enabledAdapters: [],
    userChoices: [],
    links: [],
    projects: [],
    sources: [],
    ...overrides,
  },
});

describe("destination text", () => {
  it("names which selections a copy saves", () => {
    const copy = (input: { user: boolean; projectName?: string }) =>
      destinationText({ _tag: "copy", input });
    expect(copy({ user: true, projectName: "demo" })).toBe("save selection: user + project demo");
    expect(copy({ user: false, projectName: "demo" })).toBe("save selection: project demo");
    expect(copy({ user: true })).toBe("save selection: user");
  });
});

describe("staged state", () => {
  it("replaces or drops the user's existing choice for a staged address", () => {
    const before = state({
      userChoices: [
        { address: skill("lint"), decision: "include" },
        { address: skill("review"), decision: "include" },
      ],
    });
    const staged = stagedState(
      before,
      { _tag: "user" },
      [
        { kind: "choice", address: skill("review"), decision: "unset" },
        { kind: "choice", address: skill("lint"), decision: "exclude" },
      ],
      slots,
    );
    expect(staged.data.userChoices).toEqual([{ address: skill("lint"), decision: "exclude" }]);
  });

  it("adds and drops a layer of the edited namespace only", () => {
    const layer = (profileName: string) => ({ sourceRegistrationId, profileName });
    const before = state({ userProfileLayers: [layer("dev")] });
    const change = (profileName: string, enabled: boolean) =>
      ({
        kind: "layer",
        layer: layer(profileName),
        label: `kit/${profileName}`,
        reference: `kit:${profileName}`,
        enabled,
      }) as const;
    expect(
      stagedState(before, { _tag: "user" }, [change("ci", true), change("dev", true)], []).data
        .userProfileLayers,
    ).toEqual([layer("ci"), layer("dev")]);
    expect(stagedState(before, { _tag: "user" }, [change("dev", false)], [])).toEqual(state());
  });

  it("ignores a docs change outside a project", () => {
    const before = state();
    expect(stagedState(before, { _tag: "user" }, [attachment("guide", true)], slots)).toEqual(
      before,
    );
  });

  it("keeps the writing default while another attachment is detached, and drops it with its own", () => {
    const before = state({
      projects: [
        {
          name: "demo",
          gitCommonDirectory: "/home/me/demo/.git",
          roots: ["/home/me/demo"],
          removingRoots: [],
          extensions: {
            docs: { attachments: [{ ...docs("guide"), writingDefault: true }, docs("notes")] },
          },
        },
      ],
    });
    const project = { _tag: "project", projectName: "demo" } as const;
    const attachments = (changes: Parameters<typeof stagedState>[2]) =>
      stagedState(before, project, changes, slots).data.projects[0]?.extensions?.docs?.attachments;
    expect(attachments([attachment("notes", false)])).toEqual([
      { ...docs("guide"), writingDefault: true },
    ]);
    expect(attachments([attachment("guide", false)])).toEqual([docs("notes")]);
    expect(attachments([attachment("extra", true)])).toEqual([
      { ...docs("guide"), writingDefault: true },
      docs("notes"),
      docs("extra"),
    ]);
  });
});
