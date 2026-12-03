import { nextVersion } from "./bump.ts";

/** An Experimental build's version: the next patch, the pull request and its head commit. */
export const experimentalVersionPattern =
  /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-exp\.pr[1-9]\d*\.g[0-9a-f]{7}$/;

/** The part of an Experimental version that names the pull request and the commit. */
export const experimentalSuffix = (pr: number, sha: string): string =>
  `-exp.pr${pr}.g${sha.slice(0, 7)}`;

/**
 * The version of an Experimental build, such as `0.1.1-exp.pr140.g2cc0baa`: it sorts after the
 * current version and before the next patch. The `g` keeps a commit of digits only a valid identifier.
 *
 * @param current - The version the manifests state.
 * @param sha - The full hash of the pull request's head commit.
 */
export const experimentalVersion = (current: string, pr: number, sha: string): string => {
  if (Number.isSafeInteger(pr) === false || pr < 1)
    throw new Error(`"${pr}" is not a pull request number.`);
  if (/^[0-9a-f]{40}$/.test(sha) === false) throw new Error(`"${sha}" is not a full commit hash.`);
  return `${nextVersion(current, "patch")}${experimentalSuffix(pr, sha)}`;
};
