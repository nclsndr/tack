import { act, type ReactNode } from "react";
import { beforeEach } from "vitest";
import { testRoot, waitForReact } from "../react.test-support.ts";

/** Gives every test of the calling file a page at `path` to render a figure into, and what a reader does there. */
export function figurePage(path: string) {
  const ui = testRoot();
  beforeEach(() => {
    window.history.replaceState(null, "", path);
  });
  /** The first element of `selector`, which the page must hold. */
  const find = (selector: string): HTMLElement | SVGElement => {
    const found = ui.container.querySelector<HTMLElement | SVGElement>(selector);
    if (found === null) throw new Error(`Missing ${selector}`);
    return found;
  };
  const buttonWhere = (text: string, textOf: (item: HTMLButtonElement) => string) => {
    const found = [...ui.container.querySelectorAll("button")].find(
      (item) => textOf(item) === text,
    );
    if (found === undefined) throw new Error(`Missing button ${text}`);
    return found;
  };
  const fire = (element: Element, event: Event): Promise<void> =>
    act(async () => {
      element.dispatchEvent(event);
    });
  return {
    ui,
    find,
    /** The button whose whole text is `text`. */
    button: (text: string) => buttonWhere(text, (item) => item.textContent),
    /** The button whose text before its note is `label`. */
    labelledButton: (label: string) =>
      buttonWhere(label, (item) => item.firstChild?.textContent ?? ""),
    figure: () => find("figure"),
    fire,
    click: (element: Element) => fire(element, new MouseEvent("click", { bubbles: true })),
    key: (element: Element, key: string) =>
      fire(element, new KeyboardEvent("keydown", { key, bubbles: true })),
    /** The `data-kind` of each element of `selector`. */
    kinds: (selector: string) =>
      [...ui.container.querySelectorAll(selector)].map((item) => item.getAttribute("data-kind")),
    /** Renders a figure of `className` that the engine lays out, and waits for its drawing. */
    renderLaidOut: async (className: string, node: ReactNode) => {
      await ui.render(node);
      // The first layout loads the engine, which can take a few seconds on a busy machine.
      await waitForReact(() => void find(`.${className} svg.tack-map`), { timeout: 15_000 });
      return find("figure.tack-figure");
    },
  };
}
