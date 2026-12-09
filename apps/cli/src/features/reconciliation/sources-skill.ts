import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { Effect, FileSystem, Path } from "effect";
import { choiceNamespaceIdentity, type Namespace } from "../../domain/choices/choice-schema.ts";
import { allChoices } from "../../domain/state/state-intent.ts";
import { selectedDependencyAddresses } from "../../domain/choices/dependency-resolution.ts";
import {
  isLinkableAddress,
  resourceAddressIdentity,
  type SkillCatalogEntry,
} from "../../domain/sources/catalog-schema.ts";
import type { NamespaceDependencyResolution } from "../../domain/reconciliation/reconciliation-schema.ts";
import {
  generatedSkillAddress,
  generatedSkillRegistrationId,
  guidanceSkillDescription,
  guidanceSkillNameOf,
  renderGuidanceSkill,
  renderSourcesSkill,
  sourcesSkillAddress,
  sourcesSkillDescription,
  sourcesSkillName,
  type SourcesSkillSource,
} from "../../domain/generated/sources-skill.ts";
import type { SourcesSkillReport } from "../../domain/generated/sources-skill-schema.ts";
import { sourceLabelsOf, type SourceInspection } from "../../domain/sources/source-inspection.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { compareCodeUnits } from "@tackup/definitions";
import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import { adapterDescriptor } from "../../domain/adapters/adapter.ts";
import { deliversKind } from "../../domain/adapters/adapter-layout.ts";
import { StateStorageError } from "../../services/state-store.ts";
import { fileAccessFailure } from "../file-access.ts";
import { filledSlots } from "../slots/extension-slots.ts";
import type { SourceMount } from "@tackup/definitions";
import { slotProjectOf } from "../extensions/slot-input.ts";
import { linkedForUser, type UserLink } from "./linked-for-user.ts";
import type { NamespacePlanInput } from "./reconciliation.ts";

/** The folder of Tack's state directory that holds the skills Tack generates. */
const generatedFolder = "generated";

/**
 * One skill Tack generates for a namespace, its sources skill or the guidance skill of one of its
 * sources: the folder Tack writes it to, its text and the hash of its inputs, and the catalog entry
 * the planner links into each of the namespace's targets.
 */
export type SourcesSkill = {
  readonly namespace: Namespace;
  /** The registrations of the sources it lists. */
  readonly sourceRegistrationIds: ReadonlyArray<string>;
  /** The registration of the source whose guidance skill it is; absent for a sources skill. */
  readonly guidanceOf?: string;
  readonly entry: SkillCatalogEntry;
  readonly inputs: string;
  readonly text: string;
};

/** Where the skills Tack generates for a project live, below the real state directory. */
const projectsFolder = (path: Path.Path, stateDirectory: string) =>
  path.join(stateDirectory, generatedFolder, "projects");

/** The folder of one skill Tack generates for a namespace, below the real state directory. */
const skillFolder = (
  path: Path.Path,
  stateDirectory: string,
  namespace: Namespace,
  name: string,
) =>
  namespace._tag === "project"
    ? path.join(projectsFolder(path, stateDirectory), namespace.projectName, name)
    : path.join(stateDirectory, generatedFolder, "user", name);

/** What decides which sources one namespace links. */
type LinkedSourcesInput = {
  readonly adapters: ReadonlyArray<AdapterId>;
  readonly state: State;
  readonly userLinks: ReadonlyArray<UserLink>;
  /** Each enabled extension's folders of one project, by the project's name. */
  readonly sourceMounts: ReadonlyArray<
    (state: State, projectName: string) => ReadonlyArray<SourceMount>
  >;
};

/**
 * The registration IDs of the sources one namespace links: the source of each selected skill
 * and agent, and for a project the source of each folder it mounts. A project leaves out a
 * resource that every adapter leaves to the user's link, as the planner does, so a source linked
 * only for the user is in the user's skill alone.
 */
