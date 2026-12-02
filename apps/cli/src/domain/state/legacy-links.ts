/**
 * States written before mounts had an owner spell a docs mount's delivery `{ "_tag": "docs" }`.
 * They are still format 1, so the read accepts that spelling and the next write stores the new one:
 * a `mount` delivery owned by the docs extension. A later release drops this read once every state
 * in use has been written again.
 */

type JsonObject = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && Array.isArray(value) === false;

/** One link evidence or record, with a legacy docs delivery spelled as an owned mount. */
const withMountDelivery = (link: unknown): unknown =>
  isObject(link) && isObject(link["delivery"]) && link["delivery"]["_tag"] === "docs"
    ? { ...link, delivery: { _tag: "mount" }, owner: "docs" }
    : link;

/** One journal entry, whose evidence and replaced evidence are spelled as records are. */
const withMountEntry = (entry: unknown): unknown =>
  isObject(entry)
    ? {
        ...entry,
        ...("link" in entry ? { link: withMountDelivery(entry["link"]) } : {}),
        ...("previous" in entry ? { previous: withMountDelivery(entry["previous"]) } : {}),
      }
    : entry;

/** The document with every legacy docs delivery of its links and journal read as a mount. */
export const readLegacyLinks = (document: unknown): unknown => {
  if (isObject(document) === false || isObject(document["data"]) === false) return document;
  const data = document["data"];
  const links = data["links"];
  const journal = data["journal"];
  return {
    ...document,
    data: {
      ...data,
      ...(Array.isArray(links) ? { links: links.map(withMountDelivery) } : {}),
      ...(Array.isArray(journal) ? { journal: journal.map(withMountEntry) } : {}),
    },
  };
};
