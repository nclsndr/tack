import { expect, it } from "vitest";
import { profileParts } from "./profile-parts.ts";

const sourceRegistrationId = "00000000-0000-4000-8000-000000000001";
const docs = (name: string) => ({ sourceRegistrationId, name });
const project = (attachments: ReadonlyArray<ReturnType<typeof docs>>) => ({
  name: "demo",
  roots: ["/app"],
  slice: { attachments, destination: "wiki" },
  fixed: undefined,
  layered: [],
});

it("adds docs a profile brings to a project's own, each once, and keeps its other settings", () => {
  expect(
    profileParts.docs.merged?.(project([docs("guide")]), [docs("guide"), docs("notes")]),
  ).toEqual({ attachments: [docs("guide"), docs("notes")], destination: "wiki" });
  expect(profileParts.docs.merged?.({ ...project([]), slice: undefined }, [docs("notes")])).toEqual(
    { attachments: [docs("notes")] },
  );
});

it.each([
  [undefined, false],
  [{ attachments: [] }, false],
  [{ attachments: [docs("guide")] }, true],
  [{ attachments: [], destination: "wiki" }, true],
])("finds settings of its own in the docs slice %j: %s", (slice, held) => {
  expect(profileParts.docs.settings?.held(slice)).toBe(held);
});
