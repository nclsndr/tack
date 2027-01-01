import { extensionIds, profileParts } from "@tackup/definitions";
import { heldMembers, membersByOwner } from "../../domain/profiles/profile-parts.ts";
import { Yaml } from "../../domain/runtime-neutral.ts";
import {
  builtinProfileOmissionNote,
  profileControlledAddresses,
} from "../../domain/profiles/profile-policy.ts";
import { profileDeliveryCollisions } from "../../domain/profiles/inventory-collisions.ts";
import { Effect, FileSystem, Path, Schema } from "effect";
import { type Namespace, type Choice } from "../../domain/choices/choice-schema.ts";
import {
  resolutionIsUnresolved,
  selectedDependencyAddresses,
  type DependencyResolution,
} from "../../domain/choices/dependency-resolution.ts";
import {
  profileApplicationFor,
  resolveContextSelection,
} from "../../domain/profiles/profile-application.ts";
import { layersIn, type ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { resolveProfile } from "../../domain/profiles/profile-resolution.ts";
import { referenceOfParts } from "../../domain/references/resource-reference.ts";
import { portableProfile } from "../../domain/profiles/portable-profile.ts";
import { declareProfileText } from "../../domain/profiles/profile-declaration-text.ts";
import {
  ResourceAddressSchema,
  resourceAddressIdentity,
  type ResourceAddress,
} from "../../domain/sources/catalog-schema.ts";
import { profileContext } from "./profile-check.ts";
import { readProfileFile } from "../sources/profile-files.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import { saveProfile } from "./profile-save.ts";
import { readInvocationSnapshot, type CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { type StateOptions } from "../../services/state-store.ts";
import {
  ProfileFindingSchema,
  ProfilePlanFindingSchema,
  type ProfilePlanFinding,
} from "../../domain/profiles/profile-schema.ts";
import { readDeclarationText } from "../sources/declaration-file.ts";
import { sourceFileFailure } from "../sources/source.ts";
import { generatedSkillRegistrationId } from "../../domain/generated/generated-skill.ts";

/** Explicit copy composition: user, one named project, or both; never every project. */
const ProfileCopyInputSchema = Schema.Struct({
  user: Schema.Boolean,
  projectName: Schema.optionalKey(Schema.String),
});
export type ProfileCopyInput = typeof ProfileCopyInputSchema.Type;

/** One copied member, with every selection level it was copied from. */
const ProfileCopyMemberSchema = Schema.Struct({
  address: ResourceAddressSchema,
  origins: Schema.Array(Schema.String),
});
export type ProfileCopyMember = typeof ProfileCopyMemberSchema.Type;

/** Why a save refuses, or what it met in the source's declaration, and how severe it is. */
const ProfileSaveFindingSchema = Schema.Struct({
  ...ProfilePlanFindingSchema.fields,
  severity: ProfileFindingSchema.fields.severity,
});
type ProfileSaveFinding = typeof ProfileSaveFindingSchema.Type;

/** A finding the save makes itself, which always refuses it. */
export const saveRefusal = (finding: ProfilePlanFinding): ProfileSaveFinding => ({
  ...finding,
  severity: "error",
});

/**
 * The `profile save` plan payload: the copied members, the profile file and declaration text
 * before and after, the membership diff against the declared profile, and why it refuses.
 */
export const ProfileSavePlanSchema = Schema.Struct({
  kind: Schema.Literal("profile-save"),
  input: ProfileCopyInputSchema,
  members: Schema.Array(ProfileCopyMemberSchema),
  notes: Schema.Array(Schema.String),
  file: Schema.String,
  profileBefore: Schema.String,
  profileAfter: Schema.String,
  declarationBefore: Schema.String,
  declarationAfter: Schema.String,
  findings: Schema.Array(ProfileSaveFindingSchema),
  added: Schema.Array(ResourceAddressSchema),
  removed: Schema.Array(ResourceAddressSchema),
});
type ProfileSavePlan = typeof ProfileSavePlanSchema.Type;

/** The `profile save` application payload: the profile file was written. */
export const ProfileSavedSchema = Schema.Struct({ saved: Schema.Literal(true) });

/**
 * Each identity that keeps a selection from copying whole, with why: a pick of a resource no source
 * provides, or a member whose required dependency is blocked.
 */
const unresolvedIdentities = (
  unresolvedChoices: ReadonlyArray<Choice>,
  resolution: DependencyResolution,
): ReadonlyArray<string> => [
  ...new Set([
    ...resolution.requestBlockers.map(
      ({ _tag, address }) => `${address.kind} ${address.name} (${_tag.replace("requested-", "")})`,
    ),
    ...unresolvedChoices
      .filter((choice) => choice.decision === "exclude")
      .map(({ address }) => `${address.kind} ${address.name} (excluded but missing)`),
    ...resolution.groups.flatMap((group) =>
      group._tag === "blocked"
        ? group.blockers.map(
            ({ _tag, dependency, requester }) =>
              `${requester.kind} ${requester.name} needs ${referenceOfParts(dependency)} (${_tag.replace("required-", "")})`,
          )
        : [],
    ),
  ]),
];

/** The members of extension kinds the layers of a project bring it. */
const layeredMembers = (layers: ReadonlyArray<ResolvedProfileLayer>, namespace: Namespace) =>
  namespace._tag === "user"
    ? []
    : membersByOwner(layersIn(layers, namespace).flatMap(({ members }) => members)).flatMap(
        ({ id, members }) => (profileParts[id].members === undefined ? [] : members),
      );

/** Resolves independent input levels, folding exact identities while retaining every origin. */
export const collectProfileInput = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  input: ProfileCopyInput,
) {
  const catalog = yield* snapshot.catalog;
  const layers = yield* snapshot.profileLayers;
  const findings: ProfilePlanFinding[] = [];
  const levels: Namespace[] = [
    ...(input.user ? [{ _tag: "user" as const }] : []),
    ...(input.projectName === undefined
      ? []
      : [{ _tag: "project" as const, projectName: input.projectName }]),
  ];
  if (levels.length === 0)
    findings.push({
      code: "profile-copy-input",
      message: "Choose user, one named project, or user + one project.",
    });
  const members = new Map<string, { address: ResourceAddress; origins: string[] }>();
  for (const namespace of levels) {
    const origin = namespace._tag === "user" ? "user" : `project ${namespace.projectName}`;
    const project =
      namespace._tag === "project"
        ? snapshot.state.data.projects.find((entry) => entry.name === namespace.projectName)
        : undefined;
    if (
      namespace._tag === "project" &&
      (project === undefined || project.removalIntent !== undefined)
    ) {
      findings.push({
        code: "profile-copy-input",
        message: `Choose a registered active project; ${origin} is unavailable.`,
      });
      continue;
    }
    if (profileApplicationFor(snapshot.state, namespace) !== undefined) {
      findings.push({
        code: "profile-copy-input-fixed",
        message: `${origin} is fixed. Save from ordinary daily selection in a separate context.`,
      });
      continue;
    }
    const selected = resolveContextSelection(snapshot.state, catalog, layers, namespace);
    // A profile holds catalog resources: a pick of a skill Tack generates is not one, so it is
    // neither missing nor saved.
    const unresolvedChoices = selected.selection.unresolvedChoices.filter(
      ({ address }) => address.sourceRegistrationId !== generatedSkillRegistrationId,
    );
    if (unresolvedChoices.length > 0 || resolutionIsUnresolved(selected.resolution))
      findings.push({
        code: "profile-copy-input-unresolved",
        message: `${origin} has missing or blocked identities: ${unresolvedIdentities(unresolvedChoices, selected.resolution).join(", ")}. Restore their sources/members or repair picks before saving; nothing is silently omitted.`,
      });
    findings.push(
      ...layersIn(layers, namespace).flatMap(({ issues, profileName, reference }) =>
        issues.map(({ message }) => ({
          code: "profile-copy-input-unresolved",
          message: `${origin}: enabled profile ${reference ?? profileName} does not resolve. ${message}`,
        })),
      ),
    );
    const addresses: ResourceAddress[] = [
      ...selectedDependencyAddresses(selected.resolution),
      ...extensionIds.flatMap((id) => heldMembers(project, id)),
      ...layeredMembers(layers, namespace),
    ];
    for (const address of profileControlledAddresses(catalog, [
      ...new Map(addresses.map((entry) => [resourceAddressIdentity(entry), entry])).values(),
    ])) {
      const identity = resourceAddressIdentity(address);
      if (catalog.entries.every((entry) => resourceAddressIdentity(entry.address) !== identity))
        findings.push({
          code: "profile-copy-input-unresolved",
          message: `${origin}: ${address.kind} ${address.name} is unavailable. Repair its source before saving.`,
        });
      const existing = members.get(identity);
      if (existing === undefined) members.set(identity, { address, origins: [origin] });
      else existing.origins.push(origin);
    }
  }
  findings.push(
    ...profileDeliveryCollisions([...members.values()].map((member) => member.address)).map(
      ({ name }) => ({
        code: "profile-copy-collision",
        message: `${name} has conflicting owning sources in the chosen levels. Explicitly narrow membership; no winner is chosen.`,
      }),
    ),
  );
  return {
    input,
    members: [...members.values()] as ReadonlyArray<ProfileCopyMember>,
    findings: findings.map(saveRefusal),
    notes: [builtinProfileOmissionNote],
  };
});

