import { extensionManifests } from "../../packages/definitions/src/extension/manifests.ts";
import { publishedPackageName } from "../../packages/definitions/src/shared/published-name.ts";

/** The packages a release publishes, docs first: the CLI never names a docs version npm lacks. */
export const publishedPackages = [
  extensionManifests.docs.payloadPackage,
  publishedPackageName,
] as const;

/** Requests a URL; tests pass a fake. */
type Request = (url: string, init?: RequestInit) => Promise<Response>;

const fetchUrl: Request = (url, init) => fetch(url, init);

/** What npm and Bun ask for when they install. */
const installAccept = "application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8, */*";

/** Covers the minutes npm takes to process a publish, then the 5 its cache may keep an answer. */
const patience = 20 * 60_000;

/** The waits between two polls: they double up to half a minute, until `patience` is spent. */
const waits = (next = 5_000, spent = 0): ReadonlyArray<number> =>
  spent >= patience ? [] : [next, ...waits(Math.min(next * 2, 30_000), spent + next)];

const versionsIn = (document: unknown): ReadonlyArray<string> => {
  const versions: unknown =
    typeof document === "object" && document !== null && "versions" in document
      ? document.versions
      : undefined;
  return typeof versions === "object" && versions !== null ? Object.keys(versions) : [];
};

/** The versions one answer of npm lists of a package: none when it does not know the package. */
const listedVersions = async (
  name: string,
  request: Request,
  { query, accept }: { readonly query: string; readonly accept: string },
): Promise<ReadonlyArray<string>> => {
  const url = `https://registry.npmjs.org/${name.replace("/", "%2f")}${query}`;
  const response = await request(url, { headers: { accept } });
  if (response.status === 404) return [];
  if (response.ok === false) throw new Error(`npm answered ${response.status} for ${name}.`);
  const document: unknown = await response.json();
  return versionsIn(document);
};

/**
 * The versions npm has of a package: none when it does not know the package. npm's cache keeps an
 * answer for 5 minutes and ignores `cache-control: no-cache`, so it asks a URL nothing asked before.
 */
export const publishedVersions = (
  name: string,
  request: Request = fetchUrl,
): Promise<ReadonlyArray<string>> =>
  listedVersions(name, request, {
    query: `?fresh=${crypto.randomUUID()}`,
    accept: "application/json",
  });

/**
 * Whether an install gets a version now. The cached document that installs read is asked only once
 * npm has the version: asking it earlier would cache it without the version.
 */
const isServed = async (name: string, version: string, request: Request): Promise<boolean> => {
  if ((await publishedVersions(name, request)).includes(version) === false) return false;
  const install = { query: "", accept: installAccept };
  return (await listedVersions(name, request, install)).includes(version);
};

/**
 * Waits until npm serves a version of every package to installs, which takes minutes after a
 * publish. Fails with the missing packages when it never does.
 */
export const waitForVersion = async (
  names: ReadonlyArray<string>,
  version: string,
  {
    request = fetchUrl,
    wait = (milliseconds: number) => new Promise<void>((done) => setTimeout(done, milliseconds)),
  }: {
    readonly request?: Request;
    readonly wait?: (milliseconds: number) => Promise<void>;
  } = {},
): Promise<void> => {
  let missing = names;
  for (const pause of [0, ...waits()]) {
    if (pause > 0) await wait(pause);
    const served = await Promise.all(missing.map((name) => isServed(name, version, request)));
    missing = missing.filter((_, index) => served[index] === false);
    if (missing.length === 0) return;
  }
  throw new Error(
    `npm does not serve ${missing.map((name) => `${name}@${version}`).join(" and ")} yet.`,
  );
};
