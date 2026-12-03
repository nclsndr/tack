import { Yaml } from "../../domain/runtime-neutral.ts";
import { membershipEntries } from "./membership-entries.ts";
import { builtinProfileSourceIds } from "../../domain/profiles/profile-policy.ts";
import { profileHasErrors } from "../../domain/profiles/profile-policy.ts";
import { profileDeliveryCollisions } from "../../domain/profiles/inventory-collisions.ts";
import { Effect, FileSystem, Result, type Context } from "effect";
import type { Profile, ProfileMember } from "../../domain/profiles/profile-schema.ts";
import { portableProfile } from "../../domain/profiles/portable-profile.ts";
import { openSelectionCopy } from "./copy-editor.ts";
import { resolveProfile } from "../../domain/profiles/profile-resolution.ts";
import {
  resourceAddressIdentity,
  type ResourceAddress,
} from "../../domain/sources/catalog-schema.ts";
import { profileContext } from "../../features/profiles/profile-check.ts";
import { readProfileFile } from "../../features/sources/profile-files.ts";
import { profileDeclarations } from "../../features/sources/profile-declarations.ts";
import { allProfileLayers } from "../../domain/state/state-intent.ts";
import { saveProfile } from "../../features/profiles/profile-save.ts";
import {
  forgetInvocationSnapshot,
  readInvocationSnapshot,
} from "../../features/snapshot/command-snapshot.ts";
import type { StateOptions } from "../../services/state-store.ts";
import type { RouteServices } from "../envelope/route-services.ts";
import type { Style } from "../human/style.ts";
import { profileCheckLines } from "../human/profile.ts";
import { initialEditState, type PendingChange } from "./edit.ts";
import { loadExplorer, makeExplorerEditor, type ExplorerEditor } from "./editor.ts";
import type { DestinationOption, OpenableDestination, ProfileDestination } from "./destination.ts";
import { profileLabel, profileNamespaces } from "./activity.ts";
import { choiceNamespaceIdentity, type Namespace } from "../../domain/choices/choice-schema.ts";
import type { ProfileCopyInput } from "../../features/profiles/profile-copy.ts";
import type { ExplorerEntry, ExplorerState } from "./model.ts";

/** Session effects for changing destinations without leaving the catalog window. */
export type ExplorerDestinations = {
  readonly options: ReadonlyArray<DestinationOption>;
  /** The options after a write, whose notes say where each profile is on or applied. */
  readonly reload: Effect.Effect<ReadonlyArray<DestinationOption>>;
  readonly open: (
    state: ExplorerState,
    destination: OpenableDestination,
  ) => Effect.Effect<{
    readonly state: ExplorerState;
    readonly editor: ExplorerEditor | undefined;
  }>;
};

type DestinationsRequest = {
  readonly stateOptions: StateOptions;
  readonly style: Style;
  readonly cwd: string;
  readonly context: Context.Context<RouteServices>;
};

