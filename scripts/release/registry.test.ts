import { describe, expect, it } from "vitest";
import { publishedVersions, waitForVersion } from "./registry.ts";

const answer = (status: number, body: unknown = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("publishedVersions", () => {
  it("lists what npm has, and nothing for a package npm does not know", async () => {
    expect(
      await publishedVersions("@tackup/cli", () =>
        answer(200, { versions: { "0.1.0": {}, "0.0.0": {} } }),
      ),
    ).toEqual(["0.1.0", "0.0.0"]);
    expect(await publishedVersions("@tackup/cli", () => answer(404))).toEqual([]);
  });

  it("asks for the scoped name in one path segment", async () => {
    const urls: Array<string> = [];
    await publishedVersions("@tackup/docs", (url) => {
      urls.push(url);
      return answer(404);
    });
    expect(urls).toEqual(["https://registry.npmjs.org/@tackup%2fdocs"]);
  });

  it("fails on any other answer instead of reading it as unpublished", async () => {
    await expect(publishedVersions("@tackup/cli", () => answer(503))).rejects.toThrow("503");
  });
});

describe("waitForVersion", () => {
  it("asks again until every package has the version", async () => {
    let asked = 0;
    const waits: Array<number> = [];
    await waitForVersion(["@tackup/docs", "@tackup/cli"], "0.1.0", {
      request: () => {
        asked += 1;
        return answer(200, { versions: asked < 3 ? {} : { "0.1.0": {} } });
      },
      wait: (milliseconds) => {
        waits.push(milliseconds);
        return Promise.resolve();
      },
      attempts: 5,
    });
    expect(waits.length).toBeGreaterThan(0);
  });

  it("gives up and names what is missing", async () => {
    await expect(
      waitForVersion(["@tackup/cli"], "0.1.0", {
        request: () => answer(404),
        wait: () => Promise.resolve(),
        attempts: 2,
      }),
    ).rejects.toThrow("@tackup/cli@0.1.0");
  });
});
