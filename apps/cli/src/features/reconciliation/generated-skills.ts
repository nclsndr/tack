import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { Effect, FileSystem, Path, type PlatformError } from "effect";
import { choiceNamespaceIdentity, type Namespace } from "../../domain/choices/choice-schema.ts";
import { allChoices, projectHookAdaptersOf } from "../../domain/state/state-intent.ts";
import { selectedDependencyAddresses } from "../../domain/choices/dependency-resolution.ts";
import {
  catalogLinkableEntries,
  isEntryOfKind,
  isLinkableAddress,
  resourceAddressIdentity,
  sourceResourceNames,
  type Catalog,
  type LinkableCatalogEntry,
  type SkillCatalogEntry,
} from "../../domain/sources/catalog-schema.ts";
import type { NamespaceDependencyResolution } from "../../domain/reconciliation/reconciliation-schema.ts";
import {
  generatedFolder,
  generatedSkillAddress,
  generatedSkillRegistrationId,
} from "../../domain/generated/generated-skill.ts";
import {
  guidanceSkillOf,
  renderGuidanceSkill,
  type GuidanceSkillSource,
} from "../../domain/generated/guidance-skill.ts";
import { profileApplicationFor } from "../../domain/profiles/profile-application.ts";
import {
  listsSource,
  renderUserResourcesSkill,
  userResourcesSkillDescription,
  userResourcesSkillName,
  type UserResourcesSource,
} from "../../domain/generated/user-resources-skill.ts";
import { usableLabelOf } from "../../domain/sources/source-inspection.ts";
import type { GeneratedSkillReport } from "../../domain/generated/generated-skill-schema.ts";
import { sourceLabelsOf, type SourceInspection } from "../../domain/sources/source-inspection.ts";
import type { State } from "../../domain/state/state-schema.ts";
import type { LinkRecord } from "../../domain/links/link-record-schema.ts";
import { compareCodeUnits } from "@tackup/definitions";
import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import { adapterDescriptor } from "../../domain/adapters/adapter.ts";
import {
  deliversKind,
  deliversKindTo,
  hookSettingsPath,
} from "../../domain/adapters/adapter-layout.ts";
import type { HarnessKind } from "../../domain/resources/kinds.ts";
import { selectedHookOf, settingsFileHoldsHook } from "../../domain/settings-entries/planning.ts";
import { StateStorageError, type StateCheckpointWriter } from "../../services/state-store.ts";
import { fileAccessFailure, writeFileStaged } from "../file-access.ts";
import { filledSlots } from "../slots/extension-slots.ts";
import type { SourceMount } from "@tackup/definitions";
import { slotProjectOf } from "../extensions/slot-input.ts";
import { linkedForUser, type UserLink } from "./linked-for-user.ts";
import type { NamespacePlanInput } from "./reconciliation.ts";

/**
 * One skill Tack generates in one namespace, the guidance skill of a source or the user's resources
 * skill: the folder Tack writes it to, its text and the hash of its inputs, and the catalog entry
 * the planner links into each of the namespace's targets.
 */
export type GeneratedSkill = {
  readonly namespace: Namespace;
  /** The registrations of the sources it is written from. */
  readonly sources: ReadonlyArray<string>;
  /** The registration of the source whose guidance it carries; absent for the user's resources. */
  readonly guidanceOf?: string;
  readonly entry: SkillCatalogEntry;
  readonly inputs: string;
  readonly text: string;
};

/** Where the skills Tack generates for a project live, below the real state directory. */
const projectsFolder = (path: Path.Path, stateDirectory: string) =>
  path.join(stateDirectory, generatedFolder, "projects");

/** The folder of the skills Tack generates for one namespace, below the real state directory. */
const namespaceFolder = (path: Path.Path, stateDirectory: string, namespace: Namespace) =>
  namespace._tag === "project"
    ? path.join(projectsFolder(path, stateDirectory), namespace.projectName)
    : path.join(stateDirectory, generatedFolder, "user");

