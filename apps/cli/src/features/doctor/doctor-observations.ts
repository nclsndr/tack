import { renamedSourcesCheck, resourceNameTakenCode } from "../../domain/sources/catalog-schema.ts";
import { pickReferenceFor } from "../../domain/references/resource-reference.ts";
import type { ImportsDisplay } from "../imports/import-display.ts";
import { compareCodeUnits, plural, selectorFlags, skippedCheck, sorted } from "@tackup/definitions";
import type { UnsyncedHookEntries } from "../../domain/settings-entries/plan-schema.ts";
import type { StatusDestination, StatusReport } from "../../domain/status/status-schema.ts";
import { splitOwedRemovals } from "../../domain/links/mount-schema.ts";
import { destinationPlace } from "../../domain/status/destination-place.ts";
import { projectHooksText } from "../../domain/status/project-hooks.ts";
import type { DoctorCheck } from "../../domain/doctor/doctor-schema.ts";
import type { CheckoutObservation } from "../projects/checkout.ts";
import { declarationResourceKeyChoice } from "../../domain/sources/source-schema.ts";
import { catalogLabelClashes } from "../../domain/sources/catalog-report.ts";
import { setupWarningCodes, type SetupWarning } from "../../domain/hints/setup-warnings.ts";
import { declaresNothing } from "../../domain/sources/source-inspection.ts";
import { sourceLengthWarnings } from "../../domain/sources/source-guidance.ts";

/** Builds the argv of a suggested command, carrying the operator's state directory. */
type NextCommand = (argv: ReadonlyArray<string>) => ReadonlyArray<string>;

/** What each setup check says when it finds nothing. */
const setupCheckOk = {
  "resource-shadowed":
    "No harness reaches two different resources of one name from the user's folder and a project's.",
  "projects-unmatched":
    "Every resource that lists projects in its metadata names a registered project.",
  "root-source-unregistered":
    "No registered project holds a tack.yaml at its root that no source reads.",
  "link-not-ignored":
    "Git ignores or tracks every path Tack keeps in a project, or could not be asked about it.",
} as const satisfies Record<SetupWarning["code"], string>;

/** The setup warning codes `tack status --all` also reports, every one of them. */
const statusReports: ReadonlySet<SetupWarning["code"]> = new Set([
  "resource-shadowed",
  "projects-unmatched",
  "link-not-ignored",
]);

/**
 * One check per setup warning code: `ok` when none was found, otherwise a warning with the first
 * one's message and command. Of more than one, a code status reports names `tack status --all`,
 * which lists them all, and any other code adds the message of each further one.
 */
export const setupChecks = (
  warnings: ReadonlyArray<SetupWarning>,
  next: NextCommand,
): ReadonlyArray<DoctorCheck> =>
  setupWarningCodes.map((id) => {
    const [first, ...more] = warnings.filter(({ code }) => code === id);
    if (first === undefined) return { id, outcome: "ok", message: setupCheckOk[id] };
    return {
      id,
      outcome: "warning",
      message:
        more.length === 0
          ? first.message
          : statusReports.has(id)
            ? `${first.message} And ${plural(more.length, "more warning")} of this kind, which tack status --all lists.`
            : [first, ...more].map(({ message }) => message).join(" "),
      next: next(first.next),
    };
  });

/** A namespace or a link target: the user's, or one project's. */
type Place =
  | { readonly _tag: "user" }
  | { readonly _tag: "project" | "project-root"; readonly projectName: string };

/** The flags that select a place in a command line. */
const selectorOf = (place: Place): ReadonlyArray<string> =>
  place._tag === "user" ? ["--user"] : ["--project", place.projectName];

/** A place as a check's subject: `user` or the project's name. */
const placeNameOf = (place: Place) => (place._tag === "user" ? "user" : place.projectName);

const targetSelectorOf = (destination: StatusDestination) => selectorOf(destination.target);

const targetNameOf = (destination: StatusDestination) => placeNameOf(destination.target);

