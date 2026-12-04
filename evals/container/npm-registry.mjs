// The npm stand-in: serves the registry that npm-registry-build.mjs wrote, read-only, on the task
// container's loopback, at the port of `npm_config_registry`.
//   node npm-registry.mjs <registry directory>
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

const [directory] = process.argv.slice(2);
const documents = JSON.parse(await readFile(join(directory, "registry.json"), "utf8"));
const tarballs = new Set(
  Object.values(documents).flatMap(({ versions }) =>
    Object.values(versions).map(({ dist }) => dist.tarball),
  ),
);
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://registry").pathname).slice(1);
  if (Object.hasOwn(documents, path)) {
    const { versions, ...document } = documents[path];
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        ...document,
        versions: Object.fromEntries(
          Object.entries(versions).map(([version, { dist, ...manifest }]) => [
            version,
            {
              ...manifest,
              dist: { ...dist, tarball: `http://${request.headers.host}/-/${dist.tarball}` },
            },
          ]),
        ),
      }),
    );
  } else if (path.startsWith("-/") && tarballs.has(path.slice(2))) {
    const tarball = createReadStream(join(directory, "tarballs", path.slice(2)));
    tarball.once("open", () => {
      response.writeHead(200, { "content-type": "application/octet-stream" });
      tarball.pipe(response);
    });
    // A package of another platform has a document and no tarball.
    tarball.once("error", () => response.writeHead(404).end());
  } else {
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "Not found" }));
  }
});
const { hostname, port } = new URL(process.env.npm_config_registry);
server.listen(Number(port), hostname, () =>
  console.log(`Serving on port ${server.address().port}`),
);