/** Lists the namespaces and the declared profiles the chooser offers, as the state is now. */
const destinationOptions = Effect.fnUntraced(function* ({
  stateOptions,
  cwd,
}: Pick<DestinationsRequest, "stateOptions" | "cwd">) {
  const snapshot = yield* readInvocationSnapshot(stateOptions);
  const sources = yield* snapshot.sourceInspections;
  const catalog = yield* snapshot.catalog;
  const applications = snapshot.state.data.profileApplications ?? [];
  // A fixed selection still opens, read-only; the note says which profile owns it.
  const fixedNote = (namespace: Namespace) => {
    const application = applications.find(
      (item) => choiceNamespaceIdentity(item.namespace) === choiceNamespaceIdentity(namespace),
    );
    return application === undefined
      ? {}
      : {
          note: `fixed by ${profileLabel(catalog, application.sourceRegistrationId, application.profileName)} (read-only)`,
        };
  };
  const daily = (label: string, namespace: Namespace): DestinationOption => ({
    label,
    group: "Daily selections",
    ...fixedNote(namespace),
    destination: namespace,
  });
  const copy = (label: string, input: ProfileCopyInput): DestinationOption => ({
    label,
    group: "Save selection as profile",
    destination: { _tag: "copy", input },
  });
  const options: ReadonlyArray<DestinationOption> = [
    { label: "Browse only", destination: { _tag: "browse" } },
    daily("User", { _tag: "user" }),
    ...snapshot.state.data.projects.map((project) =>
      daily(`Project ${project.name}`, { _tag: "project", projectName: project.name }),
    ),
    ...sources.flatMap((source): ReadonlyArray<DestinationOption> =>
      source.status !== "healthy" ||
      source.origin === "builtin" ||
      source.registration.bundle !== undefined
        ? []
        : [
            ...profileDeclarations(
              source.registration.canonicalPath,
              source.declaration,
            ).declarations.map((profileDeclaration): DestinationOption => {
              const profile = {
                sourceRegistrationId: source.registration.id,
                profileName: profileDeclaration.name,
              };
              const note = [
                ["on for", profileNamespaces(allProfileLayers(snapshot.state), profile)] as const,
                ["applied to", profileNamespaces(applications, profile)] as const,
              ]
                .flatMap(([how, names]) =>
                  names.length === 0 ? [] : [`${how} ${names.join(", ")}`],
                )
                .join(" · ");
              return {
                label: profileLabel(catalog, source.registration.id, profileDeclaration.name),
                group: "Profiles",
                ...(note === "" ? {} : { note }),
                destination: {
                  _tag: "profile",
                  sourcePath: source.registration.canonicalPath,
                  profileName: profileDeclaration.name,
                  create: false,
                },
              };
            }),
            {
              label: `New profile in ${source.label ?? source.registration.canonicalPath}`,
              group: "Profiles",
              destination: { _tag: "new-profile", sourcePath: source.registration.canonicalPath },
            },
          ],
    ),
    ...[...snapshot.state.data.projects]
      .sort(
        (left, right) =>
          Number(right.roots.some((root) => cwd === root || cwd.startsWith(`${root}/`))) -
          Number(left.roots.some((root) => cwd === root || cwd.startsWith(`${root}/`))),
      )
      .flatMap((project): ReadonlyArray<DestinationOption> => [
        copy(`User + project ${project.name} (default)`, { user: true, projectName: project.name }),
        copy(`Project ${project.name} only`, { user: false, projectName: project.name }),
      ]),
    copy("User only", { user: true }),
  ];
  return options;
});

