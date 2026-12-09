import {
  builtinProfileSourceIds,
  profileControlledAddresses,
  profileHasErrors,
} from "./profile-policy.ts";
import {
  catalogSelectableEntries,
  resourceAddressIdentity,
  type Catalog,
  type ResourceAddress,
} from "../sources/catalog-schema.ts";
import { activationIn } from "../choices/selection.ts";
import { kindAndNameKey } from "../choices/choice-schema.ts";
import { pickReferenceFor } from "../references/resource-reference.ts";
import { profileDeliveryCollisions } from "./inventory-collisions.ts";
import { profileDependencyClosure } from "./profile-closure.ts";
import type { Profile, ProfileFinding, ProfileCheckReport } from "./profile-schema.ts";

/** Collects the linkage findings of one profile file. */
const collectFindings = (file: string) => {
  const findings: ProfileFinding[] = [];
  return {
    findings,
    issue: (
      code: string,
      message: string,
      remedy: string,
      field?: string,
      candidates?: ReadonlyArray<ResourceAddress>,
    ) =>
      findings.push({
        code,
        category: "linkage",
        severity: "error",
        file,
        message,
        remedy,
        ...(field === undefined ? {} : { field }),
        ...(candidates === undefined ? {} : { candidates }),
      }),
    warnBuiltin: (name: string, field?: string) =>
      findings.push({
        code: "profile-builtin-omitted",
        category: "linkage",
        severity: "warning",
        file,
        message: `Built-in skill ${name} omitted. Release-owned skills are always delivered and locked.`,
        remedy: "Remove this member from the profile; release-owned delivery remains independent.",
        ...(field === undefined ? {} : { field }),
      }),
  };
};

/**
 * Resolves the members a profile names, ignoring picks, activation and project compatibility. A
 * member that does not resolve is left out with a finding; required dependencies are not read.
 * `builtins` are the built-in skills it names, which no profile controls.
 */
export const resolveProfileMembers = (
  profile: Profile,
  ownerId: string,
  catalog: Catalog,
  file: string,
): Pick<ProfileCheckReport, "direct" | "findings"> & {
  readonly builtins: ReadonlyArray<ResourceAddress>;
  /** The field of the first member that names each direct resource, by its address identity. */
  readonly fields: ReadonlyMap<string, string>;
} => {
  const { findings, issue, warnBuiltin } = collectFindings(file);
  const builtins: ResourceAddress[] = [];
  const sources = catalog.sources ?? [];
  const builtinSources = builtinProfileSourceIds(catalog);
  const bindings = sources.find((source) => source.registration.id === ownerId)?.registration
    .bundle;
  const sourceId = (name: string, field: string) => {
    const ambient = sources.find(
      (source) =>
        source.status === "healthy" && source.origin === "builtin" && source.label === name,
    );
    if (ambient !== undefined) return ambient.registration.id;
    const matches = sources.filter(
      (source) =>
        source.status === "healthy" &&
        (bindings === undefined
          ? source.label === name
          : source.registration.id === bindings.bindings[name] &&
            source.registration.bundle?.identity === bindings.identity),
    );
    if (matches.length !== 1) {
      issue(
        matches.length === 0 ? "profile-source-unregistered" : "profile-source-ambiguous",
        `Required source ${name} is ${matches.length === 0 ? "not registered and healthy" : "ambiguous"}.`,
        matches.length === 0
          ? `For source-based use, register the available source named ${name}; check does not fetch it. A bundle may provide it later.`
          : `Give the sources distinct portable names; registration UUIDs cannot repair a profile.`,
        field,
      );
      return undefined;
    }
    return matches[0]?.registration.id;
  };
  const requirements = new Map(
    (profile["depends-on"] ?? []).map((name) => [name, sourceId(name, "depends-on")]),
  );
  const resolved = profile.members.flatMap((value, index) => {
    const member = typeof value === "string" ? { name: value } : value;
    const field = `members[${index}]`;
    if (member.source !== undefined && requirements.has(member.source) === false) {
      issue(
        "profile-source-undeclared",
        `Member ${member.name} names undeclared source ${member.source}.`,
        `Add ${member.source} to this profile's depends-on list.`,
        field,
      );
      return [];
    }
    const id = member.source === undefined ? ownerId : requirements.get(member.source);
    if (id === undefined) return [];
    if ((member.kind === undefined || member.kind === "skill") && builtinSources.has(id) === true) {
      warnBuiltin(member.name, field);
      builtins.push({ sourceRegistrationId: id, kind: "skill", name: member.name });
      return [];
    }
    const matches = catalog.entries.filter(
      (entry) =>
        entry.sourceRegistrationId === id &&
        entry.address.name === member.name &&
        (member.kind === undefined || entry.address.kind === member.kind),
    );
    if (matches.length !== 1) {
      const quarantined = catalog.quarantined.some(
        (entry) =>
          entry.sourceRegistrationId === id &&
          entry.address?.name === member.name &&
          (member.kind === undefined || entry.address.kind === member.kind),
      );
      issue(
        matches.length > 1
          ? "profile-member-ambiguous"
          : quarantined
            ? "profile-member-quarantined"
            : "profile-member-missing",
        `Member ${member.name} is ${matches.length > 1 ? "ambiguous across kinds" : quarantined ? "quarantined" : "missing in its owning source"}.`,
        matches.length > 1
          ? `Add kind to the member: ${matches.map((entry) => `${entry.address.kind} ${member.name}`).join(", ")}.`
          : `Repair ${member.name} in its owning source or edit this member; a different source never substitutes for it.`,
        field,
        matches.map((entry) => entry.address),
      );
      return [];
    }
    return matches.map((entry) => ({ address: entry.address, field }));
  });
  // The first member that names each resource, which a finding about that resource points at.
  const fields = new Map(
    resolved.toReversed().map(({ address, field }) => [resourceAddressIdentity(address), field]),
  );
  return {
    direct: [
      ...new Map(
        resolved.map(({ address }) => [resourceAddressIdentity(address), address]),
      ).values(),
    ],
    builtins,
    fields,
    findings,
  };
};

