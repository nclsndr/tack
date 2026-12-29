import { extensionDirectory } from "./folders.ts";
import { type ExtensionId, extensionIds } from "./ids.ts";
import type { SlotName } from "./slots.ts";

/** What the core knows of one extension whether it is enabled or not. */
export type ExtensionManifest = {
  readonly id: ExtensionId;
  /** The extension's name in text. */
  readonly title: string;
  /** What the extension adds, in a few words, as `tack extension` lists it. */
  readonly summary: string;
  /**
   * The npm package the extension needs at run time and Tack does not carry, installed beside
   * Tack by the package manager that installed it. Absent when the extension needs none.
   */
  readonly payloadPackage?: string;
  /**
   * The registration ID of the extension's built-in source, which ships its skills in the
   * `extensions/ID` folder of Tack's built-ins and joins the catalog while the extension is on.
   * Every extension ships at least the skill that teaches it.
   */
  readonly builtinSourceId: string;
  /** The slots its implementation fills, so a run loads it only for one of them or its commands. */
  readonly fills: ReadonlyArray<SlotName>;
  /** The skills that source ships, sorted. */
  readonly skills: ReadonlyArray<string>;
  /** The name that source declares, its label; reserved for it whether the extension is on or off. */
  readonly builtinSourceName: string;
  /**
   * The folders of the extension's state folder that hold one folder per project, named after the
   * project, such as the docs reviews. `project rename` moves a project's folder in each to its new
   * name, whether the extension is on or off. Absent when the extension keys nothing by a project's
   * name.
   */
  readonly projectFolders?: ReadonlyArray<string>;
};

/**
 * Why a run cannot reach an extension's payload package: it is missing, it is at another version
 * than Tack, or Tack was installed by a package manager whose global install cannot hold it.
 */
export type PayloadRefusal = {
  readonly code: "extension-package-missing" | "extension-package-version-mismatch";
  readonly message: string;
  /** The command that installs what is missing, as argv. */
  readonly command: ReadonlyArray<string>;
  /** The package manager that cannot hold a payload package, when Tack was installed with one. */
  readonly installer?: "pnpm" | "volta";
};

/** The manifest of every extension, read by the core whatever the switches. */
export const extensionManifests = {
  docs: {
    id: "docs",
    title: "Docs",
    summary: "attach, mount, search and serve documentation",
    payloadPackage: "@tackup/docs",
    builtinSourceId: "8d4cfca7-0c75-43d7-b28c-b9d5cdb780a0",
    fills: [
      "mountRequests",
      "sourceMounts",
      "statusProject",
      "checkRules",
      "checkResourceRules",
      "explorer",
      "doctorChecks",
    ],
    skills: ["use-tack-docs", "write-reader-figures"],
    builtinSourceName: "tack-docs",
    projectFolders: ["reviews"],
  },
  scripts: {
    id: "scripts",
    title: "Scripts",
    summary: "run the scripts sources declare",
    builtinSourceId: "666950ac-a903-4505-aaef-dacd3780abdc",
    fills: ["doctorChecks"],
    skills: ["author-tack-scripts"],
    builtinSourceName: "tack-scripts",
  },
} as const satisfies { readonly [Id in ExtensionId]: ExtensionManifest & { readonly id: Id } };

/** Every manifest, each read through the full manifest type. */
const manifests: { readonly [Id in ExtensionId]: ExtensionManifest } = extensionManifests;

/** Whether an extension's implementation fills a slot, known without loading it. */
export const fillsSlot = (id: ExtensionId, slot: SlotName): boolean =>
  manifests[id].fills.includes(slot);

/** The folders an extension declares in its manifest's `projectFolders`. */
type ProjectFolderOf<Id extends ExtensionId> = (typeof extensionManifests)[Id] extends {
  readonly projectFolders: ReadonlyArray<infer Folder extends string>;
}
  ? Folder
  : never;

const projectFolderPath = (
  stateDirectory: string,
  id: ExtensionId,
  folder: string,
  projectName: string,
) => `${extensionDirectory(stateDirectory, id)}/${folder}/${projectName}`;

/** The folder in which an extension keeps one project's files, inside one of its `projectFolders`. */
export const extensionProjectFolder = <Id extends ExtensionId>(
  stateDirectory: string,
  id: Id,
  folder: ProjectFolderOf<Id>,
  projectName: string,
) => projectFolderPath(stateDirectory, id, folder, projectName);

/**
 * Every folder an extension keeps a project's files in, whatever the switches: one function per
 * declared folder, from a project name to its path.
 */
export const projectFoldersIn = (
  stateDirectory: string,
): ReadonlyArray<(projectName: string) => string> =>
  extensionIds.flatMap((id) =>
    (manifests[id].projectFolders ?? []).map(
      (folder) => (projectName: string) =>
        projectFolderPath(stateDirectory, id, folder, projectName),
    ),
  );

/** The registration ID of an extension's built-in source. */
export const builtinSourceIdOf = (id: ExtensionId): string => manifests[id].builtinSourceId;

/** The labels of Tack's built-in sources, its own and each extension's, which no other source takes. */
export const builtinSourceNames: ReadonlyArray<string> = [
  "tack",
  ...extensionIds.map((id) => manifests[id].builtinSourceName),
];

/** The extension whose built-in source has this registration ID; none for any other source. */
export const extensionOfBuiltinSource = (sourceId: string): ExtensionId | undefined =>
  extensionIds.find((id) => manifests[id].builtinSourceId === sourceId);