/** Previews source file/declaration changes and saves only after explicit acceptance. */
export const runProfileSaveSelection = Effect.fn("profiles.runProfileSaveSelection")(
  function* (
    options: StateOptions,
    request: {
      readonly input: ProfileCopyInput;
      /** The source: the path of its folder, its registration ID or its label. */
      readonly source: string;
      readonly name: string;
      readonly edit: boolean;
      readonly apply: boolean;
    },
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const snapshot = yield* readInvocationSnapshot(options);
    const input = yield* collectProfileInput(snapshot, request.input);
    const context = yield* profileContext(options, request.source);
    const portable = portableProfile(
      request.name,
      context.registration.id,
      input.members.map((member) => member.address),
      context.catalog,
    );
    const declared = profileDeclarations(context.source.canonicalPath, context.source.declaration);
    const profileDeclaration = declared.declarations.find((entry) => entry.name === request.name);
    const findings: ProfileSaveFinding[] = [
      ...input.findings,
      ...portable.findings.map(saveRefusal),
      ...declared.findings,
    ];
    if (context.registration.bundle !== undefined)
      findings.push(
        saveRefusal({
          code: "profile-bundle-immutable",
          message:
            "Choose an authored source for save. Verified bundle projections retain immutable artifact bytes.",
        }),
      );
    if (profileDeclaration !== undefined && request.edit === false)
      findings.push(
        saveRefusal({
          code: "profile-copy-edit-required",
          message:
            "This profile is already declared. Choose its explicit edit entry or use --edit after reviewing its membership diff.",
        }),
      );
    const file = path.join(
      context.source.canonicalPath,
      profileDeclaration?.path ?? `profiles/${request.name}.yaml`,
    );
    const profileBefore = profileDeclaration === undefined ? "" : yield* fs.readFileString(file);
    const profileAfter = `${Yaml.stringify(portable.profile).trimEnd()}\n`;
    const declarationBefore = yield* readDeclarationText(context.source.canonicalPath);
    const declarationAfter =
      profileDeclaration === undefined
        ? (declareProfileText(declarationBefore, [
            ...declared.declarations,
            { name: request.name, path: `profiles/${request.name}.yaml` },
          ]).text ?? declarationBefore)
        : declarationBefore;
    const previous =
      profileDeclaration === undefined
        ? undefined
        : yield* readProfileFile(
            context.source.canonicalPath,
            context.source.declaration,
            profileDeclaration,
          );
    const prior =
      previous?.profile === undefined
        ? []
        : resolveProfile(previous.profile, context.registration.id, context.catalog, file).direct;
    const nextKeys = new Set(
      input.members.map((member) => resourceAddressIdentity(member.address)),
    );
    const priorKeys = new Set(prior.map(resourceAddressIdentity));
    const plan: ProfileSavePlan = {
      kind: ProfileSavePlanSchema.fields.kind.literal,
      input: request.input,
      members: input.members,
      notes: input.notes,
      file,
      profileBefore,
      profileAfter,
      declarationBefore,
      declarationAfter,
      findings,
      added: input.members.flatMap((member) =>
        priorKeys.has(resourceAddressIdentity(member.address)) ? [] : [member.address],
      ),
      removed: prior.filter((address) => nextKeys.has(resourceAddressIdentity(address)) === false),
    };
    if (request.apply === false || findings.length > 0) return { plan, saved: false };
    const result = yield* saveProfile(options, {
      sourcePath: context.source.canonicalPath,
      profile: portable.profile,
      ...(profileDeclaration === undefined ? {} : { expectedContent: profileBefore }),
    });
    return {
      plan: {
        ...plan,
        findings: result.report.findings.filter((finding) => finding.severity === "error"),
      },
      saved: result.saved,
    };
  },
  (effect, _options, request) =>
    effect.pipe(
      Effect.catchTag("PlatformError", (error) =>
        Effect.fail(sourceFileFailure("save profile", request.source)(error)),
      ),
    ),
);
