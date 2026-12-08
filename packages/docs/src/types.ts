import type { ReaderProjectInputSchema } from "@tackup/definitions";
import type { PageQuestion } from "./authoring/questions.ts";

/** A physical range in a saved, authored file. Lines are one-based and inclusive. */
export type SourceReference = {
  path: string;
  startLine: number;
  endLine: number;
  kind?: "data" | "fragment" | "implementation";
};

export type SourceBlock = {
  id: string;
  kind: string;
  readable: string;
  raw: string;
  /** The block's content version, which changes with its authored contents and its contributors'. */
  version: string;
  source: SourceReference;
  contributors: SourceReference[];
  implementations?: SourceReference[];
};

export type DocumentMetadata = {
  title: string;
  type?: string;
  status?: string;
  tags: string[];
  layout?: string;
};

export type DocumentImport = {
  specifier: string;
  identifiers: string[];
  source: SourceReference;
};

/**
 * All docs resources selected for one project reader session: the contract of the engine's `Start`
 * call, so the reader is typed by what it decodes.
 */
export type ReaderProjectInput = typeof ReaderProjectInputSchema.Type;

/** A readable docs directory inside a registered source. */
export type ReaderResource = ReaderProjectInput["resources"][number];

/**
 * A docs resource, or one selected document inside it, that could not join an otherwise usable
 * project corpus. A document issue carries the document's `path`; a resource issue omits it.
 */
export type ReaderResourceIssue = ReaderProjectInput["issues"][number];

/** Identifies the registered source that declared a docs resource. */
export type DocsResourceReference = ReaderResourceIssue["resource"];

/**
 * What a project root has checked out: a named branch, or a detached commit abbreviated to seven
 * characters. A root outside any git repository has no checkout, which the reader shows as `null`.
 */
export type ReaderCheckout =
  | { kind: "branch"; name: string }
  | { kind: "detached"; commit: string };

/** Provenance retained on every document, copied selection, and search result. */
export type ReaderDocumentResource = DocsResourceReference & { sourcePath: string };

export type ReaderDocument = {
  id: string;
  path: string;
  relativePath: string;
  route: string;
  title: string;
  metadata: DocumentMetadata;
  blocks: SourceBlock[];
  imports: DocumentImport[];
  /** The questions the page asks with `<Question>`; a document built by hand may leave it out. */
  questions?: readonly PageQuestion[];
  searchText: string;
  source: string;
  resource?: ReaderDocumentResource;
};

/** One resource's independently loaded documents and any resource-local failure. */
export type ReaderResourceLoadResult = {
  resource: ReaderResource;
  documents: ReaderDocument[];
  issues: ReaderResourceIssue[];
  settings?: ReaderSettings;
};

/** The browser and agent loader's shared, fault-tolerant project corpus. */
export type ReaderProjectCorpus = {
  documents: ReaderDocument[];
  resources: ReaderResourceLoadResult[];
  issues: ReaderResourceIssue[];
  complete: boolean;
};

/** A resource's own source module for one part of the reader; absent keeps the built-in one. */
type SourceModuleSetting = { module?: string };

/** A docs resource's reader settings, with every declared path resolved inside its source. */
export type ReaderSettings = {
  sourceRoot: string;
  /** The file that holds the settings, or the docs directory's `(reader defaults)` pseudo-path. */
  settingsPath: string;
  content: { root: string; include: string[]; exclude: string[] }[];
  /** `archive` holds absolute folders whose documents leave the main index for its archive shelf. */
  navigation: SourceModuleSetting & { archive?: string[] };
  layouts: SourceModuleSetting;
  components: SourceModuleSetting;
  metadata: {
    preset?: "working-docs";
    types: string[];
    statuses: string[];
  };
};

export type CopyMode = "readable" | "raw" | "reference";

export type CopyInput = {
  blocks: SourceBlock[];
  readable?: string;
  state?: Record<string, unknown>;
  mode?: CopyMode;
  includeImplementations?: boolean;
  /** Saved sources indexed by absolute path, for raw imported-data context. */
  sources?: Record<string, string>;
  /** Docs resources that supplied the selected blocks. */
  resources?: ReaderDocumentResource[];
};