/** What decides which resources and sources one namespace links. */
type LinkedSourcesInput = {
  readonly adapters: ReadonlyArray<AdapterId>;
  readonly state: State;
  readonly userLinks: ReadonlyArray<UserLink>;
  readonly sources: ReadonlyArray<SourceInspection>;
  readonly entries: ReadonlyArray<LinkableCatalogEntry>;
  /** The catalog, for the skills and agents of each healthy source, in `tack.yaml` order. */
  readonly catalog: Pick<Catalog, "entries" | "declarations">;
  /** Each enabled extension's folders of one project, by the project's name. */
  readonly sourceMounts: ReadonlyArray<
    (state: State, projectName: string) => ReadonlyArray<SourceMount>
  >;
  /**
   * The identities of the built-in skills and agents linked for the user that a fixed user profile
   * leaves in place: each one with a user link record whose link still resolves to it.
   */
  readonly userLinkedBuiltins: ReadonlySet<string>;
  /** The operator's canonical home folder, or undefined when unknown. */
  readonly home: string | undefined;
  /** The folder of the user target the command covers, or undefined when it covers none. */
  readonly userTarget: string | undefined;
};

/** What one namespace links and excludes, which its generated skills are written from. */
type NamespaceLinks = {
  readonly namespace: Namespace;
  /** The identities of the skills and agents the namespace links. */
  readonly linked: ReadonlySet<string>;
  /** The registration IDs of the sources the namespace links a resource or a folder of. */
  readonly sourceIds: ReadonlySet<string>;
  /** The identities of the generated skills the namespace excludes. */
  readonly excluded: ReadonlySet<string>;
};

/**
 * The identities of the hooks that a sync of one namespace writes into the settings file of at least
 * one enabled adapter, in at least one of its targets. A hook that each of them skips is none.
 */
const writableHooksIn = (
  { adapters, catalog, home, state, userTarget }: LinkedSourcesInput,
  namespace: Namespace,
) => {
  const targets =
    namespace._tag === "project"
      ? state.data.projects.flatMap(({ name, roots }) =>
          name === namespace.projectName
            ? roots.map((canonicalPath) => ({ _tag: "project-root", canonicalPath }) as const)
            : [],
        )
      : userTarget === undefined
        ? []
        : [{ _tag: "user", canonicalPath: userTarget } as const];
  const hookAdapters = projectHookAdaptersOf(
    state.data,
    namespace._tag === "project"
      ? { _tag: "project-root", projectName: namespace.projectName }
      : namespace,
  );
  const files = adapters.flatMap((adapter) =>
    targets.flatMap((target) => {
      const settingsPath = hookSettingsPath(adapter, target, hookAdapters);
      return settingsPath === undefined ? [] : [{ adapter, target, settingsPath }];
    }),
  );
  const records = state.data.settingsEntries ?? [];
  return new Set(
    catalog.entries.flatMap((entry) =>
      isEntryOfKind(entry, "hook") &&
      files.some((file) => settingsFileHoldsHook(selectedHookOf(entry), file, { home, records }))
        ? [resourceAddressIdentity(entry.address)]
        : [],
    ),
  );
};

/**
 * What one namespace links: each selected skill and agent that an enabled adapter delivers there,
 * and as sources, those of the selected hooks that a sync writes for an enabled adapter, none that
 * every one skips, and for a project the source of each folder it mounts. A resource no enabled
 * adapter delivers, such as an agent where only Codex is on, is not linked, while one that a single
 * adapter delivers is. A project leaves out a resource that every adapter leaves to the user's
 * link, as the planner does, so a source linked only for the user is the user's alone. A fixed user
 * profile's inventory never holds the built-in sources' resources, and a sync under it neither links
 * nor unlinks them, so the user links those whose link is still in place, and no other.
 */
