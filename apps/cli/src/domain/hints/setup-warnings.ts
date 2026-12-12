import { plural } from "@tackup/definitions";
import { adapterDescriptor } from "../adapters/adapter.ts";
import type { AdapterId, SameNameRule } from "../adapters/adapter-schema.ts";
import type { LinkableAddress, SelectableAddress } from "../sources/catalog-schema.ts";
import { andList, orList } from "../word-lists.ts";
import { argvLine, projectAddAnywhere } from "./next-commands.ts";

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
  readonly message: string;
  /** The command that settles it, as argv. */
  readonly next: ReadonlyArray<string>;
} & SetupSubject;

/** Each setup warning's code with what it is about, published as `details.subject`. */
type SetupSubject =
  | {
      readonly code: "resource-shadowed";
      readonly subject: {
        readonly addresses: ReadonlyArray<LinkableAddress>;
        readonly projectName: string;
        readonly rules: ReadonlyArray<{
          readonly adapter: AdapterId;
          readonly rule: SameNameRule | "not-documented";
        }>;
      };
    }
  | {
      readonly code: "resource-name-clash";
      readonly subject: { readonly clashes: ReadonlyArray<NameClash> };
    }
  | {
      readonly code: "projects-unmatched";
      readonly subject: {
        readonly address: SelectableAddress;
        readonly projects: ReadonlyArray<string>;
      };
    }
  | {
      readonly code: "root-source-unregistered";
      readonly subject: { readonly projectName: string; readonly root: string };
    }
  | {
      readonly code: "link-not-ignored";
      readonly subject: { readonly lines: ReadonlyArray<string>; readonly projectName: string };
    };

/** Names a resource as `tack pick` reads it, `source:kind:name`. */
type Reference = (address: SelectableAddress) => string;

/**
 * Two different resources of one kind and name that the same adapters link, one into the user's
 * folders and one into a project's, so each harness those adapters serve reaches both.
 */
export type ShadowedResource = {
  readonly adapters: ReadonlyArray<AdapterId>;
  /** The project's context has a fixed profile application, which refuses picks. */
  readonly fixed: boolean;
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
  const { adapters, fixed, project, projectName, user } = shadow;
  // A fixed profile application refuses picks in the project, so the user's side gives way.
  const [exclude, keeps] = fixed
    ? [["tack", "pick", "exclude", reference(user), "--user"], "the project's"]
    : [["tack", "pick", "exclude", reference(project), "--project", projectName], "the user's"];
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
    message: `Two different ${project.kind}s named ${project.name} reach the folders of ${andList(adapters)}: ${reference(user)} from the user's folder and ${reference(project)} from project ${projectName}. By the documentation of the harness each adapter is named for, ${andList(rules.map(ruleText))}. Run ${argvLine(exclude)} to keep only ${keeps}.`,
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

/**
 * Warns that sources, a built-in one among them or not, hold resources of one kind under one name,
 * which a later pull or edit brought: each name is unique across Tack's sources, so the fix is a
 * rename.
 */
export const nameClashWarning = (
  clashes: readonly [NameClash, ...NameClash[]],
  reference: Reference,
): SetupWarning => {
  const held = clashes.map(
    ({ addresses, kind, name }) =>
      `${addresses.length} sources hold the ${kind} ${name}: ${andList(addresses.map(reference))}.`,
  );
  return {
    code: "resource-name-clash",
    message: `${held.join(" ")} Each skill or agent name is unique across Tack's sources: rename all but one of each, never a built-in one: its folder or file, and the name in it. tack catalog lists each reference.`,
    next: ["tack", "catalog"],
    subject: { clashes: clashes.map((clash) => ({ ...clash, addresses: [...clash.addresses] })) },
  };
};

/** Warns that a resource lists only projects that no registered project is named. */
export const unmatchedProjectsWarning = (
  address: SelectableAddress,
  projects: readonly [string, ...string[]],
  reference: Reference,
): SetupWarning => {
  const [name] = projects;
  const add = projectAddAnywhere(name);
  return {
    code: "projects-unmatched",
    message: `${reference(address)} has projects: [${projects.join(", ")}] in its metadata, and no registered project is named ${orList(projects)}, so no project selects it by default. Register the project with ${argvLine(add)}, where PATH is its repository, or correct the name in its metadata.`,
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

/** How many `.gitignore` lines the `link-not-ignored` message quotes; `details` holds them all. */
const quotedIgnoreLines = 3;

/**
 * Warns that Git neither ignores nor tracks paths Tack keeps in a project, so they show as new
 * files a commit can take. The message quotes the first lines to add; the command it names prints
 * them all, one per line, and `details.subject.lines` holds them.
 */
export const unignoredLinksWarning = (
  projectName: string,
  lines: ReadonlyArray<string>,
): SetupWarning => {
  const details = ["tack", "status", "--project", projectName, "--details"];
  const rest = lines.length - quotedIgnoreLines;
  return {
    code: "link-not-ignored",
    message: `Git neither ignores nor tracks ${plural(lines.length, "path")} Tack keeps in project ${projectName}, which a commit can take as new files. Add their lines to its .gitignore, such as ${lines.slice(0, quotedIgnoreLines).join(", ")}${rest > 0 ? `, and ${rest} more` : ""}; ${argvLine(details)} prints every line.`,
    next: details,
    subject: { lines: [...lines], projectName },
  };
};
