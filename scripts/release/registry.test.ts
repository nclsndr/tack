import { describe, expect, it } from "vitest";
import { publishedVersions, waitForVersion } from "./registry.ts";

const answer = (status: number, body: unknown = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const listing = (...versions: ReadonlyArray<string>) =>
  answer(200, { versions: Object.fromEntries(versions.map((version) => [version, {}])) });

const docsUrl = "https://registry.npmjs.org/@tackup%2fdocs";

describe("publishedVersions", () => {
  it("lists what npm has, and nothing for a package npm does not know", async () => {
    expect(await publishedVersions("@tackup/cli", () => listing("0.1.0", "0.0.0"))).toEqual([
      "0.1.0",
      "0.0.0",
    ]);
    expect(await publishedVersions("@tackup/cli", () => answer(404))).toEqual([]);
  });

  it("asks past the registry's cache: the whole document, at a new URL each time", async () => {
    const asks: Array<Ask> = [];
    const ask = () =>
      publishedVersions("@tackup/docs", (url, init) => {
        asks.push({ url, accept: new Headers(init?.headers).get("accept") });
        return answer(404);
      });
    await ask();
    await ask();
    expect(asks.every(({ url }) => url.startsWith(`${docsUrl}?`))).toBe(true);
    expect(asks[0]?.url).not.toBe(asks[1]?.url);
    expect(asks.map(({ accept }) => accept)).toEqual(["application/json", "application/json"]);
  });

  it("fails on any other answer instead of reading it as unpublished", async () => {
    await expect(publishedVersions("@tackup/cli", () => answer(503))).rejects.toThrow("503");
  });
});

type Ask = { readonly url: string; readonly accept: string | null };

/** Waits for `@tackup/docs@0.1.0` against a fake npm and a clock that does not sleep. */
const waitForDocs = async (
  respond: (ask: Ask, index: number) => Promise<Response>,
  names: ReadonlyArray<string> = ["@tackup/docs"],
) => {
  const asks: Array<Ask> = [];
  const waits: Array<number> = [];
  const outcome = await waitForVersion(names, "0.1.0", {
    request: (url, init) => {
      const ask = { url, accept: new Headers(init?.headers).get("accept") };
      asks.push(ask);
      return respond(ask, asks.length);
    },
    wait: (milliseconds) => {
      waits.push(milliseconds);
      return Promise.resolve();
    },
  }).then(
    () => "served",
    (error: unknown) => String(error),
  );
  return { asks, waits, outcome };
};

const isFresh = (ask: Ask) => ask.url.includes("?");

describe("waitForVersion", () => {
  it("asks again until every package has the version", async () => {
    const { waits, outcome } = await waitForDocs(
      (_, index) => (index < 5 ? listing("0.0.0") : listing("0.0.0", "0.1.0")),
      ["@tackup/docs", "@tackup/cli"],
    );
    expect(outcome).toBe("served");
    expect(waits.length).toBeGreaterThan(0);
  });

  it("waits until the cached document that installs read has the version too", async () => {
    let stale = 3;
    const { asks, outcome } = await waitForDocs((ask) =>
      isFresh(ask) || stale-- <= 0 ? listing("0.1.0") : listing("0.0.0"),
    );
    expect(outcome).toBe("served");
    const installs = asks.filter((ask) => isFresh(ask) === false);
    expect(installs).toHaveLength(4);
    expect(installs[0]).toEqual({
      url: docsUrl,
      accept: expect.stringContaining("application/vnd.npm.install-v1+json"),
    });
  });

  it("leaves the cached document alone until npm has the version, so as not to cache a stale one", async () => {
    const { asks } = await waitForDocs(() => listing("0.0.0"));
    expect(asks.every(isFresh)).toBe(true);
  });

  it("waits longer each time, up to half a minute, for 20 minutes in all", async () => {
    const { waits } = await waitForDocs(() => listing("0.0.0"));
    expect(waits.slice(0, 5)).toEqual([5_000, 10_000, 20_000, 30_000, 30_000]);
    expect(Math.max(...waits)).toBe(30_000);
    const total = waits.reduce((sum, milliseconds) => sum + milliseconds, 0);
    expect(total).toBeGreaterThanOrEqual(20 * 60_000);
    expect(total).toBeLessThan(21 * 60_000);
  });

  it("gives up and names what is missing, a package npm does not know included", async () => {
    const { outcome } = await waitForDocs(
      ({ url }) => (url.includes("cli") ? listing("0.1.0") : answer(404)),
      ["@tackup/docs", "@tackup/cli"],
    );
    expect(outcome).toBe("Error: npm does not serve @tackup/docs@0.1.0 yet.");
  });
});
