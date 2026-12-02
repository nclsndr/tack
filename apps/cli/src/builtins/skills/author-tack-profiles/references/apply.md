# Apply a profile from registered sources

The mechanics behind `tack profile apply`: what to verify before it, what each target needs, and what application retains. The `author-tack-profiles` skill gives the commands.

## Before application

For source-based use, required external sources must already be available and registered. Check does not fetch or register them. A content bundle supplies retained source projections and registers them locally before delivery, without original source access.

Before application, verify an isolated context and every resolved destination, or list every root sharing the intent. Scratch HOME/state paths alone do not prove isolation. Existing selection includes explicit picks/exclusions, owned delivery records and empty/incomplete prior applies; computed defaults alone do not count. Force replaces that intent only and never bypasses isolation or foreign-content protection.

## Apply to a project

Preview `tack profile apply SOURCE:PROFILE --project PROJECT --target-root /absolute/project`. Repeat `--target-root` for every registered root of that project. After reviewing the physical destinations, direct/required members, per-kind roles and additions/removals, repeat with `--apply`. A fresh target with only computed defaults needs no force. Existing picks, exclusions, docs intent, owned deliveries, target recovery or a retained empty/incomplete apply require explicit `--force`. Foreign/changed entries stay protected and incomplete delivery remains visible.

## Apply for the user

For user application, use `tack profile apply SOURCE:PROFILE --user --target-home /isolated/home` with matching HOME and an explicit state directory inside that home. Verify adapter/docs parents resolve inside every authorized root. A different HOME that reuses ordinary state, a parent link reaching outside the target, or a partial root list refuses even with force. Project application leaves user paths and other projects alone; ambient user instructions and release skills remain outside profile control. Docs require a project, context stays inspectable, and scripts remain explicit-run resources.

## What application retains

Apply retains exact local identities, including empty and incomplete inventories. `tack sync` and recovery use that inventory without adding new defaults or following later manifest edits. A changed required closure reports `profile-inventory-unresolved` and needs explicit reapply. Reapply still requires force when intent exists. Ordinary pick, explore and docs edits in a fixed context refuse with `profile-fixed-context`; choose a separate daily-selection context. Inspect status and doctor for intended inventory and incomplete delivery. A member an enabled agent cannot take, such as a command for Claude Code, is skipped for that agent and still reaches every agent that takes it: apply lists it under `Skipped for AGENT` with the reason and its plan's `delivery.skipped`, apply and sync stay successful, and doctor's profiles check passes with a note. With no enabled adapter, or docs in a user profile, delivery is incomplete: sync and status report `profile-delivery-incomplete` and doctor's profiles check fails. Profile docs are the same attachments read by docs list/search/serve and writing-target lookup; ordinary attachment/default mutations remain locked in fixed contexts.

Saves serialize updates to a source. A concurrent save or an intervening file edit produces `profile-save-conflict`; reload before retrying. Temporary staging files are removed on refusal.

## Edit a profile in the terminal explorer

The terminal explorer is for people; agents use `tack catalog --details`. In `tack explore`, press `d` and choose a profile or a new profile under Profiles. Profile mode lists opt-in and incompatible resources too, and rows show `● member`, `● required` or `○ not a member`. A project the profile is applied to opens read-only and says `fixed by SOURCE/PROFILE`. `i` toggles a positive member, `x` removes one, and `c` reviews direct and required inventory before save. Destination changes require save, discard or cancel when edits are pending. Profile save writes only its file and declaration.

In `tack explore`, the in-window save flow reviews/adjusts members before source/name choice, then shows the authoring diff before final save.
