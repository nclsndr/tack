import { plural } from "@tackup/definitions";
import { adapterDescriptor } from "../adapters/adapter.ts";
import type { AdapterId, SameNameRule } from "../adapters/adapter-schema.ts";
import type { LinkableAddress, SelectableAddress } from "../sources/catalog-schema.ts";
import { andList, orList } from "../word-lists.ts";
import { argvLine } from "./next-commands.ts";

/** The code of each setup warning, which is also the ID of its doctor check. */
export const setupWarningCodes = [
  "resource-shadowed",
  "resource-name-clash",
  "projects-unmatched",
  "root-source-unregistered",
  "link-not-ignored",
] as const;

/**
 * A setup warning: something about how sources, projects and links are set up that costs a
 * teammate resources or leaks them, found while a command reads the setup. It is a diagnostic of
 * severity `warning` that never changes a command's classification or exit code, and names the
 * command or the lines that settle it. Each code has one builder here, which owns its wording.
 */
export type SetupWarning = {
  readonly code: (typeof setupWarningCodes)[number];
  readonly message: string;
  /** The command that settles it, as argv; absent when the fix is an edit the message names. */
  readonly next?: ReadonlyArray<string>;
  /** What it is about, published as `details.subject`. */
  readonly subject: { readonly [key: string]: unknown };
};

/** Names a resource as `tack pick` reads it, `source:kind:name`. */
type Reference = (address: SelectableAddress) => string;

/**
 * Two different resources of one kind and name that the same adapters link, one into the user's
 * folders and one into a project's, so each harness those adapters serve reaches both.
 */
export type ShadowedResource = {
  readonly adapters: ReadonlyArray<AdapterId>;
  readonly projectName: string;
  readonly user: LinkableAddress;
  readonly project: LinkableAddress;
};

const ruleWords = {
  user: "uses the user's",
  project: "uses the project's",
  both: "lists both",
} as const satisfies Record<SameNameRule, string>;

/**
 * What the harness an adapter is named for does with the pair, by that harness's documentation, or
 * undefined when it documents none. Other harnesses that read the same folder may differ.
 */
const sameNameRule = (adapter: AdapterId, kind: LinkableAddress["kind"]) =>
  adapterDescriptor(adapter).sameName?.[kind];

/** Warns that a user resource and a project resource of one name reach the same harnesses. */
export const shadowedWarning = (shadow: ShadowedResource, reference: Reference): SetupWarning => {
  const { adapters, project, projectName, user } = shadow;
  const exclude = ["tack", "pick", "exclude", reference(project), "--project", projectName];
  const rules = adapters.map((adapter) => ({
    adapter,
    rule: sameNameRule(adapter, project.kind) ?? ("not-documented" as const),
  }));
  const ruleText = ({ adapter, rule }: (typeof rules)[number]) =>
    rule === "not-documented"
      ? `which one ${adapter} uses is not documented`
      : `${adapter} ${ruleWords[rule]}`;
  return {
    code: "resource-shadowed",
    message: `Two different ${project.kind}s named ${project.name} reach the folders of ${andList(adapters)}: ${reference(user)} from the user's folder and ${reference(project)} from project ${projectName}. By the documentation of the harness each adapter is named for, ${andList(rules.map(ruleText))}. Run ${argvLine(exclude)} to keep only the user's.`,
    next: exclude,
    subject: { addresses: [user, project], projectName, rules },
  };
};

/** Resources of one kind and name that several registered sources hold. */
export type NameClash = {
  readonly kind: SelectableAddress["kind"];
  readonly name: string;
  readonly addresses: ReadonlyArray<SelectableAddress>;
};

/** Warns that registered sources hold resources of one kind under one name. */
export const nameClashWarning = (
  { addresses, kind, name }: NameClash,
  reference: Reference,
): SetupWarning => ({
  code: "resource-name-clash",
  message: `${addresses.length} sources hold the ${kind} ${name}: ${andList(addresses.map(reference))}. Name the one you mean by its source in a pick, and keep both out of one folder: in one namespace they collide, across the user and a project they shadow each other. tack catalog lists each reference.`,
  next: ["tack", "catalog"],
  subject: { addresses: [...addresses], kind, name },
});

/** Warns that a resource lists only projects that no registered project is named. */
export const unmatchedProjectsWarning = (
  address: SelectableAddress,
  projects: readonly [string, ...string[]],
  reference: Reference,
): SetupWarning => {
  const [name] = projects;
  // Run from anywhere, the command names the repository; its own folder needs no flag.
  const add = ["tack", "project", "add", name, "--repository-cwd", "PATH"];
  return {
    code: "projects-unmatched",
    message: `${reference(address)} has projects: [${projects.join(", ")}] in its metadata, and no registered project is named ${orList(projects)}, so no project selects it by default. Register the project from its repository with tack project add ${name}, or correct the name in its metadata.`,
    next: add,
    subject: { address, projects: [...projects] },
  };
};

/**
 * Warns that a project root holds a `tack.yaml` that no registered source reads, so the project
 * gets none of what it declares.
 */
export const rootSourceWarning = (root: string, projectName: string): SetupWarning => {
  // The root by path, so the command registers it from any folder; from the root it is `.`.
  const add = ["tack", "source", "add", root];
  return {
    code: "root-source-unregistered",
    message: `Project ${projectName}'s root ${root} holds a tack.yaml that no registered source reads, so none of its resources are linked. Register it with tack source add . from that folder, or ${argvLine(add)} from anywhere.`,
    next: add,
    subject: { projectName, root },
  };
};

/**
 * Warns that Git does not ignore links Tack keeps in a project, so they show as untracked files a
 * commit can take; the message holds the `.gitignore` lines to add.
 */
export const unignoredLinksWarning = (
  projectName: string,
  lines: ReadonlyArray<string>,
): SetupWarning => ({
  code: "link-not-ignored",
  message: `Git does not ignore ${plural(lines.length, "link")} Tack keeps in project ${projectName}, so a commit can take ${lines.length === 1 ? "it" : "them"}. Add to its .gitignore: ${lines.join(" ")}`,
  subject: { lines: [...lines], projectName },
});
