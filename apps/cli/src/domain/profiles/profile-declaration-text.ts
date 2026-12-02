import { Yaml } from "../runtime-neutral.ts";
import { Result, Schema } from "effect";
import { deepStrictEqual } from "../identity/portable.ts";
import { isMap, isScalar, isSeq, parseDocument, stringify } from "yaml";
import type { ProfileDeclaration } from "./profile-schema.ts";
import { applyDeclarationTextEdit, type DeclarationTextEdit } from "../sources/declaration-text.ts";
import { DeclarationSchema } from "../sources/source-schema.ts";

const unsafeEdit = {
  error:
    "Cannot safely edit this source declaration. Repair its YAML and check the source before saving.",
} as const;

/** Edits YAML node ranges, preserving unrelated authored bytes and validating the complete result. */
export const declareProfileText = (
  text: string,
  declarations: ReadonlyArray<ProfileDeclaration>,
):
  | { readonly text: string; readonly error?: never }
  | { readonly error: string; readonly text?: never } => {
  try {
    const decode = Schema.decodeUnknownSync(DeclarationSchema, { onExcessProperty: "error" });
    const parsedBefore = Yaml.read(text);
    if (Result.isFailure(parsedBefore)) return unsafeEdit;
    const before = decode(parsedBefore.success);
    const document = parseDocument(text);
    if (
      document.errors.length > 0 ||
      isMap(document.contents) === false ||
      document.contents.flow === true
    )
      return { error: "Use a block mapping for tack.yaml before declaring a profile." };
    const newline = text.includes("\r\n") === true ? "\r\n" : "\n";
    const existing = document.get("profiles", true);
    const key = document.contents.items.find(
      (pair) => isScalar(pair.key) === true && pair.key.value === "profiles",
    )?.key;
    if (
      existing !== undefined &&
      (isSeq(existing) === false ||
        existing.range === undefined ||
        existing.range === null ||
        isScalar(key) === false ||
        key.range === undefined)
    )
      return { error: "Use an explicit profiles list before declaring a profile." };
    const sequence = isSeq(existing) === true ? existing.clone() : document.createNode([]);
    sequence.flow = false;
    sequence.items = declarations.map(
      (profileDeclaration) =>
        (isSeq(existing) === true ? existing.items : []).find(
          (item) =>
            isMap(item) === true &&
            item.get("name") === profileDeclaration.name &&
            item.get("path") === profileDeclaration.path,
        ) ?? document.createNode(profileDeclaration),
    );
    const section = stringify({ profiles: sequence }).replaceAll("\n", newline);
    const profilesEdit: DeclarationTextEdit =
      isSeq(existing) === true &&
      existing.range !== undefined &&
      existing.range !== null &&
      isScalar(key) === true &&
      key.range !== undefined
        ? { start: key.range[0], end: existing.range[2], text: section }
        : {
            start: text.length,
            end: text.length,
            text: `${text.endsWith(newline) === true ? newline : newline + newline}${section}`,
          };
    const edited = applyDeclarationTextEdit(text, profilesEdit);
    const parsedAfter = Yaml.read(edited);
    if (Result.isFailure(parsedAfter)) return unsafeEdit;
    const after = decode(parsedAfter.success);
    if (deepStrictEqual(after, { ...before, profiles: declarations }) === false)
      return {
        error:
          "Declaring the profile would change unrelated declaration values. Review tack.yaml before saving.",
      };
    return { text: edited };
  } catch {
    return unsafeEdit;
  }
};