const linkedSourceIds = (
  input: LinkedSourcesInput,
  { namespace, resolution }: NamespaceDependencyResolution,
) => {
  const selected = selectedDependencyAddresses(resolution).filter(isLinkableAddress);
  const leftToUser = input.adapters.map(
    (adapter) =>
      new Set(linkedForUser(selected, input.userLinks, [adapter]).map(resourceAddressIdentity)),
  );
  const linked =
    namespace._tag === "user"
      ? selected
      : selected.filter((address) =>
          leftToUser.some((forUser) => forUser.has(resourceAddressIdentity(address)) === false),
        );
  return new Set([
    ...linked.map((address) => address.sourceRegistrationId),
    ...mountsOf(input, namespace).map((mount) => mount.sourceRegistrationId),
  ]);
};

/** The folders a project mounts, each with its path from the project root; none for the user. */
const mountsOf = (input: LinkedSourcesInput, namespace: Namespace) =>
  namespace._tag === "project"
    ? input.sourceMounts.flatMap((mounts) => mounts(input.state, namespace.projectName))
    : [];

/** Whether a namespace holds an exclude of its sources skill, which turns the skill off there. */
const sourcesSkillExcluded = (state: State, namespace: Namespace) => {
  const skill = resourceAddressIdentity(sourcesSkillAddress(namespace));
  const place = choiceNamespaceIdentity(namespace);
  return allChoices(state).some(
    (choice) =>
      choice.decision === "exclude" &&
      choiceNamespaceIdentity(choice.namespace) === place &&
      resourceAddressIdentity(choice.address) === skill,
  );
};

/** What the sources skill shows about one healthy source, with its docs mounts in `mounts`. */
const skillSource = (
  inspection: Extract<SourceInspection, { status: "healthy" }>,
  mounts: ReadonlyArray<{ readonly name: string; readonly path: string }>,
): SourcesSkillSource => ({
  label: inspection.label ?? inspection.registration.id,
  ...(inspection.description === undefined ? {} : { description: inspection.description }),
  path: inspection.registration.canonicalPath,
  maintainers: inspection.maintainers ?? [],
  ...(inspection.guidance === undefined ? {} : { guidance: inspection.guidance }),
  ...(mounts.length === 0 ? {} : { docs: mounts }),
});

/** Where the planned skills live: the real state directory, and the path module that joins it. */
type GeneratedFolders = { readonly path: Path.Path; readonly stateDirectory: string };

/** The skill Tack generates as `name` for a namespace, with the entry the planner links. */
const generatedSkill = (
  { path, stateDirectory }: GeneratedFolders,
  skill: Omit<SourcesSkill, "entry"> & { readonly name: string; readonly description: string },
): SourcesSkill => {
  const { name, description, ...rest } = skill;
  const directoryPath = skillFolder(path, stateDirectory, skill.namespace, name);
  return {
    ...rest,
    entry: {
      activation: "default",
      address: generatedSkillAddress(name),
      dependencies: [],
      description,
      directoryPath,
      frontmatter: { name, description },
      projects: [],
      skillFilePath: path.join(directoryPath, "SKILL.md"),
      sourcePath: path.join(stateDirectory, generatedFolder),
      sourceRegistrationId: generatedSkillRegistrationId,
    },
  };
};

/**
 * The guidance skill of each listed source that gets one: a source with guidance whose label names
 * it alone. It lists that source alone.
 */
const guidanceSkills = (
  folders: GeneratedFolders,
  namespace: Namespace,
  listed: ReadonlyArray<{
    readonly inspection: Extract<SourceInspection, { status: "healthy" }>;
    readonly source: SourcesSkillSource;
  }>,
) =>
  listed.flatMap(({ inspection, source }): ReadonlyArray<SourcesSkill> => {
    const name = guidanceSkillNameOf(inspection);
    if (name === undefined || source.guidance === undefined) return [];
    const guided = { ...source, guidance: source.guidance };
    const { text, inputs } = renderGuidanceSkill({ namespace, name, source: guided });
    return [
      generatedSkill(folders, {
        namespace,
        sourceRegistrationIds: [inspection.registration.id],
        guidanceOf: inspection.registration.id,
        inputs,
        text,
        name,
        description: guidanceSkillDescription(guided),
      }),
    ];
  });

