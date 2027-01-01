import { Match, Option, Schema } from "effect";
import type { Namespace } from "../../domain/choices/choice-schema.ts";
import type { RequiredDependencyBlocker } from "../../domain/choices/dependency-resolution.ts";
import { DependencyBlockedSubjectSchema } from "../../features/reconciliation/partial-cause.ts";
import {
  pickReference,
  referenceOfParts,
  renamedEdgeRepair,
} from "../../domain/references/resource-reference.ts";
import { commandLine } from "../envelope/command-line.ts";
import { textWithStateDirectory } from "../envelope/state-directory.ts";
import type { Style } from "./style.ts";
import { selectorFlags } from "@tackup/definitions";

const decodeSubject = Schema.decodeUnknownOption(DependencyBlockedSubjectSchema);

/** What stops one requirement and the step that lifts it. */
const sentence = (
  blocker: RequiredDependencyBlocker,
  namespace: Namespace,
  style: Style,
): string => {
  const { dependency, requester } = blocker;
  const requesterSource = style.source(requester.sourceRegistrationId);
  const lift = Match.value(blocker).pipe(
    Match.tag(
      "required-missing",
      () =>
        `which ${dependency.source} does not provide. Correct the name or the source of the dependency.`,
    ),
    Match.tag(
      "required-quarantined",
      () => `which is quarantined. Run ${commandLine("catalog")} to see why, then fix it.`,
    ),
    Match.tag(
      "required-excluded",
      ({ excluded }) =>
        `which is excluded. Run ${commandLine("pick-include", pickReference(style.source, excluded), ...selectorFlags(namespace))}.`,
    ),
    Match.tag("required-source-undeclared", ({ ownMatch }) =>
      ownMatch === true
        ? `from ${dependency.source}, a label no registered source carries, while ${requesterSource} holds a ${dependency.kind} named ${dependency.name}. ${renamedEdgeRepair(requesterSource, dependency)}`
        : `from a source that ${requesterSource} does not declare. Add ${dependency.source} to depends-on in the tack.yaml of ${requesterSource}.`,
    ),
    Match.tag(
      "required-source-unregistered",
      () => "from a source that is not registered. Run tack source add with its path.",
    ),
    Match.tag("required-source-unhealthy", ({ unhealthySources }) =>
      unhealthySources.length === 1
        ? `from a source Tack cannot read. A registered source is unhealthy, so its label is unknown. Run ${commandLine("source-check", unhealthySources[0])} to see what to fix in it.`
        : `from a source Tack cannot read. Registered sources are unhealthy, so their labels are unknown. Run ${unhealthySources.map((path) => commandLine("source-check", path)).join(" and ")} to see what to fix in them.`,
    ),
    Match.tag(
      "required-ambiguous",
      () =>
        `which several sources named ${dependency.source} provide. Give each source named ${dependency.source} its own name in its tack.yaml.`,
    ),
    Match.exhaustive,
  );
  return `${style.reference(requester)} needs ${referenceOfParts(dependency)}, ${lift}`;
};

/**
 * Why a `dependency-blocked` diagnostic blocks its resources and how to lift it, one sentence per
 * blocker. A subject that does not carry blockers has none.
 */
export const dependencyBlockerSentences = (subject: unknown, style: Style): ReadonlyArray<string> =>
  Option.match(decodeSubject(subject), {
    onNone: () => [],
    onSome: ({ blockers, namespace }) =>
      blockers.map((blocker) =>
        textWithStateDirectory(sentence(blocker, namespace, style), style.stateDirectory),
      ),
  });