/**
 * The findings of a profile's whole inventory: two resources it brings that share one linked kind
 * and name, and a required resource that a default-selected resource of another source shares its
 * name with. Each points at the member that brings it.
 */
const inventoryFindings = (
  catalog: Catalog,
  direct: ReadonlyArray<ResourceAddress>,
  required: ReadonlyArray<ResourceAddress>,
  fields: ReadonlyMap<string, string>,
  file: string,
): ReadonlyArray<ProfileFinding> => {
  const reference = (address: ResourceAddress) => pickReferenceFor(catalog, address);
  // A required resource points at the first member whose closure brings it.
  const fieldOf = (address: ResourceAddress) =>
    fields.get(resourceAddressIdentity(address)) ??
    direct
      .filter((member) =>
        profileDependencyClosure(catalog, [member]).groups.some((group) =>
          group.members.some(
            (brought) => resourceAddressIdentity(brought) === resourceAddressIdentity(address),
          ),
        ),
      )
      .map((member) => fields.get(resourceAddressIdentity(member)))[0];
  const finding = (
    code: string,
    severity: ProfileFinding["severity"],
    field: string | undefined,
    message: string,
    remedy: string,
    candidates: ReadonlyArray<ResourceAddress>,
  ): ProfileFinding => ({
    code,
    category: "linkage",
    severity,
    file,
    message,
    remedy,
    ...(field === undefined ? {} : { field }),
    candidates,
  });
  const inventory = [...direct, ...required];
  const inventoryKeys = new Set(inventory.map(resourceAddressIdentity));
  const collisions = profileDeliveryCollisions(inventory).map(({ name, addresses }) =>
    finding(
      "profile-inventory-collision",
      "error",
      // The member that brings the last of them, where the clash appears.
      addresses.map(fieldOf).at(-1),
      `${addresses.map(reference).join(" and ")} share the name ${name}: no harness folder can hold both, so sync would link neither.`,
      "Keep one of them in this profile: remove the member, or the dependency that requires it.",
      addresses,
    ),
  );
  const selectable = catalogSelectableEntries(catalog);
  const twins = required.flatMap((address) => {
    // Another source's resource of the same kind and name that its metadata selects by default. One
    // the inventory holds, the required resource itself included, is a collision instead.
    const defaults = selectable.filter(
      (entry) =>
        kindAndNameKey(entry.address) === kindAndNameKey(address) &&
        inventoryKeys.has(resourceAddressIdentity(entry.address)) === false &&
        entry.origin === undefined &&
        (activationIn(entry, "project") === "default" || activationIn(entry, "user") === "default"),
    );
    return defaults.length === 0
      ? []
      : [
          finding(
            "profile-dependency-twin",
            "warning",
            fieldOf(address),
            `Required ${reference(address)} shares its name with ${defaults.map((entry) => reference(entry.address)).join(" and ")}, selected by default: where that twin is selected, sync links neither.`,
            `List ${reference(address)} as a member: a member wins over a default twin.`,
            [address, ...defaults.map((entry) => entry.address)],
          ),
        ];
  });
  return [...collisions, ...twins];
};

/** Resolves a fixed positive inventory: the members a profile names and what they require. */
export const resolveProfile = (
  profile: Profile,
  ownerId: string,
  catalog: Catalog,
  file: string,
): Pick<ProfileCheckReport, "direct" | "required" | "findings" | "linkage"> => {
  const members = resolveProfileMembers(profile, ownerId, catalog, file);
  const { direct } = members;
  const { findings: closureFindings, issue, warnBuiltin } = collectFindings(file);
  const directKeys = new Set(direct.map((address) => resourceAddressIdentity(address)));
  const closure = profileDependencyClosure(catalog, direct);
  const blockers = new Map(
    closure.groups.flatMap((group) =>
      group._tag === "blocked"
        ? group.blockers.map((blocker) => [JSON.stringify(blocker), blocker] as const)
        : [],
    ),
  );
  for (const blocker of blockers.values())
    issue(
      `profile-${blocker._tag}`,
      `${blocker.requester.kind} ${blocker.requester.name} needs ${blocker.dependency.kind} ${blocker.dependency.name}: ${blocker._tag}.`,
      `Repair ${blocker.dependency.name} and its owning resource's source depends-on declaration; register missing sources or give ambiguous sources distinct names.`,
    );
  const required = closure.groups
    .flatMap((group) => group.members)
    .filter((address) => directKeys.has(resourceAddressIdentity(address)) === false);
  const controlledRequired = profileControlledAddresses(catalog, required);
  const controlledKeys = new Set(controlledRequired.map(resourceAddressIdentity));
  for (const address of required)
    if (controlledKeys.has(resourceAddressIdentity(address)) === false) warnBuiltin(address.name);
  const findings = [
    ...members.findings,
    ...closureFindings,
    ...inventoryFindings(catalog, direct, controlledRequired, members.fields, file),
  ];
  return {
    direct,
    required: controlledRequired,
    findings,
    linkage: profileHasErrors(findings) === false ? "complete" : "incomplete",
  };
};