const namespaceLinksOf = (
  input: LinkedSourcesInput,
  { namespace, resolution }: NamespaceDependencyResolution,
): NamespaceLinks => {
  const target =
    namespace._tag === "project"
      ? ({ _tag: "project-root", projectName: namespace.projectName } as const)
      : ({ _tag: "user" } as const);
  const hookAdapters = projectHookAdaptersOf(input.state.data, target);
  const deliveredBy = (adapter: AdapterId) => (address: { readonly kind: HarnessKind }) =>
    deliversKindTo(adapter, target, address.kind, hookAdapters);
  const addresses = selectedDependencyAddresses(resolution);
  const writable = writableHooksIn(input, namespace);
  const hooks = addresses.filter((address) => writable.has(resourceAddressIdentity(address)));
  const selected = addresses.filter(isLinkableAddress);
  const readers = input.adapters.map((adapter) => ({
    delivers: deliveredBy(adapter),
    leftToUser: new Set(
      linkedForUser(selected, input.userLinks, [adapter]).map(resourceAddressIdentity),
    ),
  }));
  // A project leaves to the user's link what an adapter links for the user, and lists a resource
  // as soon as one adapter that delivers its kind links it here.
  const linked =
    namespace._tag === "project"
      ? selected.filter((address) =>
          readers.some(
            ({ delivers, leftToUser }) =>
              delivers(address) && leftToUser.has(resourceAddressIdentity(address)) === false,
          ),
        )
      : [
          ...selected,
          ...(profileApplicationFor(input.state, namespace) === undefined
            ? []
            : input.entries.flatMap((entry) =>
                entry.origin === "builtin" &&
                input.userLinkedBuiltins.has(resourceAddressIdentity(entry.address))
                  ? [entry.address]
                  : [],
              )),
        ].filter((address) => input.adapters.some((adapter) => deliveredBy(adapter)(address)));
  return {
    namespace,
    linked: new Set(linked.map(resourceAddressIdentity)),
    sourceIds: new Set([
      ...linked.map((address) => address.sourceRegistrationId),
      ...hooks.map((address) => address.sourceRegistrationId),
      ...mountsOf(input, namespace).map((mount) => mount.sourceRegistrationId),
    ]),
    excluded: excludedIn(input.state, namespace),
  };
};

/** The folders a project mounts, each with its path from the project root; none for the user. */
const mountsOf = (input: LinkedSourcesInput, namespace: Namespace) =>
  namespace._tag === "project"
    ? input.sourceMounts.flatMap((mounts) => mounts(input.state, namespace.projectName))
    : [];

/**
 * The identities of the generated skills a namespace excludes. An exclude turns one guidance skill
 * off there, which keeps a hand-made folder of its name in its place.
 */
const excludedIn = (state: State, namespace: Namespace) => {
  const place = choiceNamespaceIdentity(namespace);
  return new Set(
    allChoices(state).flatMap((choice) =>
      choice.decision === "exclude" && choiceNamespaceIdentity(choice.namespace) === place
        ? [resourceAddressIdentity(choice.address)]
        : [],
    ),
  );
};

/**
 * What a guidance skill shows about one healthy source with guidance: its facts, its docs mounts,
 * and every skill and agent of it in the catalog, linked in the namespace or not, in the order of
 * its `tack.yaml`.
 */
const skillSource = (
  input: Pick<LinkedSourcesInput, "catalog">,
  inspection: Extract<SourceInspection, { status: "healthy" }>,
  label: string,
  guidance: GuidanceSkillSource["guidance"],
  mounts: ReadonlyArray<{ readonly name: string; readonly path: string }>,
): GuidanceSkillSource => ({
  label,
  ...(inspection.description === undefined ? {} : { description: inspection.description }),
  path: inspection.registration.canonicalPath,
  maintainers: inspection.maintainers ?? [],
  guidance,
  ...(mounts.length === 0 ? {} : { docs: mounts }),
  ...sourceResourceNames(input.catalog, inspection.registration.id),
});

/** Where the planned skills live: the real state directory, and the path module that joins it. */
type GeneratedFolders = { readonly path: Path.Path; readonly stateDirectory: string };

/**
 * The guidance skill of each source one namespace links that gets one, unless the namespace
 * excludes it. Sync writes each one and links it; status compares each with the copy on disk. Both
 * derive them here, from the same selections and catalog they plan links from.
 */
const namespaceGuidanceSkills = (
  input: LinkedSourcesInput & GeneratedFolders,
  { namespace, sourceIds, excluded }: NamespaceLinks,
): ReadonlyArray<GeneratedSkill> => {
  const mounts = mountsOf(input, namespace);
  return input.sources.flatMap((inspection): ReadonlyArray<GeneratedSkill> => {
    if (inspection.status !== "healthy" || sourceIds.has(inspection.registration.id) === false)
      return [];
    const skill = guidanceSkillOf(inspection);
    if (skill === undefined) return [];
    const { name, label, guidance } = skill;
    const address = generatedSkillAddress(name);
    if (excluded.has(resourceAddressIdentity(address))) return [];
    const source = skillSource(
      input,
      inspection,
      label,
      guidance,
      mounts.flatMap((mount) =>
        mount.sourceRegistrationId === inspection.registration.id
          ? [{ name: mount.name, path: mount.path }]
          : [],
      ),
    );
    const { description, ...rendered } = renderGuidanceSkill({ name, source });
    return [
      {
        namespace,
        sources: [inspection.registration.id],
        guidanceOf: inspection.registration.id,
        ...rendered,
        entry: generatedEntry(input, namespace, name, description),
      },
    ];
  });
};

