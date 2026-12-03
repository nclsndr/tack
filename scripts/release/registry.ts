import { extensionManifests } from "../../packages/definitions/src/extension/manifests.ts";
import { publishedPackageName } from "../../packages/definitions/src/shared/published-name.ts";

/** The packages a release publishes, docs first: the CLI never names a docs version npm lacks. */
export const publishedPackages = [
  extensionManifests.docs.payloadPackage,
  publishedPackageName,
] as const;

/** Requests a URL; tests pass a fake. */
type Request = (url: string) => Promise<Response>;

const versionsIn = (document: unknown): ReadonlyArray<string> => {
  const versions: unknown =
    typeof document === "object" && document !== null && "versions" in document
      ? document.versions
      : undefined;
  return typeof versions === "object" && versions !== null ? Object.keys(versions) : [];
};

/** The versions npm has of a package: none when it does not know the package. */
export const publishedVersions = async (
  name: string,
  request: Request = (url) => fetch(url),
): Promise<ReadonlyArray<string>> => {
  const response = await request(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
  if (response.status === 404) return [];
  if (response.ok === false) throw new Error(`npm answered ${response.status} for ${name}.`);
  const document: unknown = await response.json();
  return versionsIn(document);
};

/**
 * Waits until npm serves a version of every package: a publish is visible to installs a moment
 * later. Fails with the missing packages when it never is.
 */
export const waitForVersion = async (
  names: ReadonlyArray<string>,
  version: string,
  {
    request = (url: string) => fetch(url),
    wait = (milliseconds: number) => new Promise<void>((done) => setTimeout(done, milliseconds)),
    attempts = 30,
  }: {
    readonly request?: Request;
    readonly wait?: (milliseconds: number) => Promise<void>;
    readonly attempts?: number;
  } = {},
): Promise<void> => {
  let missing: ReadonlyArray<string> = names;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await wait(10_000);
    const found = await Promise.all(
      names.map(async (name) => (await publishedVersions(name, request)).includes(version)),
    );
    missing = names.filter((_, index) => found[index] === false);
    if (missing.length === 0) return;
  }
  throw new Error(
    `npm does not serve ${missing.map((name) => `${name}@${version}`).join(" and ")} yet.`,
  );
};