/** The enabled adapters, and any destination an adapter could not be observed at. */
export const adaptersCheck = (status: StatusReport, next: NextCommand): DoctorCheck => {
  if (status.enabledAdapters.length === 0)
    return {
      id: "adapters",
      outcome: "warning",
      message:
        "No adapter is enabled, so nothing is delivered. tack init enables the adapters of the agent harnesses it finds in your home.",
      next: next(["tack", "init"]),
    };
  const unobserved = status.destinations.filter(
    (destination) => destination._tag === "observation-failed",
  );
  return unobserved.length === 0
    ? {
        id: "adapters",
        outcome: "ok",
        message: `Enabled: ${status.enabledAdapters.join(", ")}.`,
        subjects: [...status.enabledAdapters],
      }
    : {
        id: "adapters",
        outcome: "failed",
        message: `${plural(unobserved.length, "adapter destination")} could not be observed.`,
        subjects: sorted(unobserved.map(({ destinationPath }) => destinationPath)),
      };
};

/** What one length warning concerns, in a few words: its field, or the agent, and what happened. */
const lengthWarningText = ({ code, details }: ReturnType<typeof sourceLengthWarnings>[number]) =>
  "agent" in details
    ? `agent ${details.agent} description too long`
    : `${details.field} ${code === "source-guidance-shortened" ? "shortened" : "too long"}`;

/**
 * The length warnings of `sources` in one sentence, as the quarantine is summarized: their count,
 * then each source's folder with what each warning concerns, which `tack source check` details; or
 * nothing.
 */
const lengthSummary = (
  warnings: ReturnType<typeof sourceLengthWarnings>,
): ReadonlyArray<string> => {
  const bySource = Map.groupBy(warnings, ({ details }) => details.sourcePath);
  const perSource = [...bySource]
    .toSorted(([left], [right]) => compareCodeUnits(left, right))
    .map(
      ([sourcePath, ofSource]) => `${sourcePath} (${ofSource.map(lengthWarningText).join(", ")})`,
    );
  return warnings.length === 0
    ? []
    : [
        `${plural(warnings.length, "length warning")} in ${plural(bySource.size, "source")}, which tack source check details: ${perSource.join("; ")}.`,
      ];
};

/**
 * Registered source health, and candidates the catalog quarantined. Only the sources the operator
 * registered count: a healthy built-in source ships with Tack and is no registration of theirs,
 * while a broken one still fails the check. Guidance or an agent description past a limit leaves
 * its source healthy, with all its links: a warning to its author, which the check adds to whatever
 * else it finds.
 *
 * @param builtIns - The registration IDs of the built-in sources.
 */
