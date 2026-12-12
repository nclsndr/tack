import { expect, it } from "vitest";
import {
  bodyProblems,
  descriptionProblems,
  guidanceBodiesLimit,
  guidanceBodyLimit,
  guidanceProblems,
  guidanceWhenLimit,
  guidanceWhensLimit,
  sourceDescriptionLimit,
  whenProblems,
} from "./source-guidance.ts";

const entry = (when: string, body: string) => ({ when, body });

it.each([
  ["a description", descriptionProblems, sourceDescriptionLimit],
  ["a when line", whenProblems, guidanceWhenLimit],
  ["a body", bodyProblems, guidanceBodyLimit],
] as const)("takes %s up to its limit, and refuses one past it", (_case, problems, limit) => {
  expect(problems("d".repeat(limit))).toEqual([]);
  expect(problems("d".repeat(limit + 1))).toHaveLength(1);
});

it("counts a body in the UTF-8 bytes an agent reads, not in characters", () => {
  // Four bytes each.
  expect(bodyProblems("🙂".repeat(guidanceBodyLimit / 4))).toEqual([]);
  expect(bodyProblems(`${"🙂".repeat(guidanceBodyLimit / 4)}b`)).toHaveLength(1);
});

it("takes the when lines and the bodies of a source up to their limits together, and refuses more", () => {
  const whens = guidanceWhensLimit / 3;
  const bodies = guidanceBodiesLimit / 2;
  const atLimits = [
    entry("w".repeat(whens), "b".repeat(bodies)),
    entry("w".repeat(whens), "b".repeat(bodies)),
    entry("w".repeat(whens), "b"),
  ];
  expect(guidanceProblems(atLimits.slice(0, 2))).toEqual([]);
  expect(guidanceProblems([...atLimits.slice(0, 2), entry("w".repeat(whens), "")])).toEqual([]);
  expect(guidanceProblems(atLimits)).toEqual([
    `The bodies have ${guidanceBodiesLimit + 1} bytes in all (guidance[0]: ${bodies}, guidance[1]: ${bodies}, guidance[2]: 1), over the ${guidanceBodiesLimit} they take together: shorten them.`,
  ]);
  expect(
    guidanceProblems(
      [...atLimits.slice(0, 2), entry("w".repeat(whens + 1), "")].map((one) => ({
        ...one,
        body: "b",
      })),
    ),
  ).toEqual([
    `The when lines have ${guidanceWhensLimit + 1} characters in all (guidance[0]: ${whens}, guidance[1]: ${whens}, guidance[2]: ${whens + 1}), over the ${guidanceWhensLimit} they take together: shorten them.`,
  ]);
});

it("names the size and the limit of a field past it, and what to do", () => {
  expect(descriptionProblems("d".repeat(161))).toEqual([
    "The description has 161 characters, over the 160 a source description takes: keep it to one sentence that names what the source holds.",
  ]);
  expect(whenProblems("w".repeat(121))).toEqual([
    "This when has 121 characters, over the 120 one takes: say in one short line when the guidance applies.",
  ]);
  expect(bodyProblems("b".repeat(1025))).toEqual([
    "This body has 1025 bytes, over the 1024 one takes: keep only what agents need, and move the rest to a skill or a doc of the source.",
  ]);
});