/** The catalog entry of the skill Tack generates as `name` in a namespace, which the planner links. */
const generatedEntry = (
  { path, stateDirectory }: GeneratedFolders,
  namespace: Namespace,
  name: string,
  description: string,
): SkillCatalogEntry => {
  const directoryPath = path.join(namespaceFolder(path, stateDirectory, namespace), name);
  return {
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
  };
};

/**
 * The user's resources skill: each skill and agent the user's selection links, by source, with the
 * guidance skill each source has there. None for a project, none when the user excludes it, and
 * none while the user links no resource of a healthy source that is not built in: the built-in
 * skills are on every machine, so they alone call for no list. Once it is generated, it lists them
 * too.
 */
const userResourcesSkill = (
  input: LinkedSourcesInput & GeneratedFolders,
  { namespace, linked: identities, excluded }: NamespaceLinks,
  guidanceSkills: ReadonlyArray<GeneratedSkill>,
): ReadonlyArray<GeneratedSkill> => {
  if (
    namespace._tag !== "user" ||
    excluded.has(resourceAddressIdentity(generatedSkillAddress(userResourcesSkillName)))
  )
    return [];
  const linked = input.entries.filter((entry) =>
    identities.has(resourceAddressIdentity(entry.address)),
  );
  const listed = input.sources.flatMap(
    (
      inspection,
    ): ReadonlyArray<{
      readonly id: string;
      readonly builtin: boolean;
      readonly source: UserResourcesSource;
    }> => {
      const { id } = inspection.registration;
      const resources = linked.filter((entry) => entry.sourceRegistrationId === id);
      if (listsSource(inspection, resources) === false) return [];
      const guidanceSkill = guidanceSkills.find((skill) => skill.guidanceOf === id)?.entry.address
        .name;
      return [
        {
          id,
          builtin: inspection.origin === "builtin",
          source: {
            label: usableLabelOf(inspection) ?? id,
            path: inspection.registration.canonicalPath,
            maintainers: inspection.maintainers ?? [],
            ...(guidanceSkill === undefined ? {} : { guidanceSkill }),
            resources: resources.map((entry) => ({
              kind: entry.address.kind,
              name: entry.address.name,
              description: entry.description,
            })),
          },
        },
      ];
    },
  );
  if (listed.every(({ builtin }) => builtin)) return [];
  return [
    {
      namespace,
      sources: listed.map(({ id }) => id),
      ...renderUserResourcesSkill(listed.map(({ source }) => source)),
      entry: generatedEntry(
        input,
        namespace,
        userResourcesSkillName,
        userResourcesSkillDescription,
      ),
    },
  ];
};

/**
 * The identities of the built-in skills and agents whose user link Tack recorded and that still
 * resolves to its source, read only under a fixed user profile, and those of the built-in sources
 * the command links itself. A link that `state clean` removed has no record, and one deleted by
 * hand no longer resolves, so neither is listed.
 */
const userLinkedBuiltinsOf = Effect.fnUntraced(function* ({
  state,
  sources,
  catalog,
  linkingBuiltins = new Set<string>(),
}: {
  readonly state: State;
  readonly sources: ReadonlyArray<SourceInspection>;
  readonly catalog: Catalog;
  readonly linkingBuiltins?: ReadonlySet<string>;
}) {
  if (profileApplicationFor(state, { _tag: "user" }) === undefined) return new Set<string>();
  const fileSystem = yield* FileSystem.FileSystem;
  const builtins = new Set(
    sources.flatMap(({ origin, registration }) => (origin === "builtin" ? [registration.id] : [])),
  );
  const linking = catalogLinkableEntries(catalog).flatMap(({ address }) =>
    linkingBuiltins.has(address.sourceRegistrationId) ? [resourceAddressIdentity(address)] : [],
  );
  const resolving = yield* Effect.forEach(
    state.data.links.filter(
      (record) =>
        record.target._tag === "user" &&
        record.pendingOnly !== true &&
        builtins.has(record.resource.sourceRegistrationId),
    ),
    (record) =>
      fileSystem.realPath(record.destinationPath).pipe(
        Effect.map((real) =>
          real === record.sourceDirectoryPath ? [resourceAddressIdentity(record.resource)] : [],
        ),
        Effect.orElseSucceed(() => []),
      ),
  );
  return new Set([...linking, ...resolving.flat()]);
});