export const sourcesCheck = (
  status: StatusReport,
  builtIns: ReadonlySet<string>,
  next: NextCommand,
): DoctorCheck => {
  const sources = status.sources.filter(
    (source) => source.status === "unhealthy" || builtIns.has(source.registration.id) === false,
  );
  const unhealthy = sources.filter((source) => source.status === "unhealthy");
  const resourceIssues = status.catalog.issues.filter((issue) => issue.subject._tag === "resource");
  // A skill that takes a generated name stops every link, so it fails the check like an unhealthy
  // source.
  const takenNames = resourceIssues.filter((issue) => issue.code === resourceNameTakenCode);
  const quarantined = resourceIssues.filter((issue) => issue.code !== resourceNameTakenCode);
  // So does a label several sources declare, said once for them all.
  const clashes = catalogLabelClashes(status.catalog.issues);
  const undeclared = unhealthy.flatMap((source) =>
    source.status === "unhealthy" && source.issue.code === "declaration-resources-undeclared"
      ? [source.issue.message]
      : [],
  );
  const lengthWarnings = sourceLengthWarnings(sources);
  const lengthNote = lengthSummary(lengthWarnings);
  const lengthPaths = lengthWarnings.map(({ details }) => details.sourcePath);
  if (unhealthy.length > 0 || takenNames.length > 0 || clashes.length > 0)
    return {
      id: "sources",
      outcome: "failed",
      message: [
        ...(unhealthy.length === 0
          ? []
          : [
              `${plural(unhealthy.length, "registered source")} of ${sources.length} unhealthy; inspect them, then relocate or remove what moved.`,
              ...undeclared,
            ]),
        ...takenNames.map((issue) => issue.message),
        ...clashes.map(({ message }) => message),
        ...lengthNote,
      ].join(" "),
      subjects: sorted(
        new Set([
          ...unhealthy.map(({ registration }) => registration.canonicalPath),
          ...takenNames.map((issue) => issue.subject.sourcePath),
          ...clashes.flatMap(({ sharers }) => sharers.map(({ sourcePath }) => sourcePath)),
          ...lengthPaths,
        ]),
      ),
      next: next(
        unhealthy.length === 0 && takenNames.length > 0
          ? renamedSourcesCheck(takenNames.map((issue) => issue.subject.sourcePath))
          : ["tack", "source"],
      ),
    };
  if (quarantined.length > 0) {
    const bySource = Map.groupBy(quarantined, (issue) => issue.subject.sourcePath);
    const perSource = [...bySource]
      .toSorted(([left], [right]) => compareCodeUnits(left, right))
      .map(([sourcePath, issues]) => {
        const declaration = issues.filter((issue) => issue.code.startsWith("declaration-")).length;
        const other = issues.length - declaration;
        return `${sourcePath} (${[
          ...(declaration === 0 ? [] : [plural(declaration, "declaration problem")]),
          ...(other === 0 ? [] : [plural(other, "other problem")]),
        ].join(", ")})`;
      });
    return {
      id: "sources",
      outcome: "warning",
      message: [
        `${plural(quarantined.length, "catalog candidate")} quarantined in ${plural(bySource.size, "source")}: ${perSource.join("; ")}.`,
        ...lengthNote,
      ].join(" "),
      subjects: sorted(new Set([...bySource.keys(), ...lengthPaths])),
      next: next(["tack", "catalog"]),
    };
  }
  const declaringNothing = sources.filter(declaresNothing);
  if (declaringNothing.length > 0 || lengthWarnings.length > 0)
    return {
      id: "sources",
      outcome: "warning",
      message: [
        ...(declaringNothing.length === 0
          ? []
          : [
              `${plural(declaringNothing.length, "registered source")} declare${declaringNothing.length === 1 ? "s" : ""} no resources, so nothing from ${declaringNothing.length === 1 ? "it" : "them"} is cataloged. Use the manage-tack-sources skill, or add ${declarationResourceKeyChoice} entries to the tack.yaml.`,
            ]),
        ...lengthNote,
      ].join(" "),
      subjects: sorted(
        new Set([
          ...declaringNothing.map(({ registration }) => registration.canonicalPath),
          ...lengthPaths,
        ]),
      ),
    };
  return sources.length === 0
    ? {
        id: "sources",
        outcome: "warning",
        message: "No source is registered. Register a folder of skills with tack source add PATH.",
        next: next(["tack", "source", "add", "PATH"]),
      }
    : {
        id: "sources",
        outcome: "ok",
        message: `${plural(sources.length, "registered source")}, all healthy.`,
      };
};

/** Declared dependencies on sources that are not registered. */
export const identityChecks = (
  status: StatusReport,
  next: NextCommand,
): ReadonlyArray<DoctorCheck> => {
  const unregistered = status.namespaces.flatMap((namespace) =>
    namespace.resolution.groups.flatMap((group) =>
      group._tag === "blocked"
        ? group.blockers.filter((blocker) => blocker._tag === "required-source-unregistered")
        : [],
    ),
  );
  const firstUnregistered = unregistered[0];
  return [
    unregistered.length === 0
      ? {
          id: "unregistered-dependency-source",
          outcome: "ok",
          message: "All declared dependency sources are registered.",
        }
      : {
          id: "unregistered-dependency-source",
          outcome: "warning",
          message: `Dependency source ${firstUnregistered?.dependency.source} is not registered. Run tack source add <path-to-source>, then tack sync.`,
          subjects: unregistered.map((blocker) => blocker.dependency.source),
          next: next(["tack", "source"]),
        },
  ];
};