/**
 * The skills Tack generates for each namespace that links at least one resource of a healthy
 * source, in the order of `selections`: its sources skill, unless the namespace excludes it, then
 * the guidance skill of each listed source that gets one. Sync writes each one and links it; status
 * compares each with the copy on disk. Both derive them here, from the same selections and catalog
 * they plan links from.
 *
 * @param stateDirectory - The real path of the state directory, so a link's recorded target is the
 *   path the operating system resolves it to.
 */
const plannedSourcesSkills = (
  input: LinkedSourcesInput &
    GeneratedFolders & {
      readonly sources: ReadonlyArray<SourceInspection>;
      readonly selections: ReadonlyArray<NamespaceDependencyResolution>;
    },
): ReadonlyArray<SourcesSkill> =>
  input.selections.flatMap(({ namespace, resolution }): ReadonlyArray<SourcesSkill> => {
    const ids = linkedSourceIds(input, { namespace, resolution });
    const mounts = mountsOf(input, namespace);
    const listed = input.sources.filter(
      (inspection): inspection is Extract<SourceInspection, { status: "healthy" }> =>
        inspection.status === "healthy" && ids.has(inspection.registration.id),
    );
    const shown = listed.map((inspection) => ({
      inspection,
      source: skillSource(
        inspection,
        mounts.flatMap((mount) =>
          mount.sourceRegistrationId === inspection.registration.id
            ? [{ name: mount.name, path: mount.path }]
            : [],
        ),
      ),
    }));
    if (shown.length === 0) return [];
    // No enabled extension mounts a folder, so the skill says nothing of mounts.
    const unmounted =
      namespace._tag === "project" && input.sourceMounts.length === 0
        ? { withoutMounts: true as const }
        : {};
    const sources = shown.map(({ source }) => source);
    const { text, inputs } = renderSourcesSkill({ namespace, sources, ...unmounted });
    return [
      ...(sourcesSkillExcluded(input.state, namespace)
        ? []
        : [
            generatedSkill(input, {
              namespace,
              sourceRegistrationIds: listed.map((inspection) => inspection.registration.id),
              inputs,
              text,
              name: sourcesSkillName(namespace),
              description: sourcesSkillDescription(namespace, unmounted.withoutMounts),
            }),
          ]),
      ...guidanceSkills(input, namespace, shown),
    ];
  });

/** The sources skills one command plans, and the folder of the projects' generated skills. */
export type PlannedSourcesSkills = {
  /** The projects the state holds; a project's generated folder outlives none of them. */
  readonly knownProjects: ReadonlyArray<string>;
  readonly projectsFolder: string;
  readonly skills: ReadonlyArray<SourcesSkill>;
};

/**
 * The sources skills of `selections`, from the command snapshot's sources and the real state
 * directory, which exists once the state does.
 */
export const sourcesSkillsFor = Effect.fnUntraced(function* (input: {
  /** The adapters the command links through; a namespace none of them links skills for gets none. */
  readonly adapters: ReadonlyArray<AdapterId>;
  readonly state: State;
  readonly layers: ReadonlyArray<ResolvedProfileLayer>;
  /** What a user sync links, which a project leaves to the user's link. */
  readonly userLinks: ReadonlyArray<UserLink>;
  readonly sources: ReadonlyArray<SourceInspection>;
  readonly selections: ReadonlyArray<NamespaceDependencyResolution>;
  readonly stateDirectory: string;
}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const stateDirectory = yield* fileSystem.realPath(input.stateDirectory).pipe(
    // Coverage skip: a command reads its state first, so its state directory exists here.
    /* v8 ignore next -- @preserve */
    Effect.orElseSucceed(() => input.stateDirectory),
  );
  return {
    knownProjects: input.state.data.projects.map((project) => project.name),
    projectsFolder: projectsFolder(path, stateDirectory),
    skills: plannedSourcesSkills({
      ...input,
      sourceMounts: (yield* filledSlots(input.state.data.enabledExtensions, "sourceMounts")).map(
        ({ owner, fill }) =>
          (state: State, projectName: string) =>
            state.data.projects.flatMap((project) =>
              project.name === projectName
                ? fill(
                    slotProjectOf(state, input.layers, owner, project),
                    sourceLabelsOf(input.sources),
                  )
                : [],
            ),
      ),
      path,
      selections: input.selections.filter(({ namespace }) =>
        input.adapters.some((adapter) =>
          deliversKind(
            adapterDescriptor(adapter),
            { _tag: namespace._tag === "project" ? "project-root" : "user" },
            "skill",
          ),
        ),
      ),
      stateDirectory,
    }),
  } satisfies PlannedSourcesSkills;
});

