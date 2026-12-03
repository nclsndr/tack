/** What the tagging run does: nothing, or a tag that it creates or finds, then the publish. */
export type TagDecision =
  | { readonly kind: "none"; readonly reason: string }
  | { readonly kind: "tag"; readonly tag: string; readonly create: boolean };

/**
 * Decides whether a commit gets the tag of its version. A push qualifies when it merged a version
 * pull request; a manual run only for the first release, while no version has a tag.
 *
 * @param facts.tags - Each `v*` tag and the commit it names.
 * @param facts.releaseMerge - Whether the commit merged a version pull request of this repository.
 */
export const tagDecision = (facts: {
  readonly event: string;
  readonly version: string;
  readonly head: string;
  readonly tags: ReadonlyMap<string, string>;
  readonly releaseMerge: boolean;
}): TagDecision => {
  const tag = `v${facts.version}`;
  const tagged = facts.tags.get(tag);
  if (tagged === facts.head) return { kind: "tag", tag, create: false };
  if (tagged !== undefined) return { kind: "none", reason: `${tag} names ${tagged}.` };
  const allowed = facts.event === "push" ? facts.releaseMerge : facts.tags.size === 0;
  return allowed
    ? { kind: "tag", tag, create: true }
    : { kind: "none", reason: `${facts.event} on ${facts.head} does not release ${tag}.` };
};

/** The bump that a merged version came from, as its number shows it. */
export const bumpOf = (version: string, firstRelease: boolean): "patch" | "minor" =>
  firstRelease === false && version.endsWith(".0") === false ? "patch" : "minor";