/**
 * Project anchors and roots, projects whose removal is still in progress, and where doctor runs:
 * with no project registered, a repository there is the one to register; a worktree of a
 * registered project that refresh has not added has no links, whatever the other roots show.
 */
export const projectsCheck = (
  status: StatusReport,
  checkout: CheckoutObservation,
  next: NextCommand,
): DoctorCheck => {
  if (status.projects.length === 0)
    return checkout._tag === "unregistered-repository"
      ? {
          id: "projects",
          outcome: "warning",
          message: `No project is registered. This directory is in the Git repository ${checkout.root}, which no project registers.`,
          next: next(["tack", "project", "add", checkout.suggestedName]),
        }
      : skippedCheck(
          "projects",
          "No project is registered. Register one with tack project add NAME from inside its repository.",
        );
  const damaged = status.projects.filter(
    (project) =>
      project.anchor.status === "unhealthy" ||
      project.roots.some((root) => root.lifecycle === "active" && root.health !== "healthy"),
  );
  const first = damaged[0];
  if (first !== undefined)
    return {
      id: "projects",
      outcome: "failed",
      message: `${plural(damaged.length, "project")} with a missing or unhealthy anchor or root.`,
      subjects: sorted(damaged.map(({ name }) => name)),
      next: next(["tack", "project", "refresh", "--project", first.name]),
    };
  if (checkout._tag === "unregistered-worktree")
    return {
      id: "projects",
      outcome: "warning",
      message: `This directory is in ${checkout.root}, a worktree of project ${checkout.projectName} that Tack has not registered yet, so it has no links.`,
      subjects: [checkout.projectName],
      next: next(["tack", "project", "refresh", "--project", checkout.projectName]),
    };
  const removing = status.projects.filter((project) => project.lifecycle === "removing");
  const firstRemoving = removing[0];
  return firstRemoving === undefined
    ? {
        id: "projects",
        outcome: "ok",
        message: `${plural(status.projects.length, "registered project")}, all healthy.`,
      }
    : {
        id: "projects",
        outcome: "warning",
        message: `${plural(removing.length, "project")} being removed.`,
        subjects: sorted(removing.map(({ name }) => name)),
        next: next(["tack", "state", "clean", "--pending", "--project", firstRemoving.name]),
      };
};

/**
 * Which projects have their project hooks on, so that Tack writes them into a file the team may
 * commit; its subjects are those projects. Either setting is the operator's choice, never a problem.
 */
export const projectHooksCheck = (status: StatusReport): DoctorCheck => {
  const text = projectHooksText(status);
  if (text === undefined)
    return skippedCheck(
      "project-hooks",
      "No project is registered, or no enabled adapter has a hook file a team may commit.",
    );
  const on = status.projects.filter(
    ({ projectHookAdapters = [] }) => projectHookAdapters.length > 0,
  );
  return {
    id: "project-hooks",
    outcome: "ok",
    message: `Project hooks in files your team may commit: ${text}.`,
    ...(on.length === 0 ? {} : { subjects: sorted(on.map(({ name }) => name)) }),
  };
};

/**
 * The exclude that keeps a hand-made entry on purpose: Tack's resource is deselected for the
 * namespace that selected it, so no adapter links it there any more.
 */
const keepHandMade = (status: StatusReport, destination: StatusDestination) => {
  const address = destination.desired[0]?.address;
  return address === undefined
    ? undefined
    : [
        "tack",
        "pick",
        "exclude",
        pickReferenceFor(status, address),
        ...targetSelectorOf(destination),
      ];
};

