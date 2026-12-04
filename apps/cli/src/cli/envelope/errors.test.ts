import { describe, expect, it } from "@effect/vitest";
import { ResourceReferenceError } from "../../features/sources/resource-reference.ts";
import { ChoiceUserLinkedError } from "../../features/choices/choice.ts";
import { asHostFailure, outcomeForReferenceErrors } from "./errors.ts";

const notFound = (reference: string) =>
  new ResourceReferenceError({
    code: "resource-not-found",
    message: `No healthy resource matches ${reference}.`,
    candidates: [],
    next: [["tack", "catalog"]],
  });

const address = {
  kind: "skill",
  name: "shared",
  sourceRegistrationId: "00000000-0000-4000-8000-000000000001",
} as const;
const userExclude = ["tack", "pick", "exclude", "tools:shared", "--kind", "skill", "--user"];

describe("outcomeForReferenceErrors", () => {
  it("names each failing reference in order, with the first classification and each fix once", () => {
    expect(
      outcomeForReferenceErrors([
        {
          reference: "shared",
          error: new ChoiceUserLinkedError({
            code: "project-exclude-refused",
            address,
            projectName: "app",
            message: "Project app cannot hide skill shared.",
            next: [userExclude],
          }),
        },
        { reference: "missing", error: notFound("missing") },
        { reference: "absent", error: notFound("absent") },
      ]),
    ).toEqual({
      classification: "invalid-invocation",
      diagnostics: [
        {
          code: "project-exclude-refused",
          details: { subject: { address, projectName: "app", reference: "shared" } },
          message: "Project app cannot hide skill shared.",
          severity: "error",
        },
        {
          code: "resource-not-found",
          details: { candidates: [], subject: { reference: "missing" } },
          message: "No healthy resource matches missing.",
          severity: "error",
        },
        {
          code: "resource-not-found",
          details: { candidates: [], subject: { reference: "absent" } },
          message: "No healthy resource matches absent.",
          severity: "error",
        },
      ],
      next: [userExclude, ["tack", "catalog"]],
    });
  });

  it("gives a failure without details a subject that names its reference, and no next", () => {
    expect(
      outcomeForReferenceErrors([
        { reference: "odd", error: asHostFailure({ _tag: "UnknownFailure", message: "odd" }) },
      ]),
    ).toEqual({
      classification: "internal",
      diagnostics: [
        {
          code: "internal-error",
          details: { subject: { reference: "odd" } },
          message: "An unexpected internal error occurred.",
          severity: "error",
        },
      ],
    });
  });
});