/** Whether the copy on disk is the text Tack would write now: `current`, `stale` or `missing`. */
export const observeSourcesSkill = Effect.fnUntraced(function* (skill: SourcesSkill) {
  const fileSystem = yield* FileSystem.FileSystem;
  const written = yield* fileSystem.readFileString(skill.entry.skillFilePath).pipe(
    Effect.map((text) => ({ text }) as const),
    Effect.orElseSucceed(() => undefined),
  );
  return {
    namespace: skill.namespace,
    name: skill.entry.address.name,
    path: skill.entry.skillFilePath,
    inputs: skill.inputs,
    state: written === undefined ? "missing" : written.text === skill.text ? "current" : "stale",
  } satisfies SourcesSkillReport;
});

/**
 * Writes each sources skill that is not current, through a temporary file renamed into place, so an
 * agent never reads half a skill. Then removes the generated folder of every project the state no
 * longer holds. It runs before any link is created, so a new link never points at nothing.
 */
export const writeSourcesSkills = (
  planned: PlannedSourcesSkills,
  reports: ReadonlyArray<SourcesSkillReport>,
) =>
  writeAll(planned, reports).pipe(
    Effect.mapError((error) => {
      const failure = fileAccessFailure(error, planned.projectsFolder);
      return new StateStorageError({
        message: `Tack could not write its sources skill at ${failure.path}: ${failure.explanation}.`,
        operation: "write the sources skill",
        path: failure.path,
      });
    }),
  );

const writeAll = Effect.fnUntraced(function* (
  { knownProjects, projectsFolder: projects, skills }: PlannedSourcesSkills,
  reports: ReadonlyArray<SourcesSkillReport>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const current = new Set(
    reports.flatMap((report) => (report.state === "current" ? [report.path] : [])),
  );
  for (const skill of skills) {
    if (current.has(skill.entry.skillFilePath)) continue;
    yield* fileSystem.makeDirectory(skill.entry.directoryPath, { recursive: true });
    // A sync applies under the state's writer lock, so no other Tack writes this name meanwhile.
    const staging = `${skill.entry.skillFilePath}.tmp`;
    yield* fileSystem.writeFileString(staging, skill.text);
    yield* fileSystem.rename(staging, skill.entry.skillFilePath);
  }
  const folders = yield* fileSystem.readDirectory(projects).pipe(Effect.orElseSucceed(() => []));
  for (const folder of folders.toSorted(compareCodeUnits))
    if (knownProjects.includes(folder) === false)
      yield* fileSystem.remove(path.join(projects, folder), { recursive: true, force: true });
});

/** Gives each selection the skills Tack generates for its namespace, which the planner links beside it. */
export const withGeneratedSkills = (
  selections: ReadonlyArray<NamespaceDependencyResolution>,
  skills: ReadonlyArray<SourcesSkill>,
): ReadonlyArray<NamespacePlanInput> =>
  selections.map((selection) => {
    const generated = skills
      .filter(
        (candidate) =>
          choiceNamespaceIdentity(candidate.namespace) ===
          choiceNamespaceIdentity(selection.namespace),
      )
      .map((skill) => skill.entry);
    return generated.length === 0 ? selection : { ...selection, generated };
  });
