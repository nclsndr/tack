// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftSync, type DraftState, tabStorage } from "./review-draft-sync.ts";
import { emptyDrafts } from "./review-drafts.ts";
import { reviewEngine, type ReviewEngine } from "./review-engine.test-support.ts";

const page = "/Users/ada/plans/plan.mdx";
const key = `tack-review-drafts:${page}`;

let engine: ReviewEngine;
beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
  engine = reviewEngine();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A tab with the page open, its drafts loaded. */
const tab = async () => {
  const states: DraftState[] = [];
  const sync = draftSync(page, "session", (state) => states.push(state));
  await sync.load();
  return {
    ...sync,
    states,
    state: () => states.at(-1),
    write: (note: string) => sync.change((drafts) => ({ ...drafts, note })),
  };
};
const pass = (milliseconds: number) => vi.advanceTimersByTimeAsync(milliseconds);

describe("draftSync", () => {
  it("saves shortly after the last change, and keeps it in the tab until then", async () => {
    const { write } = await tab();
    write("a");
    write("ab");
    expect(window.sessionStorage.getItem(key)).toContain('"ab"');
    await pass(399);
    expect(engine.saves).toBe(0);
    await pass(1);
    expect(engine.drafts.note).toBe("ab");
    expect(engine.saves).toBe(1);
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it("tries a failed save again until it is saved", async () => {
    const { write, state } = await tab();
    engine.fail = "Disk full";
    write("Keep me");
    await pass(400);
    expect(state()?.error).toBe("Not saved: Disk full");
    await pass(3_000);
    expect(state()?.error).toBe("Not saved: Disk full");
    engine.fail = undefined;
    await pass(3_000);
    expect(state()?.error).toBe("");
    expect(engine.drafts.note).toBe("Keep me");
  });

  it("brings what was not saved back after a reload, on top of what was saved since", async () => {
    const first = await tab();
    engine.fail = "Stopped";
    first.write("Not saved");
    await pass(400);
    first.close();
    engine.fail = undefined;
    engine.elsewhere({
      ...emptyDrafts,
      answers: [{ question: "q", selected: ["a"], comment: "" }],
    });
    const second = await tab();
    expect(second.state()?.drafts).toMatchObject({
      note: "Not saved",
      answers: [{ question: "q" }],
    });
    await pass(0);
    expect(engine.drafts).toMatchObject({ note: "Not saved", answers: [{ question: "q" }] });
  });

  it("keeps what another tab saved, and saves what this one wrote on top of it", async () => {
    const one = await tab();
    const two = await tab();
    two.write("From two");
    await pass(400);
    one.change((drafts) => ({
      ...drafts,
      answers: [{ question: "q", selected: ["a"], comment: "" }],
    }));
    await pass(400);
    expect(engine.drafts).toMatchObject({ note: "From two", answers: [{ question: "q" }] });
    expect(one.state()?.drafts.note).toBe("From two");
  });

  it("does not bring back what another tab sent", async () => {
    engine.elsewhere({ ...emptyDrafts, note: "Sent" });
    const one = await tab();
    const two = await tab();
    expect(await one.send()).toBe("sent");
    two.change((drafts) => ({
      ...drafts,
      answers: [{ question: "q", selected: ["a"], comment: "" }],
    }));
    await pass(400);
    expect(engine.drafts).toMatchObject({ note: "", answers: [{ question: "q" }] });
  });

  it("does not send the same review from a second tab", async () => {
    engine.elsewhere({ ...emptyDrafts, note: "Once" });
    const one = await tab();
    const two = await tab();
    expect(await one.send()).toBe("sent");
    expect(await two.send()).toBe("changed");
    expect(two.state()).toMatchObject({ status: "ready", drafts: { note: "" } });
    expect(engine.reviews).toHaveLength(1);
  });

  it("sends nothing while a change cannot be saved", async () => {
    const { write, send, state } = await tab();
    write("Mine");
    engine.fail = "Disk full";
    expect(await send()).toBe("failed");
    expect(state()).toMatchObject({ status: "ready", error: "Not saved: Disk full" });
    expect(engine.reviews).toEqual([]);
  });

  it("gives up on a save another tab keeps undoing, for now", async () => {
    const { write, state } = await tab();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ saved: false }))),
    );
    write("Mine");
    await pass(400);
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(state()).toMatchObject({
      drafts: { note: "Mine" },
      error: "Not saved: another tab keeps changing this review",
    });
  });

  it("saves a change made while the one before is being saved", async () => {
    const held = Promise.withResolvers<void>();
    const { write } = await tab();
    engine.hold = held.promise;
    write("First");
    await pass(400);
    write("Second");
    expect(window.sessionStorage.getItem(key)).toContain('"Second"');
    held.resolve();
    await pass(1);
    expect(engine.drafts.note).toBe("First");
    expect(window.sessionStorage.getItem(key)).toContain('"Second"');
    await pass(400);
    expect(engine.drafts.note).toBe("Second");
  });

  it("saves as it closes, shows nothing after, and tries no more", async () => {
    const { write, close, states } = await tab();
    write("Last");
    const shown = states.length;
    engine.fail = "Stopped";
    close();
    await pass(10_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(states).toHaveLength(shown);
    expect(window.sessionStorage.getItem(key)).toContain('"Last"');
  });

  it("reads an engine that answers without drafts as one that has none", async () => {
    const answers = [{}, { saved: true }, {}, { batch: "b" }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(answers.shift()))),
    );
    const { write, send, state } = await tab();
    write("Mine");
    expect(await send()).toBe("changed");
    expect(state()?.drafts.note).toBe("");
  });
});

describe("tabStorage", () => {
  it("keeps nothing in a browser without storage", () => {
    const refuse = () => {
      throw new Error("Storage is off");
    };
    vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    const kept = tabStorage("key");
    kept.save("value");
    kept.save(undefined);
    expect(kept.load()).toBeNull();
  });
});
