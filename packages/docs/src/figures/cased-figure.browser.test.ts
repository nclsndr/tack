// @vitest-environment jsdom
import { createElement } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { figurePage } from "./figure-page.test-support.ts";
import { capturePath } from "./system-fixtures.ts";
import { System } from "./system.tsx";

const { ui, find, button, click, renderLaidOut } = figurePage("/cased");

const rule = { title: "Links follow the data", text: "A link points the way an event moves." };

describe("CasedFigure, through a System", () => {
  beforeEach(() => renderLaidOut("tack-system", createElement(System, { ...capturePath, rule })));

  it("shows the rule, and every place of a replay step by its label", async () => {
    expect(find(".tack-figure-panel").textContent).toContain(`${rule.title}. ${rule.text}`);
    await click(button("One event"));
    expect(find(".tack-figure-who").textContent).toBe(
      "Carrier tracking feed, parcel events, collector",
    );
  });

  it("gives each legend mark the look of what it stands for", () => {
    const mark = (label: string) =>
      [...ui.container.querySelectorAll(".tack-figure-legend li")]
        .find((item) => item.textContent === label)
        ?.querySelector<HTMLElement | SVGElement>(".tack-legend-swatch, line")?.dataset;
    expect(mark("worker-browser (untrusted)")).toMatchObject({ tint: "0" });
    expect(mark("broken")).toMatchObject({ broken: "" });
    expect(mark("call")).toMatchObject({ kind: "rest", style: "solid" });
    expect(mark("reply")).toMatchObject({ kind: "rest", style: "muted" });
  });

  it("lays the overlay out at its own width, with SVG ids of its own", async () => {
    await click(button("Expand"));
    const [column, expanded] = [...ui.container.querySelectorAll("svg.tack-map")];
    expect(expanded?.getAttribute("viewBox")).not.toBe(column?.getAttribute("viewBox"));
    const ids = [...ui.container.querySelectorAll("marker, pattern")].map((item) => item.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