/** Says which hand-made entries Tack keeps, and that its own resources are not linked there. */
const handMadeMessage = (handMade: ReadonlyArray<StatusDestination>) => {
  const placeOf = (destination: StatusDestination) =>
    destinationPlace(destination) ?? destination.destinationPath;
  const nameOf = (destination: StatusDestination) =>
    destination.desired[0]?.address.name ?? "resource";
  const [only] = handMade;
  return only !== undefined && handMade.length === 1
    ? `Hand-made ${placeOf(only)} is kept; Tack's ${nameOf(only)} is not linked there. Exclude Tack's ${nameOf(only)} from ${targetNameOf(only)} to keep yours on purpose, or move yours away and sync.`
    : `${handMade.length} hand-made entries are kept, so Tack's resources are not linked there: ${handMade
        .map((destination) => `${placeOf(destination)} (${nameOf(destination)})`)
        .join(
          ", ",
        )}. Exclude Tack's resource to keep yours on purpose, or move yours away and sync.`;
};

/**
 * Managed-link drift, foreign entries, pending removals and a skill Tack generates that is stale or
 * missing, as `status` reports with `generated-skill-stale`, across every target fail the check. A
 * hand-made entry that was in the way before Tack linked anything only warns: Tack keeps it and
 * links everything else, and the operator decides whether to keep it or move it.
 */
export const linksCheck = (status: StatusReport, next: NextCommand): DoctorCheck => {
  const stale = (status.generatedSkills ?? []).filter(({ state }) => state !== "current");
  const unhealthy = status.destinations.filter(
    (destination) =>
      destination._tag !== "matching" &&
      destination._tag !== "observation-failed" &&
      destination._tag !== "hand-made",
  );
  const handMade = status.destinations.filter((destination) => destination._tag === "hand-made");
  // A mount that owes its removal is an owed removal like a harness link's.
  const owed = splitOwedRemovals(status.pendingRemovals);
  const pending = [
    ...owed.harness.map(({ evidence: { target } }) => target),
    ...owed.mounts.map(
      ({ evidence }) =>
        ({
          _tag: "project-root",
          canonicalPath: evidence.root,
          projectName: evidence.projectName,
        }) as const,
    ),
  ];
  // The mounts of an extension that is on are its own check's; those it left when switched off are
  // the core's alone.
  const kept = status.keptMounts ?? [];
  const broken = kept.filter(({ state }) => state !== "linked");
  if (
    unhealthy.length === 0 &&
    pending.length === 0 &&
    broken.length === 0 &&
    stale.length === 0 &&
    handMade.length === 0
  )
    return {
      id: "links",
      outcome: "ok",
      message: `${plural(status.destinations.length, "managed destination")}${kept.length === 0 ? "" : ` and ${plural(kept.length, "kept mount")}`}, all matching.`,
    };
  const handMadeSubjects = handMade.map(targetNameOf);
  const keep = handMade[0] === undefined ? undefined : keepHandMade(status, handMade[0]);
  if (unhealthy.length === 0 && pending.length === 0 && broken.length === 0 && stale.length === 0)
    return {
      id: "links",
      outcome: "warning",
      message: handMadeMessage(handMade),
      subjects: sorted(handMadeSubjects),
      ...(keep === undefined ? {} : { next: next(keep) }),
    };
  const fixable = unhealthy.find((destination) => destination._tag !== "foreign-entry");
  const settle = pending[0];
  const lost = broken[0];
  const foreign = unhealthy.filter((destination) => destination._tag === "foreign-entry");
  const parts = [
    ...(unhealthy.length === 0
      ? []
      : [
          `${plural(unhealthy.length, "destination")} ${unhealthy.length === 1 ? "differs" : "differ"} from what Tack expects`,
        ]),
    ...(foreign.length === 0 ? [] : [`${plural(foreign.length, "foreign entry")} left untouched`]),
    ...(pending.length === 0 ? [] : [plural(pending.length, "pending removal")]),
    ...(broken.length === 0
      ? []
      : [
          `${plural(broken.length, "kept mount")} of an extension that is off ${broken.length === 1 ? "is" : "are"} gone or changed`,
        ]),
    ...(stale.length === 0
      ? []
      : [
          `${plural(stale.length, "generated skill")} ${stale.length === 1 ? "is" : "are"} stale or missing: ${stale.map(({ name }) => name).join(", ")}`,
        ]),
    ...(handMade.length === 0
      ? []
      : [`${handMade.length} hand-made ${handMade.length === 1 ? "entry" : "entries"} kept`]),
  ];
  const outdated = stale[0]?.namespace;
  const repair =
    fixable !== undefined
      ? ["tack", "sync", ...targetSelectorOf(fixable)]
      : outdated !== undefined
        ? ["tack", "sync", ...selectorOf(outdated)]
        : settle !== undefined
          ? ["tack", "state", "clean", "--pending", ...selectorOf(settle)]
          : lost !== undefined
            ? ["tack", "extension", "enable", lost.owner]
            : keep;
  return {
    id: "links",
    outcome: "failed",
    message: `${parts.join("; ")}.`,
    subjects: sorted([
      ...unhealthy.map(targetNameOf),
      ...handMadeSubjects,
      ...pending.map(placeNameOf),
      ...broken.map(({ projectName }) => projectName),
      ...stale.map(({ namespace }) => placeNameOf(namespace)),
    ]),
    ...(repair === undefined ? {} : { next: next(repair) }),
  };
};