/** The guidance skills one command plans, and the folders they live in. */
export type PlannedGeneratedSkills = {
  /**
   * The projects the state holds; a project's generated folder outlives none of them, unless a link
   * record still points into it.
   */
  readonly knownProjects: ReadonlyArray<string>;
  readonly projectsFolder: string;
  /** Each planned namespace and the folder of its generated skills, which holds no other one. */
  readonly namespaces: ReadonlyArray<{ readonly namespace: Namespace; readonly folder: string }>;
  readonly skills: ReadonlyArray<GeneratedSkill>;
};

/**
 * The skills Tack generates for `selections`: the user's resources skill, then the guidance skills
 * of each namespace, from the command snapshot's catalog and sources and the real state directory,
 * which exists once the state does.
 */
export const generatedSkillsFor = Effect.fnUntraced(function* (input: {
  /** The adapters the command links through; a namespace none of them links skills for gets none. */
  readonly adapters: ReadonlyArray<AdapterId>;
  readonly catalog: Catalog;
  readonly state: State;
  readonly layers: ReadonlyArray<ResolvedProfileLayer>;
  /** What a user sync links, which a project leaves to the user's link. */
  readonly userLinks: ReadonlyArray<UserLink>;
  readonly sources: ReadonlyArray<SourceInspection>;
  readonly selections: ReadonlyArray<NamespaceDependencyResolution>;
  readonly stateDirectory: string;
  /** The operator's canonical home folder, whose hook files no project takes. */
  readonly home: string | undefined;
  /** The folder of the user target the command covers, or undefined when it covers none. */
  readonly userTarget: string | undefined;
  /** The built-in sources whose skills the command links for the user itself, by registration ID. */
  readonly linkingBuiltins?: ReadonlySet<string>;
}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const stateDirectory = yield* fileSystem.realPath(input.stateDirectory).pipe(
    // Coverage skip: a command reads its state first, so its state directory exists here.
    /* v8 ignore next -- @preserve */
    Effect.orElseSucceed(() => input.stateDirectory),
  );
  const selections = input.selections.filter(({ namespace }) =>
    input.adapters.some((adapter) =>
      deliversKind(
        adapterDescriptor(adapter),
        { _tag: namespace._tag === "project" ? "project-root" : "user" },
        "skill",
      ),
    ),
  );
  const planning = {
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
    entries: catalogLinkableEntries(input.catalog),
    path,
    stateDirectory,
    userLinkedBuiltins: yield* userLinkedBuiltinsOf(input),
  };
  return {
    knownProjects: input.state.data.projects.map((project) => project.name),
    projectsFolder: projectsFolder(path, stateDirectory),
    namespaces: selections.map(({ namespace }) => ({
      namespace,
      folder: namespaceFolder(path, stateDirectory, namespace),
    })),
    skills: selections.flatMap((selection) => {
      const links = namespaceLinksOf(planning, selection);
      const guidance = namespaceGuidanceSkills(planning, links);
      return [...userResourcesSkill(planning, links, guidance), ...guidance];
    }),
  } satisfies PlannedGeneratedSkills;
});

/** The planned skills and namespaces of the namespaces `keep` accepts, and none of the others. */
export const plannedIn = (
  planned: PlannedGeneratedSkills,
  keep: (namespace: Namespace) => boolean,
): PlannedGeneratedSkills => ({
  ...planned,
  namespaces: planned.namespaces.filter(({ namespace }) => keep(namespace)),
  skills: planned.skills.filter(({ namespace }) => keep(namespace)),
});

/** Whether the copy on disk is the text Tack would write now: `current`, `stale` or `missing`. */
export const observeGeneratedSkill = Effect.fnUntraced(function* (skill: GeneratedSkill) {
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
  } satisfies GeneratedSkillReport;
});

/** A file-system failure while Tack writes or removes its guidance skills, as a state error. */
const storageError = (planned: PlannedGeneratedSkills) => (error: PlatformError.PlatformError) => {
  const failure = fileAccessFailure(error, planned.projectsFolder);
  return new StateStorageError({
    message: `Tack could not write its generated skills at ${failure.path}: ${failure.explanation}.`,
    operation: "write the generated skills",
    path: failure.path,
  });
};

