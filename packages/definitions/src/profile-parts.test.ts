import { expect, it } from "vitest";
import { profileParts } from "./profile-parts.ts";

const sourceRegistrationId = "00000000-0000-4000-8000-000000000001";
const docs = (name: string) => ({ sourceRegistrationId, name });

it.each([
  [undefined, false],
  [{ attachments: [] }, false],
  [{ attachments: [docs("guide")] }, true],
  [{ attachments: [], destination: "wiki" }, true],
])("finds settings of its own in the docs slice %j: %s", (slice, held) => {
  expect(profileParts.docs.settings?.held(slice)).toBe(held);
});
