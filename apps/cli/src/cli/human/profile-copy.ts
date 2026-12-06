import { Option } from "effect";
import type { HumanView } from "./human-view.ts";
import { addressText, headerLines, issueLines, sections } from "./view.ts";

/** Shows the independent copy's input origins and exact authoring diff before save. */
export const renderProfileSave: HumanView<"profile-save"> = (envelope, payloads, style) => {
  if (Option.isNone(payloads.plan)) return undefined;
  const plan = payloads.plan.value;
  return sections(
    headerLines(envelope, undefined, style),
    [
      `Copy daily selection → profile · ${envelope.applied === null ? "preview" : "saved"}`,
      style.path(plan.file),
    ],
    plan.notes,
    plan.members.map(
      (member) => `${addressText(member.address, style)} · ${member.origins.join(", ")}`,
    ),
    [
      ...plan.added.map((address) => `+ ${addressText(address, style)}`),
      ...plan.removed.map((address) => `- ${addressText(address, style)}`),
    ],
    [
      "--- profile before",
      plan.profileBefore || "(new file)",
      "+++ profile after",
      plan.profileAfter,
    ],
    plan.declarationBefore === plan.declarationAfter
      ? ["Declaration unchanged."]
      : [
          "--- tack.yaml before",
          plan.declarationBefore,
          "+++ tack.yaml after",
          plan.declarationAfter,
        ],
    plan.findings.flatMap((finding) => issueLines(finding, 0, style)),
    [
      "Save changes only the source profile/declaration. Daily choices and links remain independent.",
    ],
  );
};
