import { readBundleArchive } from "../../features/profiles/bundle-read.ts";
import { runBundleExport } from "../../features/profiles/bundle-export.ts";
import { runBundleApply } from "../../features/profiles/bundle-apply.ts";
import { runProfileAdopt, runProfileSaveSelection } from "../../features/profiles/profile-copy.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import { selectTargets } from "../../features/projects/project.ts";
import { runProfileApply } from "../../features/profiles/profile-apply.ts";
import { cwdOrCurrent, implement } from "./route.ts";
import { Effect } from "effect";
import { readExtensionNeeds } from "../../features/extensions/extensions.ts";
import {
  profileApplyOutcome,
  profileListOutcome,
  toJson,
  withExtensionNeeds,
} from "../envelope/outcomes.ts";
import { disableProfileLayer, enableProfileLayer } from "../../features/profiles/profile-layer.ts";
import { withCommandWriter } from "../../features/writer/recovered-writer.ts";
import { listProfiles } from "../../features/profiles/profile-list.ts";
import { profileListView } from "../human/inspection-lists.ts";
import {
  profileAdopt,
  profileApply,
  profileApplyBundle,
  profileDisable,
  profileEnable,
  profileExport,
  profileInspectBundle,
  profileList,
  profileSave,
} from "../commands/profiles.ts";
import { renderBundleExport, renderBundleInspection } from "../human/profile-bundle.ts";
import { renderProfileAdopt, renderProfileSave } from "../human/profile-copy.ts";
import { profileLayerView } from "../human/profile-layer.ts";
import { renderProfileApply } from "../human/profile.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { bundleSourceLabel } from "../../domain/bundles/bundle-registration.ts";
import type { ResourceAddress } from "../../domain/sources/catalog-schema.ts";

/** The kinds a bundle's members have, by the label its sources take once it is applied. */
const bundleKinds = ({ plan }: Parameters<typeof profileApplyOutcome>[0]) =>
  plan.kind === "profile-apply" || plan.bundle === undefined
    ? []
    : membersOf(plan, plan.bundle.identity);

const membersOf = (
  plan: {
    readonly direct: ReadonlyArray<ResourceAddress>;
    readonly required: ReadonlyArray<ResourceAddress>;
    readonly sources: ReadonlyArray<{
      readonly sourceKey: string;
      readonly registrationId: string;
    }>;
  },
  identity: string,
) =>
  [...plan.direct, ...plan.required].flatMap((member) =>
    plan.sources
      .filter((source) => source.registrationId === member.sourceRegistrationId)
      .map(({ sourceKey }) => ({
        source: bundleSourceLabel({ identity, sourceKey }),
        kind: member.kind,
      })),
  );

/**
 * Presents a profile application with the extensions its sources need while they are off, the
 * sources a bundle brings included, which a preview has not registered yet. A refused application
 * warns of nothing.
 */
const withNeeds =
  (options: StateOptions) => (execution: Parameters<typeof profileApplyOutcome>[0]) =>
    Effect.gen(function* () {
      const outcome = profileApplyOutcome(execution);
      if (outcome.classification === "domain") return outcome;
      return withExtensionNeeds(
        outcome,
        yield* readExtensionNeeds(options, bundleKinds(execution)),
      );
    });

/** Listing, enabling, authoring, copying, inspecting and applying profiles. */
export const profileCommands = [
  implement(profileList, {
    view: profileListView,
    run: (_, { stateOptions, outcome }) =>
      listProfiles(stateOptions).pipe(Effect.map((list) => profileListOutcome(outcome, list))),
  }),
  implement(profileEnable, {
    view: profileLayerView,
    run: (invocation, { stateOptions, outcome }) =>
      Effect.gen(function* () {
        const change = yield* withCommandWriter(stateOptions, (writer, snapshot) =>
          enableProfileLayer(writer, snapshot, invocation),
        );
        return withExtensionNeeds(outcome.applied(change), yield* readExtensionNeeds(stateOptions));
      }),
  }),
  implement(profileDisable, {
    view: profileLayerView,
    run: (invocation, { stateOptions, outcome }) =>
      withCommandWriter(stateOptions, (writer, snapshot) =>
        disableProfileLayer(writer, snapshot, invocation).pipe(Effect.map(outcome.applied)),
      ),
  }),
  implement(profileApply, {
    view: renderProfileApply,
    run: (invocation, { stateOptions: options }) =>
      Effect.gen(function* () {
        const { targetHome, ...request } = invocation;
        return yield* runProfileApply(options, {
          ...request,
          cwd: yield* cwdOrCurrent(undefined),
          ...(targetHome === undefined ? {} : { targetHome }),
        });
      }).pipe(Effect.flatMap(withNeeds(options))),
  }),
  implement(profileSave, {
    view: renderProfileSave,
    run: (invocation, { stateOptions: options }) =>
      Effect.gen(function* () {
        let projectName = invocation.projectName;
        if (invocation.input !== "user" && projectName === undefined) {
          const snapshot = yield* readInvocationSnapshot(options);
          const selection = yield* selectTargets(snapshot.state, options, {
            cwd: yield* cwdOrCurrent(undefined),
            selector: { _tag: "bare" },
          });
          projectName = selection.containingRoot?.projectName;
        }
        const result = yield* runProfileSaveSelection(options, {
          ...invocation,
          input: {
            user: invocation.input !== "project",
            ...(invocation.input === "user" || projectName === undefined ? {} : { projectName }),
          },
        });
        return {
          classification:
            result.plan.findings.length > 0 ? ("domain" as const) : ("success" as const),
          diagnostics: [],
          plan: toJson(result.plan),
          ...(result.saved ? { applied: toJson({ saved: true }) } : {}),
        };
      }),
  }),
  implement(profileAdopt, {
    view: renderProfileAdopt,
    run: (invocation, { stateOptions: options }) =>
      Effect.gen(function* () {
        const result = yield* runProfileAdopt(options, {
          ...invocation,
          cwd: yield* cwdOrCurrent(undefined),
        });
        const refused = result.plan.findings.length > 0;
        return withExtensionNeeds(
          {
            classification: refused
              ? "domain"
              : result.plan.blockers.length > 0
                ? "partial"
                : "success",
            diagnostics: [],
            plan: toJson(result.plan),
            ...(result.adopted ? { applied: toJson({ adopted: true }) } : {}),
          },
          refused ? [] : yield* readExtensionNeeds(options),
        );
      }),
  }),
  implement(profileExport, {
    view: renderBundleExport,
    run: (invocation, { stateOptions: options }) =>
      runBundleExport(options, invocation).pipe(
        Effect.map((result) => ({
          classification: result.plan.refused ? ("domain" as const) : ("success" as const),
          diagnostics: [],
          plan: toJson(result.plan),
          ...(result.exported
            ? { applied: toJson({ exported: true, output: result.plan.output }) }
            : {}),
        })),
      ),
  }),
  implement(profileInspectBundle, {
    view: renderBundleInspection,
    stateless: true,
    run: (invocation, { outcome }) =>
      readBundleArchive(invocation.file).pipe(
        Effect.map(({ manifest }) => outcome.result({ file: invocation.file, manifest })),
      ),
  }),
  implement(profileApplyBundle, {
    view: renderProfileApply,
    run: (invocation, { stateOptions: options }) =>
      Effect.gen(function* () {
        return yield* runBundleApply(options, {
          ...invocation,
          cwd: yield* cwdOrCurrent(undefined),
        });
      }).pipe(Effect.flatMap(withNeeds(options))),
  }),
] as const;
