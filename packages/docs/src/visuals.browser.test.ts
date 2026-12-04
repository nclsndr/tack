// @vitest-environment jsdom
import { act, createElement } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { Chart, Walkthrough } from "./visuals.tsx";
import { testRoot } from "./react.test-support.ts";

const ui = testRoot();

beforeEach(() => {
  window.history.replaceState({ router: "retained" }, "", "/guide#part");
});

function button(label: string): HTMLButtonElement {
  const element = [...ui.container.querySelectorAll("button")].find(
    (item) => item.getAttribute("aria-label") === label || item.textContent === label,
  );
  if (element === undefined) throw new Error(`Missing button: ${label}`);
  return element;
}

async function click(element: Element): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

async function restore(url: string): Promise<void> {
  await act(async () => {
    window.history.replaceState(window.history.state, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

describe("reproducible visual interactions", () => {
  it("replays walkthrough URL state on popstate and retains router history data", async () => {
    await ui.render(
      createElement(Walkthrough, {
        id: "flow",
        steps: [
          { title: "Register", body: "Sources" },
          { title: "Apply", body: "Links" },
        ],
      }),
    );
    expect(button("Previous step").disabled).toBe(true);
    await click(button("Next step"));
    expect(window.location.search).toBe("?reader.flow.step=2");
    expect(window.location.hash).toBe("#part");
    expect(window.history.state).toEqual({ router: "retained" });
    expect(ui.container.querySelector('section[aria-label="Apply"]')?.hasAttribute("hidden")).toBe(
      false,
    );
    expect(button("Next step").disabled).toBe(true);
    await click(button("Previous step"));
    expect(window.location.search).toBe("?reader.flow.step=1");
    await click(button("2. Apply"));
    await restore("/guide?reader.flow.step=1#part");
    expect(
      ui.container.querySelector('section[aria-label="Register"]')?.hasAttribute("hidden"),
    ).toBe(false);
    await restore("/guide?reader.flow.step=999#part");
    expect(ui.container.querySelector("figure")?.getAttribute("data-reader-state")).toBe(
      '{"step":2}',
    );
  });

  it("copies the authored values and keeps only the selection in the view state", async () => {
    await ui.render(
      createElement(Chart, {
        id: "cost",
        data: [
          { label: "Page", value: 10 },
          { label: "Shared setup", value: 40 },
        ],
        unit: "lines",
      }),
    );
    const bar = ui.container.querySelector('[aria-label="Page: 10 lines"]');
    if (bar === null) throw new Error("Expected a chart bar");
    expect(bar.querySelectorAll("rect")[1]?.getAttribute("width")).toBe("90");
    await click(bar);
    expect(window.location.search).toContain("reader.cost.selected=Page");
    await click(bar);
    expect(window.location.search).not.toContain("selected");
    await act(async () => {
      bar.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(window.location.search).toContain("reader.cost.selected=Page");
    await act(async () => {
      bar.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    expect(window.location.search).not.toContain("selected");
    await act(async () => {
      bar.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await act(async () => {
      bar.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    await act(async () => {
      bar.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    });
    await act(async () => {
      bar.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await act(async () => {
      bar.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await restore(
      "/guide?reader.cost.multiplier=1.5&reader.cost.scenario=double&reader.cost.scale=sqrt&reader.cost.selected=Page",
    );
    expect(ui.container.querySelector("figure")?.getAttribute("data-reader-readable")).toBe(
      "Chart\nPage: 10 lines\nShared setup: 40 lines\nSelected: Page",
    );
    expect(ui.container.querySelector("figure")?.getAttribute("data-reader-state")).toBe(
      '{"selected":"Page"}',
    );
    expect(bar.querySelectorAll("rect")[1]?.getAttribute("width")).toBe("90");
  });
});