/** Hook entries no sync plans, as one clause: each settings file with its hooks. */
const unsyncedText = (files: ReadonlyArray<UnsyncedHookEntries>) =>
  files.map(({ settingsPath, hooks }) => `${hooks.join(", ")} in ${settingsPath}`).join("; ");

/**
 * The hook entries of every target: `ok` when a sync would change none and meets no conflict,
 * otherwise failed, as the links check fails on a link a sync would create or on drift. It names
 * each conflict by its code, hook and settings file, and counts the files with entries to change;
 * `tack sync --all` previews both, each conflict worded with its fix. Entries Tack owes the removal
 * of fail it too, with the retry of that removal. Entries that a removal or a disabled adapter left
 * running are a warning. A hook a harness skips is no problem.
 */
export const settingsEntriesCheck = (status: StatusReport, next: NextCommand): DoctorCheck => {
  const files = status.settingsEntries ?? [];
  const conflicts = files.flatMap((file) =>
    file.conflicts.map((conflict) => {
      const hook =
        conflict._tag === "settings-entry-drift"
          ? conflict.record.resource.name
          : conflict._tag === "settings-entry-foreign"
            ? conflict.resource.name
            : undefined;
      return `${conflict._tag} in ${file.settingsPath}${hook === undefined ? "" : ` for the hook ${hook}`}`;
    }),
  );
  const pending = files.filter((file) => file.actions.length > 0);
  const unsynced = status.unsyncedHookEntries ?? [];
  const owed = unsynced.filter(({ reason }) => reason === "root-handed-off");
  const kept = unsynced.filter(({ reason }) => reason !== "root-handed-off");
  const failed = conflicts.length + pending.length + owed.length > 0;
  if (failed === false && kept.length === 0)
    return {
      id: "settings-entries",
      outcome: "ok",
      message: "Every settings file holds the hook entries Tack recorded, and none is pending.",
    };
  const bySync = conflicts.length + pending.length > 0;
  const [firstOwed] = owed;
  const parts = [
    ...(owed.length === 0
      ? []
      : [
          `Hook entries of a root that left its project still owe their removal: ${unsyncedText(owed)}`,
        ]),
    ...(kept.length === 0
      ? []
      : [
          `Hook entries that no sync plans keep running: ${unsyncedText(kept)}. tack status --all says why and what takes them out`,
        ]),
    ...(conflicts.length === 0
      ? []
      : [`${plural(conflicts.length, "hook entry conflict")}: ${conflicts.join("; ")}`]),
    ...(pending.length === 0
      ? []
      : [`${plural(pending.length, "settings file")} with hook entries a sync would change`]),
  ];
  return {
    id: "settings-entries",
    outcome: failed ? "failed" : "warning",
    message: `${parts.join(". ")}.${bySync ? " tack sync --all previews each one with its fix." : ""}`,
    subjects: sorted([
      ...new Set([
        ...files.flatMap((file) =>
          file.conflicts.length + file.actions.length === 0 ? [] : [file.settingsPath],
        ),
        ...unsynced.map(({ settingsPath }) => settingsPath),
      ]),
    ]),
    next: next(
      bySync
        ? ["tack", "sync", "--all"]
        : firstOwed === undefined
          ? ["tack", "status", "--all"]
          : ["tack", "state", "clean", "--pending", ...selectorFlags(firstOwed.target)],
    ),
  };
};