/**
 * Writes each guidance skill that is not current, through a temporary file renamed into place, so
 * an agent never reads half a skill. It runs before any link is created, so a new link never
 * points at nothing.
 */
export const writeGeneratedSkills = (
  planned: PlannedGeneratedSkills,
  reports: ReadonlyArray<GeneratedSkillReport>,
) => writeAll(planned, reports).pipe(Effect.mapError(storageError(planned)));

const writeAll = Effect.fnUntraced(function* (
  { skills }: PlannedGeneratedSkills,
  reports: ReadonlyArray<GeneratedSkillReport>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const current = new Set(
    reports.flatMap((report) => (report.state === "current" ? [report.path] : [])),
  );
  for (const skill of skills) {
    if (current.has(skill.entry.skillFilePath)) continue;
    yield* fileSystem.makeDirectory(skill.entry.directoryPath, { recursive: true });
    // A sync applies under the state's writer lock, so no other Tack writes this name meanwhile.
    yield* writeFileStaged(skill.entry.skillFilePath, skill.text);
  }
});

/** The folder of each generated skill a link record points at, owed removals included. */
const linkedGeneratedFolders = (links: ReadonlyArray<LinkRecord>) =>
  links.flatMap((record) =>
    record.resource.sourceRegistrationId === generatedSkillRegistrationId
      ? [record.sourceDirectoryPath]
      : [],
  );

/** Whether a link record points at `folder` or into it. */
const isLinkedInto = (linked: ReadonlyArray<string>, folder: string, path: Path.Path) =>
  linked.some((target) => target === folder || target.startsWith(`${folder}${path.sep}`));

/**
 * The folder of each skill Tack generated that a link record of `before` points at and no record
 * of `after` points at, owed removals included, sorted: the folders that go with their last link.
 */
export const unlinkedGeneratedFolders = (
  before: ReadonlyArray<LinkRecord>,
  after: ReadonlyArray<LinkRecord>,
) => {
  const kept = new Set(linkedGeneratedFolders(after));
  return [...new Set(linkedGeneratedFolders(before))]
    .filter((folder) => kept.has(folder) === false)
    .sort(compareCodeUnits);
};

/**
 * Removes from Tack's state the folder of each skill Tack generated that a link record of `before`
 * pointed at and no record of `after` points at ({@link unlinkedGeneratedFolders}): what one
 * command unlinked, such as the skills of a removed source, project or adapter. A folder no
 * removed record pointed at stays, such as one a sync wrote but could not link past a hand-made
 * folder, and so does one whose link Tack failed to remove, so no link it leaves points at nothing.
 * The next sync writes again what it links, and removes the folder of a project the state no
 * longer holds.
 */
export const pruneUnlinkedGeneratedSkills = (
  stateDirectory: string,
  before: ReadonlyArray<LinkRecord>,
  after: ReadonlyArray<LinkRecord>,
) => {
  const unlinked = unlinkedGeneratedFolders(before, after);
  return Effect.flatMap(FileSystem.FileSystem, (fileSystem) =>
    Effect.forEach(
      unlinked,
      (folder) => fileSystem.remove(folder, { recursive: true, force: true }),
      { discard: true },
    ),
  ).pipe(
    Effect.mapError((error) => {
      const failure = fileAccessFailure(error, stateDirectory);
      return new StateStorageError({
        message: `Tack could not remove its unlinked generated skills at ${failure.path}: ${failure.explanation}.`,
        operation: "remove the unlinked generated skills",
        path: failure.path,
      });
    }),
  );
};

/**
 * Removes, from the generated folder of each planned namespace, every skill folder that no planned
 * guidance skill holds and no link record of `links` points at, owed removals included, such as
 * the skill of a source that no longer declares guidance; then the generated folder of every
 * project the state no longer holds that no link record points into. It runs after a sync applies
 * its links, so a link that a sync removed is gone first, and one it failed to remove, or whose
 * removal an earlier command still owes, keeps its folder.
 */
export const pruneGeneratedSkills = (
  planned: PlannedGeneratedSkills,
  links: ReadonlyArray<LinkRecord>,
) => pruneAll(planned, linkedGeneratedFolders(links)).pipe(Effect.mapError(storageError(planned)));

