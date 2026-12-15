# Apply a profile from registered sources

What to verify before `tack profile apply`, what each target needs, and what application retains. The `author-tack-profiles` skill gives the commands.

## Before application

Required external sources must already be registered: check does not fetch or register them. A content bundle instead supplies its own retained sources.

Verify an isolated target and every resolved destination, or list every root that shares the intent; scratch HOME and state paths alone do not prove isolation. Existing intent is explicit picks and exclusions, enabled profiles, docs settings, mounts, owed removals, target recovery and earlier applications, even empty or incomplete ones: it needs `--force`, which replaces it and nothing else. Computed defaults and the links they made need no force. Force never bypasses isolation or foreign-content protection.

## Apply to a project

Preview `tack profile apply SOURCE:PROFILE --project PROJECT --target-root /absolute/project`, with one `--target-root` for every registered root of the project. Review the physical destinations, direct and required members, roles per kind, and additions and removals, then repeat with `--apply`. Foreign or changed entries stay protected, and incomplete delivery stays visible. Project application leaves user paths and other projects alone.

## Apply for the user

Use `tack profile apply SOURCE:PROFILE --user --target-home /isolated/home` with a matching HOME and an explicit state directory inside that home. Verify adapter parents resolve inside every authorized root. A different HOME that reuses ordinary state, a parent link reaching outside the target, or a partial root list refuses even with force. Ambient user instructions and built-in skills stay outside profile control.

## What application retains

Apply retains the exact inventory, empty or incomplete included. `tack sync` and recovery use it without adding new defaults or following later edits of the profile file. A changed required closure reports `profile-inventory-unresolved` and needs an explicit reapply, which needs force while intent exists. `pick` and `explore` edits refuse with `profile-fixed-context`: use a separate target for daily selection. `status` and `doctor` show the intended inventory and incomplete delivery.

A member an enabled agent harness adapter cannot take, such as an agent for Codex or a hook for Cursor, is skipped for that adapter only: apply lists it under `Skipped for ADAPTER`, apply and sync succeed, and doctor's profiles check passes with a note. With no enabled adapter, sync and status report `profile-delivery-incomplete` and doctor's profiles check fails.

## Leave a fixed target

Apply is one-way: `--force` erases the picks, docs settings and enabled profiles it replaces, and no command brings them back. A fixed target ends with `tack project remove PROJECT` (then register the project again), `tack source remove SOURCE` of the source that declares the profile, or `tack state reset`; each previews first. A reset takes out the hooks the profile wrote. The two removals leave them running and list them: first apply, with `--force`, a version of the profile without them. For a set to turn on and off, use `tack profile enable` on a target that keeps its own selection.

## Edit a profile in the terminal explorer

The terminal explorer is for people; agents use `tack catalog --details`. In `tack explore`, press `d` and choose a profile or a new profile under Profiles. Profile mode lists opt-in and incompatible resources too, and rows show `● member`, `● required` or `○ not a member`. A project the profile is applied to opens read-only and says `fixed by SOURCE/PROFILE`. `i` toggles a member, `x` removes one, and `c` reviews direct and required inventory before save, which writes only the profile file and its declaration. Changing destination with pending edits asks to save, discard or cancel.
