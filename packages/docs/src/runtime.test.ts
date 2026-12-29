import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const route = vi.hoisted(() => ({ pathname: "/page" }));
vi.mock("./app/router.tsx", () => ({
  Content: () => createElement("p", null, "MDX content"),
  useLocation: () => ({ pathname: route.pathname }),
  useNavigate: () => () => undefined,
  useNavigationType: () => "POP",
  NavigationType: { Pop: "POP", Push: "PUSH", Replace: "REPLACE" },
  pathnameToRouteService: () => undefined,
}));
import type { ReaderBoot } from "./protocol/boot.ts";
import { SourceBlock } from "./runtime.tsx";
import { readerLayout } from "./runtime.test-support.ts";
const page = {
  id: "/repo/page.mdx",
  path: "/repo/page.mdx",
  relativePath: "page.mdx",
  route: "/page",
  title: "First reader",
  metadata: { title: "First reader", tags: [] },
  blocks: [],
  imports: [],
  searchText: "",
  source: "",
};
const boot: ReaderBoot = {
  projectRoot: "/repo",
  project: { name: "repo" },
  resources: [],
  checkout: null,
  pages: [page],
  revision: "one",
  token: "test",
  metadata: { types: [], statuses: [], tags: [] },
  archive: [],
};
beforeEach(() => {
  route.pathname = "/page";
});
afterEach(() => {
  vi.unstubAllGlobals();
});
describe("reader layout", () => {
  it("renders folder navigation, outline, search filters and source copy controls", () => {
    const html = renderToStaticMarkup(readerLayout({ boot, sourceModules: {} }));
    expect(html).toContain("First reader");
    expect(html).toContain("Search pages");
    expect(html).toContain("Contents");
    expect(html).toContain("Copy selection");
    expect(html).toContain("Open in editor");
  });
  it("uses repository navigation and page layouts", () => {
    const html = renderToStaticMarkup(
      readerLayout({
        boot: {
          ...boot,
          pages: [{ ...page, metadata: { ...page.metadata, layout: "focus" } }],
        },
        sourceModules: {
          Navigation: ({ children }) => createElement("nav", { "data-repo": "nav" }, children),
          layouts: {
            focus: ({ children }) => createElement("section", { "data-repo": "layout" }, children),
          },
        },
      }),
    );
    expect(html).toContain('data-repo="nav"');
    expect(html).toContain('data-repo="layout"');
  });
  it("keeps source-qualified resources distinct and selects only the current source's modules", () => {
    route.pathname = "/alpha";
    const alpha = {
      ...page,
      id: "/alpha/readme.md",
      route: "/alpha",
      title: "Readme",
      resource: {
        sourceRegistrationId: "alpha",

        name: "docs",
        sourcePath: "/sources/alpha",
      },
    };
    const beta = {
      ...alpha,
      id: "/beta/readme.md",
      route: "/beta",
      resource: { ...alpha.resource, sourceRegistrationId: "beta", sourcePath: "/sources/beta" },
    };
    const html = renderToStaticMarkup(
      readerLayout({
        boot: { ...boot, pages: [alpha, beta] },
        sourceModules: {
          resources: {
            "alpha:docs": {
              Navigation: ({ children }) =>
                createElement("div", { "data-alpha-nav": true }, children),
            },
            "beta:docs": {
              Navigation: ({ children }) =>
                createElement("div", { "data-beta-nav": true }, children),
            },
          },
        },
      }),
    );
    expect(html).toContain("alpha / docs");
    expect(html).toContain("beta / docs");
    expect(html).toContain('data-alpha-nav="true"');
    expect(html).not.toContain('data-beta-nav="true"');
  });
  it("shows an unavailable resource beside healthy pages", () => {
    const html = renderToStaticMarkup(
      readerLayout({
        boot: {
          ...boot,
          issues: [
            {
              resource: { sourceRegistrationId: "broken", name: "notes" },
              sourcePath: "/sources/broken",
              code: "resource-load",
              message: "Reader settings failed.",
            },
          ],
        },
        sourceModules: {},
      }),
    );
    expect(html).not.toContain("Some documentation is unavailable.");
    expect(html).toContain("1 resource unavailable");
    expect(html).toContain("First reader");
  });
  it("wraps semantic blocks with physical source identifiers and versions", () => {
    expect(
      renderToStaticMarkup(
        createElement(
          SourceBlock,
          { id: "block", file: "/repo/page.mdx", version: "v" },
          "Authored text",
        ),
      ),
    ).toContain('data-content-version="v"');
  });
  it("opens the first declared page at the root route and handles missing routes", () => {
    route.pathname = "/";
    const root = renderToStaticMarkup(readerLayout({ boot, sourceModules: {} }));
    expect(root).toContain("MDX content");
    expect(root).not.toContain("No pages");
    route.pathname = "/missing";
    const missing = renderToStaticMarkup(readerLayout({ boot, sourceModules: {} }));
    expect(missing).toContain("Page not found");
    expect(missing).toContain("No page has the route <code>/missing</code>");
    expect(missing).not.toContain("Choose a page");
    route.pathname = "/docs/00000000-0000-4000-8000-000000000000/shared/handbook/page";
    expect(renderToStaticMarkup(readerLayout({ boot, sourceModules: {} }))).toContain(
      "Page not found",
    );
    route.pathname = "/";
    expect(
      renderToStaticMarkup(readerLayout({ boot: { ...boot, pages: [] }, sourceModules: {} })),
    ).toMatch(/class="tack-file-count[^"]*">0<\/span>/);
    expect(
      renderToStaticMarkup(readerLayout({ boot: { ...boot, pages: [] }, sourceModules: {} })),
    ).toContain("No pages");
    route.pathname = "/missing";
    expect(
      renderToStaticMarkup(readerLayout({ boot: { ...boot, pages: [] }, sourceModules: {} })),
    ).toContain("No pages");
  });
  it("says why at the address of a skipped page, also when no page loads", () => {
    const message = "/repo/docs/oncall.mdx:3: imported source ./gone.ts cannot be read.";
    const skipping: ReaderBoot = {
      ...boot,
      resources: [
        {
          sourceRegistrationId: "team",
          name: "handbook",
          sourcePath: "/repo",
          directoryPath: "/repo/docs",
        },
      ],
      issues: [
        {
          resource: { sourceRegistrationId: "team", name: "handbook" },
          sourcePath: "/repo",
          code: "document-load",
          path: "/repo/docs/oncall.mdx",
          message,
        },
      ],
    };
    const shown = (pathname: string, pages: ReaderBoot["pages"]) => {
      route.pathname = pathname;
      return renderToStaticMarkup(
        readerLayout({ boot: { ...skipping, pages }, sourceModules: {} }),
      );
    };

    [[page], []].forEach((pages) => {
      const html = shown("/docs/team/handbook/oncall", pages);
      expect(html).toContain("<h1>Page skipped</h1>");
      expect(html).toContain(message);
      expect(html).toMatch(/href="[a-z]+:\/\/file\/repo\/docs\/oncall\.mdx:1"/);
      expect(html).not.toContain("Page not found");
      expect(html).not.toContain("No pages</h1>");
    });
    expect(shown("/docs/team/handbook/other", [page])).toContain("Page not found");
    expect(shown("/", [])).not.toContain("Page skipped");
  });
  it("hands the folder navigation to a repository navigation module", () => {
    const html = renderToStaticMarkup(
      readerLayout({
        boot,
        sourceModules: {
          Navigation: ({ children }) => createElement("div", { "data-module-nav": true }, children),
        },
      }),
    );
    expect(html).toMatch(/<div data-module-nav="true">.*href="\/page"/s);
  });
  it("applies a repository default layout when the page does not name one", () => {
    const html = renderToStaticMarkup(
      readerLayout({
        boot,
        sourceModules: {
          layouts: {
            default: ({ children }) =>
              createElement("section", { "data-default-layout": true }, children),
          },
        },
      }),
    );
    expect(html).toContain('data-default-layout="true"');
  });
});
