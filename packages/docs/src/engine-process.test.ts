import { createServer, request, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { guardUpgrades } from "./engine-process.ts";

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise((resolve) => {
          server.closeAllConnections();
          server.close(resolve);
        }),
    ),
  );
});

/** A server whose one upgrade listener accepts every socket, as Rsbuild's hot-update socket would. */
async function socketServer(): Promise<number> {
  const server = createServer();
  servers.push(server);
  server.on("upgrade", (_req, socket) => {
    socket.end(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
  });
  guardUpgrades(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No TCP address");
  return address.port;
}

/** Asks for a socket upgrade and answers with the status the server replied. */
function upgrade(port: number, headers: Record<string, string>): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    const sent = request({
      host: "127.0.0.1",
      port,
      path: "/rsbuild-hmr",
      // An empty Host stands for none: the request then sends no Host header at all.
      setHost: headers["Host"] !== "",
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        ...Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== "")),
      },
    });
    sent.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    sent.on("response", (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    sent.on("error", reject);
    sent.end();
  });
}

describe("guardUpgrades", () => {
  it("lets the reader's own page open the socket, with or without an Origin", async () => {
    const port = await socketServer();

    expect(await upgrade(port, { Origin: `http://127.0.0.1:${port}` })).toBe(101);
    expect(
      await upgrade(port, { Origin: `http://localhost:${port}`, Host: `localhost:${port}` }),
    ).toBe(101);
    expect(await upgrade(port, {})).toBe(101);
  });

  it("leaves alone a server Rsbuild did not start", () => {
    expect(() => guardUpgrades(null)).not.toThrow();
  });

  it("refuses an upgrade from another site's page, or naming another host", async () => {
    const port = await socketServer();

    expect(await upgrade(port, { Origin: "https://example.com" })).toBe(403);
    expect(await upgrade(port, { Origin: "null" })).toBe(403);
    expect(await upgrade(port, { Host: "attacker.example:80" })).toBe(403);
    expect(await upgrade(port, { Host: "" })).toBe(403);
  });
});
