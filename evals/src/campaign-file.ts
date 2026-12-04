import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { filesDigest, hashFiles } from "./files.ts";
import { record } from "./plan.ts";

/**
 * Read a campaign file and inline each arm's `{ "file": path }` prompt as `{ text, source }`, so the
 * plan, its confirmation and the trial records carry the exact bytes. An arm's profile bundle and
 * its built-ins folder become `{ path, sha256 }` instead. A relative path resolves against the
 * campaign file's folder. Everything else is left for `planCampaign` to validate.
 */
export async function loadCampaign(path: string): Promise<unknown> {
  const campaign: unknown = JSON.parse(await readFile(path, "utf8"));
  const folder = dirname(resolve(path));
  const inline = async (value: unknown): Promise<unknown> => {
    if (typeof value !== "object" || value === null || "file" in value === false) return value;
    const { file, ...rest } = record(value);
    if (typeof file !== "string" || "text" in rest)
      throw new Error("An override names one file path, or gives its text instead");
    const location = resolve(folder, file);
    return { ...rest, text: await readFile(location, "utf8"), source: `file:${location}` };
  };
  const bindFile = async (value: unknown): Promise<unknown> => {
    const { file, ...rest } = record(value);
    if (typeof file !== "string" || Object.keys(rest).length > 0)
      throw new Error("A profile bundle names one file path");
    const location = resolve(folder, file);
    return {
      path: location,
      sha256: createHash("sha256")
        .update(await readFile(location))
        .digest("hex"),
    };
  };
  const bindFolder = async (value: unknown): Promise<unknown> => {
    const { folder: named, ...rest } = record(value);
    if (typeof named !== "string" || Object.keys(rest).length > 0)
      throw new Error("Built-ins name one folder path");
    const location = resolve(folder, named);
    const declared = await stat(join(location, "tack.yaml")).catch(() => undefined);
    if (declared?.isFile() !== true)
      throw new Error(
        `${location} holds no tack.yaml: name one version's copy, such as <TACK_BUILTINS_DIR>/0.1.0+dev`,
      );
    return { path: location, sha256: filesDigest(await hashFiles(location)) };
  };
  if (typeof campaign !== "object" || campaign === null || Array.isArray(campaign)) return campaign;
  const input = record(campaign);
  if (Array.isArray(input["arms"]) === false) return input;
  return {
    ...input,
    arms: await Promise.all(
      input["arms"].map(async (arm: unknown) => {
        if (typeof arm !== "object" || arm === null) return arm;
        const fields = record(arm);
        return {
          ...fields,
          ...(fields["prompt"] === undefined ? {} : { prompt: await inline(fields["prompt"]) }),
          ...(fields["profileBundle"] === undefined
            ? {}
            : { profileBundle: await bindFile(fields["profileBundle"]) }),
          ...(fields["builtins"] === undefined
            ? {}
            : { builtins: await bindFolder(fields["builtins"]) }),
        };
      }),
    ),
  };
}