const pruneAll = Effect.fnUntraced(function* (
  { knownProjects, namespaces, projectsFolder: projects, skills }: PlannedGeneratedSkills,
  linked: ReadonlyArray<string>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const kept = new Set([...skills.map((skill) => skill.entry.directoryPath), ...linked]);
  for (const { folder } of namespaces) {
    const entries = yield* fileSystem.readDirectory(folder).pipe(Effect.orElseSucceed(() => []));
    for (const entry of entries.toSorted(compareCodeUnits))
      if (kept.has(path.join(folder, entry)) === false)
        yield* fileSystem.remove(path.join(folder, entry), { recursive: true, force: true });
  }
  const folders = yield* fileSystem.readDirectory(projects).pipe(Effect.orElseSucceed(() => []));
  for (const folder of folders.toSorted(compareCodeUnits))
    if (
      knownProjects.includes(folder) === false &&
      isLinkedInto(linked, path.join(projects, folder), path) === false
    )
      yield* fileSystem.remove(path.join(projects, folder), { recursive: true, force: true });
});

/**
 * The state with the source of each guidance skill among `skills` recorded, and the recorded source
 * of each other guidance skill forgotten once no link record and no pick names it. The same state
 * when nothing changes, so recording it writes nothing.
 */
const withGuidanceOwners = (state: State, skills: ReadonlyArray<GeneratedSkill>): State => {
  const planned = new Map(
    skills.flatMap(({ entry, guidanceOf }) =>
      guidanceOf === undefined
        ? []
        : [[entry.address.name, { name: entry.address.name, sourceRegistrationId: guidanceOf }]],
    ),
  );
  const named = new Set(
    [
      ...state.data.links.map((record) => record.resource),
      ...allChoices(state).map((choice) => choice.address),
    ].flatMap((address) =>
      address.sourceRegistrationId === generatedSkillRegistrationId ? [address.name] : [],
    ),
  );
  const recorded = state.data.guidanceOwners ?? [];
  const owners = [
    ...planned.values(),
    ...recorded.filter(({ name }) => planned.has(name) === false && named.has(name)),
  ].sort((left, right) => compareCodeUnits(left.name, right.name));
  if (JSON.stringify(owners) === JSON.stringify(recorded)) return state;
  const { guidanceOwners: _recorded, ...data } = state.data;
  return { ...state, data: owners.length === 0 ? data : { ...data, guidanceOwners: owners } };
};

/**
 * Records the source of each guidance skill a sync planned, which `source remove` unlinks with that
 * source whatever it reads since, and forgets the source of one nothing names any more.
 */
export const recordGuidanceOwners = (
  writer: StateCheckpointWriter,
  { skills }: PlannedGeneratedSkills,
) =>
  writer.checkpoint((state) =>
    Effect.succeed({ state: withGuidanceOwners(state, skills), value: undefined }),
  );

/**
 * The link records a sync of one source alone settles: those of its resources, and those of the
 * guidance skill recorded as its own, which outlives its last delivered hook until a sync.
 */
export const linksOfSource = (
  { data }: State,
  sourceRegistrationId: string,
): ReadonlyArray<LinkRecord> => {
  const guidance = new Set(
    (data.guidanceOwners ?? []).flatMap((owner) =>
      owner.sourceRegistrationId === sourceRegistrationId
        ? [resourceAddressIdentity(generatedSkillAddress(owner.name))]
        : [],
    ),
  );
  return data.links.filter(
    ({ resource }) =>
      resource.sourceRegistrationId === sourceRegistrationId ||
      guidance.has(resourceAddressIdentity(resource)),
  );
};

/**
 * Gives each selection of a planned namespace the generated skills of its namespace, none
 * included, which the planner links beside it. A selection of a namespace `planned` leaves out
 * gets none, so a plan of one source leaves its generated links as they are.
 */
export const withGeneratedSkills = (
  selections: ReadonlyArray<NamespaceDependencyResolution>,
  { namespaces, skills }: PlannedGeneratedSkills,
): ReadonlyArray<NamespacePlanInput> =>
  selections.map((selection) => {
    const place = choiceNamespaceIdentity(selection.namespace);
    if (namespaces.some(({ namespace }) => choiceNamespaceIdentity(namespace) === place) === false)
      return selection;
    const generated = skills
      .filter((candidate) => choiceNamespaceIdentity(candidate.namespace) === place)
      .map((skill) => skill.entry);
    return { ...selection, generated };
  });