/** Loads available namespaces and declared profiles without changing state. */
export const makeExplorerDestinations = Effect.fnUntraced(function* (options: DestinationsRequest) {
  const { stateOptions, style, context } = options;
  const run = <A, E>(effect: Effect.Effect<A, E, RouteServices>) =>
    Effect.provideContext(effect, context);
  const destinations = yield* destinationOptions(options);

  const openProfile = Effect.fnUntraced(function* (
    state: ExplorerState,
    destination: ProfileDestination,
  ) {
    const fs = yield* FileSystem.FileSystem;
    const current = yield* profileContext(stateOptions, destination.sourcePath);
    const sourcePath = current.source.canonicalPath;
    const profileDeclaration = profileDeclarations(
      sourcePath,
      current.source.declaration,
    ).declarations.find((entry) => entry.name === destination.profileName);
    if (destination.create === true && profileDeclaration !== undefined)
      return yield* Effect.fail("That profile already exists. Choose its declared entry.");
    const loaded =
      profileDeclaration === undefined
        ? undefined
        : yield* readProfileFile(sourcePath, current.source.declaration, profileDeclaration);
    if (destination.create === false && loaded?.profile === undefined)
      return yield* Effect.fail(
        loaded?.findings.map((finding) => finding.message).join(" ") ??
          "The profile is no longer declared.",
      );
    let profile: Profile = loaded?.profile ?? {
      version: 1,
      name: destination.profileName,
      members: [],
    };
    let expectedContent = loaded === undefined ? undefined : yield* fs.readFileString(loaded.file);
    const file = loaded?.file ?? `${sourcePath}/profiles/${destination.profileName}.yaml`;
    const report = (value: Profile) => {
      const inventory = resolveProfile(value, current.registration.id, current.catalog, file);
      const findings = [
        ...inventory.findings,
        ...(destination.seed === undefined
          ? []
          : profileDeliveryCollisions([...inventory.direct, ...inventory.required]).map((name) => ({
              code: "profile-copy-collision",
              category: "linkage" as const,
              severity: "error" as const,
              file,
              message: `${name} has several owning sources.`,
              remedy: "Narrow membership explicitly before saving; no winner is chosen.",
            }))),
      ];
      return {
        kind: "profile-check" as const,
        sourcePath,
        profileName: value.name,
        structural: "valid" as const,
        ...inventory,
        findings,
        linkage:
          profileHasErrors(findings) === true ? ("incomplete" as const) : ("complete" as const),
      };
    };
    const builtinSources = builtinProfileSourceIds(current.catalog);
    const entryList = yield* loadExplorer(stateOptions, style, {
      _tag: "profile",
      sourcePath,
      profileName: destination.profileName,
    });
    // Rows name membership with the same glyphs and words as every other destination.
    const entriesFor = (value: Profile) => {
      const inventory = report(value);
      const identities = (addresses: ReadonlyArray<ResourceAddress>) =>
        new Set(addresses.map((address) => resourceAddressIdentity(address)));
      const direct = identities(inventory.direct);
      const required = identities(inventory.required);
      return membershipEntries(
        entryList.entries,
        current.catalog,
        inventory.direct.map((address) => ({ address, tags: [] })),
      ).map((entry): ExplorerEntry => {
        if (entry.editable?.kind !== "member" || entry.address === undefined) return entry;
        const identity = resourceAddressIdentity(entry.address);
        return {
          ...entry,
          activity: direct.has(identity)
            ? { active: true, reason: "member" }
            : required.has(identity)
              ? { active: true, reason: "required" }
              : { active: false, reason: "not a member" },
        };
      });
    };
    const portableMember = (address: ResourceAddress): Result.Result<ProfileMember, string> => {
      const portable = portableProfile(
        profile.name,
        current.registration.id,
        [address],
        current.catalog,
      );
      if (portable.findings.length > 0)
        return Result.fail(portable.findings.map((finding) => finding.message).join(" "));
      const member = portable.profile.members[0];
      return member === undefined
        ? Result.fail("Cannot resolve portable member.")
        : Result.succeed(member);
    };
    if (destination.seed !== undefined) {
      const portable = portableProfile(
        profile.name,
        current.registration.id,
        destination.seed.map((member) => member.address),
        current.catalog,
      );
      if (portable.findings.length > 0)
        return yield* Effect.fail(portable.findings.map((finding) => finding.message).join(" "));
      profile = portable.profile;
    }
    const staged = (pending: ReadonlyArray<PendingChange>): Result.Result<Profile, string> => {
      const changes = pending.filter(
        (change): change is Extract<PendingChange, { kind: "member" }> =>
          change.kind === "member" &&
          builtinSources.has(change.address.sourceRegistrationId) === false,
      );
      const touched = new Set(changes.map((change) => resourceAddressIdentity(change.address)));
      const retained = profile.members.filter((member) =>
        resolveProfile(
          { ...profile, members: [member] },
          current.registration.id,
          current.catalog,
          file,
        ).direct.every((address) => touched.has(resourceAddressIdentity(address)) === false),
      );
      return Result.map(
        Result.all(
          changes.flatMap((change) => (change.included ? [portableMember(change.address)] : [])),
        ),
        (added): Profile => {
          const members = [...retained, ...added];
          const requiredSources = [
            ...new Set(
              members.flatMap((member) =>
                typeof member === "string" || member.source === undefined ? [] : [member.source],
              ),
            ),
          ];
          return {
            ...profile,
            members,
            "depends-on": [...new Set([...(profile["depends-on"] ?? []), ...requiredSources])],
          };
        },
      );
    };
    const editor: ExplorerEditor = {
      preview: (pending) =>
        Effect.succeed(
          Result.match(staged(pending), {
            onFailure: (message) => [message],
            onSuccess: (next) => [
              ...profileCheckLines(report(next), style),
              ...(destination.seed ?? []).map(
                (member) =>
                  `${member.address.kind} ${member.address.name} · ${member.origins.join(", ")}`,
              ),
              "",
              `File: ${file}`,
              "--- before",
              ...(expectedContent ?? "(new file)").split(/\r?\n/),
              "+++ after",
              ...Yaml.stringify(next).trimEnd().split(/\r?\n/),
              profileDeclaration === undefined
                ? `Declaration: add ${destination.profileName} → profiles/${destination.profileName}.yaml to tack.yaml`
                : "Declaration unchanged; explicit membership edit.",
              "",
              "Save writes only this profile and its declaration. No picks or registration change. Where the profile is on, the next sync follows it.",
            ],
          }),
        ),
      apply: (pending) =>
        run(
          Effect.gen(function* () {
            const next = yield* Effect.fromResult(staged(pending));
            if (destination.seed !== undefined) {
              const inventory = report(next);
              const portable = portableProfile(
                next.name,
                current.registration.id,
                [...inventory.direct, ...inventory.required],
                current.catalog,
              );
              if (profileHasErrors(inventory.findings) === true)
                return { lines: profileCheckLines(inventory, style), entries: undefined };
              if (portable.findings.length > 0)
                return {
                  lines: portable.findings.map((finding) => finding.message),
                  entries: undefined,
                };
            }
            const saved = yield* saveProfile(stateOptions, {
              sourcePath: sourcePath,
              profile: next,
              ...(expectedContent === undefined ? {} : { expectedContent }),
            });
            if (saved.saved === false)
              return { lines: profileCheckLines(saved.report, style), entries: undefined };
            // The save writes no state, so nothing else says that what the sources declare changed.
            yield* forgetInvocationSnapshot;
            profile = next;
            expectedContent = yield* fs.readFileString(file);
            return {
              lines: [`Saved profile ${profile.name}.`, ...profileCheckLines(saved.report, style)],
              entries: entriesFor(profile),
            };
          }),
        ).pipe(
          Effect.catch((cause) =>
            Effect.succeed({
              lines: [`Cannot save profile: ${String(cause)}`],
              entries: undefined,
            }),
          ),
        ),
    };
    return {
      editor,
      state: {
        ...state,
        entries: entriesFor(profile),
        cursor: 0,
        query: "",
        edit: initialEditState({ ...destination, sourcePath }),
      },
    };
  });
  const open: ExplorerDestinations["open"] = (state, destination) =>
    run(
      destination._tag === "copy"
        ? openSelectionCopy(
            stateOptions,
            style,
            state,
            destination,
            destinations.filter(
              (option) =>
                option.destination._tag === "profile" || option.destination._tag === "new-profile",
            ),
          )
        : destination._tag === "profile"
          ? openProfile(state, destination)
          : destination._tag === "browse"
            ? loadExplorer(stateOptions, style, undefined).pipe(
                Effect.map((loaded): Effect.Success<ReturnType<ExplorerDestinations["open"]>> => {
                  const { edit: _edit, ...readOnly } = state;
                  return {
                    state: { ...readOnly, entries: loaded.entries, cursor: 0, query: "" },
                    editor: undefined,
                  };
                }),
              )
            : loadExplorer(stateOptions, style, destination).pipe(
                Effect.map((loaded) => ({
                  state: {
                    ...state,
                    entries: loaded.entries,
                    cursor: 0,
                    query: "",
                    edit: initialEditState(destination, loaded.fixedBy, loaded.profiles),
                  },
                  editor: makeExplorerEditor({ ...options, namespace: destination }),
                })),
              ),
    ).pipe(
      Effect.catch((cause) =>
        Effect.succeed({
          state: {
            ...state,
            preview: { title: "Cannot change destination", lines: [String(cause)], offset: 0 },
          },
          editor: undefined,
        }),
      ),
    );
  const reload = run(destinationOptions(options)).pipe(
    Effect.catch(() => Effect.succeed(destinations)),
  );
  return { options: destinations, reload, open } satisfies ExplorerDestinations;
});
