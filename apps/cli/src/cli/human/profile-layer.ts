import { Match } from "effect";
import { resourceKinds } from "../../domain/resources/kinds.ts";
import type { LayerMember } from "../../features/profiles/profile-layer.ts";
import { commandLine } from "../envelope/command-line.ts";
import { mutationView } from "./mutation-views.ts";
import { cell, paragraph, table } from "./text.ts";
import { addressText, namespaceText, plural, profileText } from "./view.ts";
import { selectorFlags } from "@tackup/definitions";

const keptBy: { readonly [K in NonNullable<LayerMember["by"]>]: string } = {
  attachment: "attached by you",
  default: "selected by default",
  dependency: "required by another resource",
  include: "included by you",
  profile: "brought by another profile",
};

const outcomeMark: { readonly [K in LayerMember["outcome"]]: string } = {
  added: "+",
  blocked: "!",
  "built-in": "○",
  collides: "!",
  "by-reference": "·",
  "extension-off": "·",
  excluded: "○",
  kept: "·",
  "needs-project": "!",
  removed: "−",
  superseded: "○",
};

const outcomeText = (
  { address, outcome, by }: LayerMember,
  enabled: boolean,
  profile: string,
): string => {
  const why = by === undefined ? "" : keptBy[by];
  return Match.value(outcome).pipe(
    Match.when("added", () => `from ${profile}`),
    Match.when("removed", () => "leaves the selection"),
    Match.when("kept", () => (enabled ? `from ${profile} (already ${why})` : `stays: ${why}`)),
    Match.when("excluded", () => "kept out by your exclude"),
    Match.when("superseded", () => "kept out by your include of the same name"),
    Match.when("collides", () => "collides with another resource of its name"),
    Match.when("built-in", () => "Tack delivers its built-in skill of this name"),
    Match.when("blocked", () => "blocked by a required dependency"),
    Match.when("needs-project", () => "needs a project, so a user profile skips it"),
    Match.when("by-reference", () => "runs by reference, whatever is enabled"),
    Match.when(
      "extension-off",
      () => `unused while the ${resourceKinds[address.kind].owner} extension is off`,
    ),
    Match.exhaustive,
  );
};

/** `tack profile enable` and `disable`: what the profile does to each member, and your own picks. */
export const profileLayerView = mutationView<"profile-enable" | "profile-disable">(
  (change, style) => {
    const profile = profileText(change, style);
    const where = namespaceText(change.namespace, "prose");
    const flags = selectorFlags(change.namespace);
    const { picks, redundantPicks } = change;
    return {
      scope: namespaceText(change.namespace, "label"),
      confirmation: change.enabled
        ? change.changed
          ? `Enabled profile ${profile} for ${where}.`
          : `Profile ${profile} is already enabled for ${where}; nothing changed.`
        : change.changed
          ? `Disabled profile ${profile} for ${where}.`
          : `Profile ${profile} is not enabled for ${where}; nothing changed.`,
      body: [
        table(
          change.members.map((member) => [
            cell(outcomeMark[member.outcome]),
            cell(addressText(member.address, style)),
            cell(outcomeText(member, change.enabled, profile), style.dim),
          ]),
          { width: style.width },
        ),
        ...(change.collisions ?? []).map((addresses) =>
          paragraph(
            `${addresses[0].kind} ${addresses[0].name} is needed by ${addresses.map((address) => style.source(address.sourceRegistrationId)).join(", ")}: sync links none of them until an exclude or an include leaves one.`,
            { width: style.width, paint: style.yellow },
          ),
        ),
        paragraph(
          `Your picks are unchanged: ${plural(picks.include, "include")}, ${plural(picks.exclude, "exclude")}.`,
          { width: style.width },
        ),
        redundantPicks.length === 0
          ? []
          : paragraph(
              `${plural(redundantPicks.length, "of your includes equals", "of your includes equal")} a member: redundant while the profile is on, and each keeps its member after you turn it off.`,
              { width: style.width },
            ),
      ],
      hints: [
        ...redundantPicks.map((address) =>
          commandLine(
            "pick-remove",
            `${style.source(address.sourceRegistrationId)}:${address.name}`,
            "--kind",
            address.kind,
            ...flags,
          ),
        ),
        ...(change.changed ? [commandLine("sync", ...flags)] : []),
      ],
    };
  },
);
