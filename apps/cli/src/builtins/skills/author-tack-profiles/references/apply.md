# Apply a profile from registered sources

The mechanics behind `tack profile apply`: what to verify before it, what each target needs, and what application retains. The `author-tack-profiles` skill gives the commands.

## Before application

For source-based use, required external sources must already be available and registered. Check does not fetch or register them. A content bundle supplies retained source projections and registers them locally before delivery, without original source access.

Before application, verify an isolated context and every resolved destination, or list every root sharing the intent. Scratch HOME/state paths alone do not prove isolation. Existing selection includes explicit picks/exclusions, enabled profiles, docs settings, mounts, owed removals and empty/incomplete prior applies; computed defaults and the links they made do not count. Force replaces that intent only and never bypasses isolation or foreign-content protection.

## Apply to a project

Preview `tack profile apply SOURCE:PROFILE --project PROJECT --target-root /absolute/project`. Repeat `--target-root` for every registered root of that project. After reviewing the physical destinations, direct/required members, per-kind roles and additions/removals, repeat with `--apply`. A fresh target with only computed defaults needs no force, and neither do the links they made. Existing picks, exclusions, enabled profiles, docs settings, mounts, owed removals, target recovery or a retained empty/incomplete apply require explicit `--force`. Foreign/changed entries stay protected and incomplete delivery remains visible.

## Apply for the user

For user application, use `tack profile apply SOURCE:PROFILE --user --target-home /isolated/home` with matching HOME and an explicit state directory inside that home. Verify adapter parents resolve inside every authorized root. A different HOME that reuses ordinary state, a parent link reaching outside the target, or a partial root list refuses even with force. Project application leaves user paths and other projects alone; ambient user instructions and release skills remain outside profile control. Context stays inspectable.

## What application retains

Apply retains exact local identities, including empty and incomplete inventories. `tack sync` and recovery use that inventory without adding new defaults or following later manifest edits. A changed required closure reports `profile-inventory-unresolved` and needs explicit reapply. Reapply still requires force when intent exists. Ordinary pick and explore edits in a fixed context refuse with `profile-fixed-context`; choose a separate daily-selection context. Inspect status and doctor for intended inventory and incomplete delivery. A member an enabled agent cannot take, such as a command for Claude Code, is skipped for that agent and still reaches every agent that takes it: apply lists it under `Skipped for AGENT` with the reason and its plan's `delivery.skipped`, apply and sync stay successful, and doctor's profiles check passes with a note. With no enabled adapter, delivery is incomplete: sync and status report `profile-delivery-incomplete` and doctor's profiles check fails.

Saves serialize updates to a source. A concurrent save or an intervening file edit produces `profile-save-conflict`; reload before retrying. Temporary staging files are removed on refusal.

## Leave a fixed context

Apply is one-way: `--force` erases the picks, docs settings and enabled profiles it replaces, and no command brings them back. A fixed context ends in three ways: `tack project remove PROJECT` (then register the project again), `tack source remove SOURCE` of the source that declares the profile, or `tack state reset`. Each previews first. For a set to turn on and off, use `tack profile enable` in a context that keeps its own selection.

## Edit a profile in the terminal explorer

The terminal explorer is for people; agents use `tack catalog --details`. In `tack explore`, press `d` and choose a profile or a new profile under Profiles. Profile mode lists opt-in and incompatible resources too, and rows show `● member`, `● required` or `○ not a member`. A project the profile is applied to opens read-only and says `fixed by SOURCE/PROFILE`. `i` toggles a positive member, `x` removes one, and `c` reviews direct and required inventory before save. Destination changes require save, discard or cancel when edits are pending. Profile save writes only its file and declaration.

In `tack explore`, the in-window save flow reviews/adjusts members before source/name choice, then shows the authoring diff before final save.