/** What probing `git` found: its version, or why imports cannot fetch. */
export type GitProbe =
  | { readonly available: true; readonly version: string }
  | { readonly available: false; readonly message: string };

/**
 * The skills a source imported, and whether `import add` can fetch. An imports section that does
 * not decode, an imported folder that is gone or that no skills entry covers, and a staging folder
 * left by an interrupted write fail the check. A locally changed folder is information, and a
 * missing or too old `git` is a warning, because nothing delivered depends on it.
 */
export const importsCheck = (
  display: ImportsDisplay,
  git: GitProbe,
  next: NextCommand,
): DoctorCheck => {
  const changed = display.imports.filter(({ local }) => local.state === "changed");
  const missing = display.imports.filter(({ local }) => local.state === "missing");
  const uncataloged = display.imports.filter(({ conditions }) =>
    conditions.some(({ code }) => code === "import-folder-not-cataloged"),
  );
  const invalid = display.problems.filter(({ code }) => code === "imports-invalid");
  const staging = display.problems.filter(({ code }) => code === "staging-left-over");
  const [firstMissing] = missing;
  const [firstUncataloged] = uncataloged;
  const info =
    changed.length === 0
      ? ""
      : ` ${plural(changed.length, "imported skill")} ${changed.length === 1 ? "has" : "have"} local changes, which is allowed: ${sorted(changed.map(({ reference }) => reference)).join(", ")}.`;
  const findings = [
    ...invalid.map(({ message }) => message),
    ...missing.map(({ conditions }) => conditions[0]?.message ?? ""),
    ...uncataloged.flatMap(({ conditions }) =>
      conditions
        .filter(({ code }) => code === "import-folder-not-cataloged")
        .map(({ message }) => message),
    ),
    ...staging.map(({ message }) => message),
  ];
  if (findings.length > 0)
    return {
      id: "imports",
      outcome: "failed",
      message: `${findings.join(" ")}${info}`,
      subjects: sorted([
        ...invalid.map(({ source }) => source),
        ...missing.map(({ reference }) => reference),
        ...uncataloged.map(({ reference }) => reference),
        ...staging.map(({ source }) => source),
      ]),
      next:
        invalid.length === 0 && firstMissing !== undefined
          ? next(["tack", "import", "remove", firstMissing.reference])
          : invalid.length === 0 && firstUncataloged !== undefined
            ? next(["tack", "catalog"])
            : next(["tack", "import"]),
    };
  if (!git.available)
    return {
      id: "imports",
      outcome: "warning",
      message: `${git.message} \`tack import add\` needs git to fetch.${info}`,
    };
  return {
    id: "imports",
    outcome: "ok",
    message:
      display.imports.length === 0
        ? `No skill is imported. git ${git.version} can fetch for \`tack import add\`.`
        : `${plural(display.imports.length, "imported skill")}, all present and cataloged. git ${git.version} can fetch.${info}`,
    ...(changed.length === 0
      ? {}
      : { subjects: sorted(changed.map(({ reference }) => reference)) }),
  };
};
