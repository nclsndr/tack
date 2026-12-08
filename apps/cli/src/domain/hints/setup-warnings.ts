import { plural } from "@tackup/definitions";
import { adapterDescriptor } from "../adapters/adapter.ts";
import type { AdapterId, SameNameRule } from "../adapters/adapter-schema.ts";
import type { LinkableAddress, SelectableAddress } from "../sources/catalog-schema.ts";
import { argvLine } from "./next-commands.ts";

/**
 * A setup warning: something about how sources, projects and links are set up that costs a
 * teammate resources or leaks them, found while a command reads the setup. It is a diagnostic of
 * severity `warning` that never changes a command's classification or exit code, and names the
 * command or the lines that settle it. Each code has one builder here, which owns its wording.
 */
export type SetupWarning = {
  readonly code:
    | "resource-shadowed"
    | "resource-name-clash"
    | "projects-unmatched"
    | "root-source-unregistered"
    | "link-not-ignored";
  readonly message: string;
  /** The command that settles it, as argv; absent when the fix is an edit the message names. */
  readonly next?: ReadonlyArray<string>;
  /** What it is about, published as `details.subject`. */
  readonly subject: { readonly [key: string]: unknown };
};

/** Names a resource as `tack pick` reads it, `source:kind:name`. */
type Reference = (address: SelectableAddress) => string;

const and = (words: ReadonlyArray<string>) => new Intl.ListFormat("en").format(words);
const or = (words: ReadonlyArray<string>) =>
  new Intl.ListFormat("en", { type: "disjunction" }).format(words);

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

/** What one adapter's harness does with the pair, by its documented rule, or that none is documented. */
const sameNameRule = (adapter: AdapterId, kind: LinkableAddress["kind"]) =>
  adapterDescriptor(adapter).sameName?.[kind];

/** Warns that a user resource and a project resource of one name reach the same harnesses. */
export const shadowedWarning = (shadow: ShadowedResource, reference: Reference): SetupWarning => {
  const { adapters, project, projectName, user } = shadow;
  const exclude = ["tack", "pick", "exclude", reference(project), "--project", projectName];
  const rules = adapters.map((adapter) => {
    const rule = sameNameRule(adapter, project.kind);
    return rule === undefined
      ? `which one ${adapter} uses is not documented`
      : `${adapter} ${ruleWords[rule]}`;
  });
  return {
    code: "resource-shadowed",
    message: `Two different ${project.kind}s named ${project.name} reach ${and(adapters)}: ${reference(user)} from the user's folder and ${reference(project)} from project ${projectName}. By its harness's documentation, ${and(rules)}. Run ${argvLine(exclude)} to keep only the user's.`,
    next: exclude,
    subject: {
      addresses: [user, project],
      projectName,
      rules: adapters.map((adapter) => ({
        adapter,
        rule: sameNameRule(adapter, project.kind) ?? "not-documented",
      })),
    },
  };
};

/** Warns that registered sources hold resources of one kind under one name. */
export const nameClashWarning = (
  addresses: ReadonlyArray<SelectableAddress>,
  reference: Reference,
): SetupWarning => {
  const [first] = addresses;
  const kind = first?.kind ?? "resource";
  const name = first?.name ?? "";
  return {
    code: "resource-name-clash",
    message: `${addresses.length} sources hold ${kind === "agent" ? "an" : "a"} ${kind} named ${name}: ${and(addresses.map(reference))}. Name the one you mean by its source in a pick, and keep both out of one folder: in one namespace they collide, across the user and a project they shadow each other. tack catalog lists each reference.`,
    next: ["tack", "catalog"],
    subject: { addresses: [...addresses], kind, name },
  };
};

/** Warns that a resource lists only projects that no registered project is named. */
export const unmatchedProjectsWarning = (
  address: SelectableAddress,
  projects: ReadonlyArray<string>,
  reference: Reference,
): SetupWarning => {
  const add = ["tack", "project", "add", projects[0] ?? "NAME"];
  return {
    code: "projects-unmatched",
    message: `${reference(address)} has projects: [${projects.join(", ")}] in its metadata, and no registered project is named ${or(projects)}, so no project selects it by default. Register the project from its repository with ${argvLine(add)}, or correct the name in its metadata.`,
    next: add,
    subject: { address, projects: [...projects] },
  };
};

/**
 * Warns that a project root holds a `tack.yaml` that no registered source reads, so the project
 * gets none of what it declares.
 */
export const rootSourceWarning = (root: string, projectName: string): SetupWarning => ({
  code: "root-source-unregistered",
  message: `Project ${projectName}'s root ${root} holds a tack.yaml that no registered source reads, so none of its resources are linked. Register it from that folder with tack source add .`,
  next: ["tack", "source", "add", "."],
  subject: { projectName, root },
});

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
