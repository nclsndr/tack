import type { ProfileLayer } from "../../domain/choices/profile-layer-schema.ts";
import { profileLayerIdentity } from "../../domain/choices/profile-layer-schema.ts";
import { destinationText, fixedSelectionReason, type EditState } from "./edit.ts";
import type { ExplorerKey } from "./model.ts";

/** A profile the edited user or project selection can turn on or off. */
export type ExplorerProfile = {
  /** The profile as `source/name`. */
  readonly label: string;
  readonly layer: ProfileLayer;
  /** The `SOURCE:PROFILE` that `profile enable` takes; absent when no unique label names it. */
  readonly reference?: string;
  /** Whether the saved state holds it as a layer. */
  readonly enabled: boolean;
};

/** The open profile menu of a user or project selection. */
export type ProfileMenu = { readonly cursor: number };

const changeKey = (profile: ExplorerProfile) => `profile:${profileLayerIdentity(profile.layer)}`;

/** The profiles of a selection this window can edit; none for any other destination. */
const profilesOf = (edit: EditState): ReadonlyArray<ExplorerProfile> => edit.profiles ?? [];

/**
 * The menu's lines: each profile as it is saved, with its staged change, scrolled so the cursor
 * stays in the window.
 */
export const profileMenuLines = (
  edit: EditState,
  menu: ProfileMenu,
  height: number,
): ReadonlyArray<string> => {
  const profiles = profilesOf(edit);
  const width = Math.max(0, ...profiles.map(({ label }) => label.length));
  const size = Math.max(1, height - 4);
  const start = Math.max(0, Math.min(menu.cursor - Math.floor(size / 2), profiles.length - size));
  return [
    `Profiles of ${destinationText(edit.namespace)}`,
    "",
    ...profiles.slice(start, start + size).map((profile, index) => {
      const staged = edit.pending.has(changeKey(profile))
        ? ` → ${profile.enabled ? "off" : "on"}`
        : "";
      return `${start + index === menu.cursor ? "›" : " "} ${profile.enabled ? "● on " : "○ off"}  ${
        staged === "" ? profile.label : `${profile.label.padEnd(width)} ${staged}`
      }`;
    }),
    "",
    "↑↓ choose  Enter or space turn on or off  Esc back (c reviews)",
  ];
};

/** Opens the profile menu, or says why this destination has none to turn on or off. */
export const openProfileMenu = (edit: EditState): EditState =>
  edit.fixedBy !== undefined
    ? { ...edit, notice: fixedSelectionReason(edit.fixedBy) }
    : profilesOf(edit).length === 0
      ? { ...edit, notice: "No declared profile can be turned on here." }
      : { ...edit, notice: undefined, profileMenu: { cursor: 0 } };

/** Stages the other state of one profile, or drops the change that staged it. */
const toggled = (edit: EditState, profile: ExplorerProfile): EditState => {
  const pending = new Map(edit.pending);
  if (pending.delete(changeKey(profile))) return { ...edit, notice: undefined, pending };
  if (profile.enabled === false && profile.reference === undefined)
    return {
      ...edit,
      notice: `No unique source name names ${profile.label}. Give clashing sources distinct names first.`,
    };
  pending.set(changeKey(profile), {
    kind: "layer",
    layer: profile.layer,
    label: profile.label,
    reference:
      profile.reference ?? `${profile.layer.sourceRegistrationId}:${profile.layer.profileName}`,
    enabled: profile.enabled === false,
  });
  return { ...edit, notice: undefined, pending };
};

/** Handles one key while the profile menu is open. */
export const stepProfileMenu = (
  edit: EditState,
  menu: ProfileMenu,
  key: ExplorerKey,
): EditState => {
  const profiles = profilesOf(edit);
  if (key.name === "escape" || key.input === "q" || key.input === "p") {
    const { profileMenu: _menu, ...closed } = edit;
    return { ...closed, notice: undefined };
  }
  const profile = profiles[menu.cursor];
  if (profile !== undefined && (key.name === "return" || key.name === "space" || key.input === " "))
    return toggled(edit, profile);
  const delta =
    key.name === "up" || key.input === "k" ? -1 : key.name === "down" || key.input === "j" ? 1 : 0;
  return {
    ...edit,
    notice: undefined,
    profileMenu: { cursor: Math.max(0, Math.min(profiles.length - 1, menu.cursor + delta)) },
  };
};
