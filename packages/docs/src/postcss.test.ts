import { describe, expect, it } from "vitest";
import { isolateReaderStylesheet } from "./postcss.ts";

const stylesheet = "/reader/src/reader.css";
const tailwind = { postcssPlugin: "tailwind" };
const projectPlugin = { postcssPlugin: "project" };

describe("reader stylesheet PostCSS isolation", () => {
  it("processes the reader stylesheet with the reader plugins only", () => {
    const options = isolateReaderStylesheet(
      () => ({ plugins: [projectPlugin], map: { inline: false } }),
      stylesheet,
      [tailwind],
    );
    expect(options({ resourcePath: stylesheet })).toEqual({ plugins: [tailwind], config: false });
  });
  it("tells postcss-loader not to search for a configuration of its own", () => {
    expect(isolateReaderStylesheet(undefined, stylesheet, [tailwind]).config).toBe(false);
  });
  it("keeps the project's configuration for every other stylesheet", () => {
    const context = { resourcePath: "/project/docs/style.css" };
    const fromFunction = isolateReaderStylesheet(
      (received: typeof context) => ({ plugins: [projectPlugin], from: received.resourcePath }),
      stylesheet,
      [tailwind],
    );
    expect(fromFunction(context)).toEqual({
      plugins: [projectPlugin],
      from: context.resourcePath,
    });
    const fromObject = isolateReaderStylesheet({ plugins: [projectPlugin] }, stylesheet, [
      tailwind,
    ]);
    expect(fromObject(context)).toEqual({ plugins: [projectPlugin] });
    expect(isolateReaderStylesheet(undefined, stylesheet, [tailwind])(context)).toEqual({});
  });
});
