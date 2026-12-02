import { Schema } from "effect";
import { DeclarationSchema } from "../sources/source-schema.ts";
import { expect, it } from "vitest";
import { declareProfileText } from "./profile-declaration-text.ts";

it("preserves unrelated declaration bytes and comments while declaring a new profile", () => {
  const text =
    "# team source\r\nversion: 1 # current\r\nname: tools\r\n# skills stay authored\r\nskills: [{path: skills}]\r\n";
  expect(declareProfileText(text, [{ name: "ci", path: "profiles/ci.yaml" }])).toEqual({
    text: "# team source\r\nversion: 1 # current\r\nname: tools\r\n# skills stay authored\r\nskills: [{path: skills}]\r\n\r\nprofiles:\r\n  - name: ci\r\n    path: profiles/ci.yaml\r\n",
  });
});
it("replaces only the profiles section and refuses ambiguous text layouts", () => {
  const declarations = [{ name: "ci", path: "ci.yaml" }];
  expect(
    declareProfileText(
      "version: 1\nname: tools\nprofiles: []\n# untouched\ncommands: []\n",
      declarations,
    ),
  ).toMatchObject({ text: expect.stringContaining("path: ci.yaml\n# untouched\ncommands: []\n") });
  expect(
    declareProfileText("{version: 1, name: tools, commands: []}\n", declarations),
  ).toHaveProperty("error");
});

it.each([
  "version: 1\nname: tools\nprofiles:\n- name: existing\n  path: existing.yaml\nskills: []\n",
  '"version": 1\nname: tools\n"profiles": [{name: existing, path: existing.yaml}]\ncommands: []\n',
  "version: 1\nname: tools\nprofiles:\n- name: existing\n# preserve this author note\n  path: existing.yaml\n# unrelated resource note\nskills: []\n",
])(
  "round-trips non-canonical YAML without dropping declarations or changing unrelated values: %s",
  (input) => {
    const declarations = [
      { name: "existing", path: "existing.yaml" },
      { name: "fresh", path: "profiles/fresh.yaml" },
    ];
    const result = declareProfileText(input, declarations);
    expect(result.error).toBeUndefined();
    const before = Schema.decodeUnknownSync(DeclarationSchema)(Bun.YAML.parse(input));
    expect(Bun.YAML.parse(result.text ?? "")).toEqual({ ...before, profiles: declarations });
    for (const comment of input.match(/#[^\n]*/g) ?? []) expect(result.text).toContain(comment);
  },
);

const ci = [{ name: "ci", path: "profiles/ci.yaml" }];

it("separates the new profiles section from text that does not end with a newline", () => {
  expect(declareProfileText("version: 1\nname: tools", ci)).toEqual({
    text: "version: 1\nname: tools\n\nprofiles:\n  - name: ci\n    path: profiles/ci.yaml\n",
  });
});

it("rewrites a quoted flow profiles key in place as a block list", () => {
  expect(
    declareProfileText(
      '"version": 1\nname: tools\n"profiles": [{name: ci, path: profiles/ci.yaml}]\ncommands: []\n',
      ci,
    ),
  ).toEqual({
    text: '"version": 1\nname: tools\nprofiles:\n  - { name: ci, path: profiles/ci.yaml }\ncommands: []\n',
  });
});

it("leaves the version as written, even an alias of another value", () => {
  expect(declareProfileText("skills: &one 1\nversion: *one\nname: tools\n", ci)).toEqual({
    text: "skills: &one 1\nversion: *one\nname: tools\n\nprofiles:\n  - name: ci\n    path: profiles/ci.yaml\n",
  });
});

it("refuses an edit that would also change a value aliasing the profiles list", () => {
  expect(declareProfileText("version: 1\nname: tools\nprofiles: &p []\nimports: *p\n", ci)).toEqual(
    {
      error:
        "Declaring the profile would change unrelated declaration values. Review tack.yaml before saving.",
    },
  );
});

it("refuses to edit a declaration that is not valid", () => {
  expect(declareProfileText("name: tools\n", ci)).toEqual({
    error:
      "Cannot safely edit this source declaration. Repair its YAML and check the source before saving.",
  });
});

it.each([
  ["that does not parse", "version: [\n"],
  [
    "whose edit drops an anchor another key aliases",
    "version: 1\nprofiles:\n  - name: &shared ci\n    path: ci.yaml\nname: *shared\n",
  ],
])("refuses to edit a declaration %s", (_case, text) => {
  expect(declareProfileText(text, [{ name: "fresh", path: "profiles/fresh.yaml" }])).toEqual({
    error:
      "Cannot safely edit this source declaration. Repair its YAML and check the source before saving.",
  });
});
