/**
 * States written before docs became an extension store a project's docs settings as its `docs`.
 * They are still format 1, so the read takes that key as the project's docs slice,
 * `extensions.docs`, and the next write stores it there. A project that holds both keeps both, so
 * the state fails to read rather than one silently replacing the other. A later release drops this
 * read once every state in use has been written again.
 */

type JsonObject = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && Array.isArray(value) === false;

/** One project record with its legacy docs settings read as its docs slice. */
const withDocsSlice = (project: unknown): unknown => {
  if (isObject(project) === false || "docs" in project === false) return project;
  const { docs, ...rest } = project;
  const extensions = isObject(rest["extensions"]) ? rest["extensions"] : {};
  return "docs" in extensions ? project : { ...rest, extensions: { ...extensions, docs } };
};

/** The document with each project's legacy docs settings read as its docs slice. */
export const readLegacyDocsSettings = (document: unknown): unknown => {
  if (isObject(document) === false || isObject(document["data"]) === false) return document;
  const data = document["data"];
  const projects = data["projects"];
  return Array.isArray(projects)
    ? { ...document, data: { ...data, projects: projects.map(withDocsSlice) } }
    : document;
};
