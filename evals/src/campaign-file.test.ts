import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadCampaign } from "./campaign-file.ts";
import { digest } from "./plan.ts";

const withCampaign = async (campaign: (directory: string) => unknown) => {
  const directory = await mkdtemp(join(tmpdir(), "tack-eval-campaign-file-"));
  await mkdir(join(directory, "overrides"));
  await writeFile(join(directory, "overrides/prompt.md"), "Set up {{cwd}}.");
  const path = join(directory, "campaign.json");
  await writeFile(path, JSON.stringify(campaign(directory)));
  return { directory, path };
};

it("inlines each arm's prompt file, resolved against the campaign's folder", async () => {
  const { directory, path } = await withCampaign(() => ({
    seed: 1,
    arms: [
      { id: "baseline" },
      {
        id: "short",
        prompt: { file: "overrides/prompt.md" },
      },
      { id: "harness", prompt: { harness: "getting-started" } },
    ],
  }));

  expect(await loadCampaign(path)).toEqual({
    seed: 1,
    arms: [
      { id: "baseline" },
      {
        id: "short",
        prompt: {
          text: "Set up {{cwd}}.",
          source: `file:${join(directory, "overrides/prompt.md")}`,
        },
      },
      { id: "harness", prompt: { harness: "getting-started" } },
    ],
  });
});

it.each([
  ["a campaign without arms", { seed: 1 }],
  ["a campaign that is not an object", [1]],
  ["an arm that is not an object", { arms: ["baseline"] }],
])("leaves %s for the planner to judge", async (_case, campaign) => {
  const { path } = await withCampaign(() => campaign);

  expect(await loadCampaign(path)).toEqual(campaign);
});

it("refuses an override that names both a file and its text", async () => {
  const { path } = await withCampaign(() => ({
    arms: [{ id: "a", prompt: { file: "overrides/prompt.md", text: "x" } }],
  }));

  await expect(loadCampaign(path)).rejects.toThrow("names one file path, or gives its text");
});

it("binds an arm's profile bundle to the SHA-256 of its bytes, at its absolute path", async () => {
  const { directory, path } = await withCampaign(() => ({
    arms: [{ id: "profile", profileBundle: { file: "overrides/arm.tar.gz" } }],
  }));
  const bytes = Buffer.from([0x1f, 0x8b, 0xff, 0x00]);
  await writeFile(join(directory, "overrides/arm.tar.gz"), bytes);

  expect(await loadCampaign(path)).toEqual({
    arms: [
      {
        id: "profile",
        profileBundle: {
          path: join(directory, "overrides/arm.tar.gz"),
          sha256: createHash("sha256").update(bytes).digest("hex"),
        },
      },
    ],
  });
});

it.each([
  ["no file", { path: "arm.tar.gz" }],
  ["more than its file", { file: "overrides/prompt.md", sha256: "x" }],
])("refuses a profile bundle that names %s", async (_case, profileBundle) => {
  const { path } = await withCampaign(() => ({ arms: [{ id: "a", profileBundle }] }));

  await expect(loadCampaign(path)).rejects.toThrow("A profile bundle names one file path");
});

const withBuiltins = async (builtins: unknown) => {
  const campaign = await withCampaign(() => ({ arms: [{ id: "edited", builtins }] }));
  const copy = join(campaign.directory, "arm/0.1.0+dev");
  await mkdir(join(copy, "skills/use-tack"), { recursive: true });
  await writeFile(join(copy, "tack.yaml"), "version: 1\n");
  await writeFile(join(copy, "skills/use-tack/SKILL.md"), "Edited.");
  return { ...campaign, copy };
};

it("binds an arm's built-ins folder to the SHA-256 of every file's path and bytes", async () => {
  const { path, copy } = await withBuiltins({ folder: "arm/0.1.0+dev" });
  const bound = (skill: string) => ({
    arms: [
      {
        id: "edited",
        builtins: {
          path: copy,
          sha256: digest(
            JSON.stringify([
              { path: "skills/use-tack/SKILL.md", sha256: digest(skill) },
              { path: "tack.yaml", sha256: digest("version: 1\n") },
            ]),
          ),
        },
      },
    ],
  });

  expect(await loadCampaign(path)).toEqual(bound("Edited."));
  await writeFile(join(copy, "skills/use-tack/SKILL.md"), "Edited again.");
  expect(await loadCampaign(path)).toEqual(bound("Edited again."));
});

it.each([
  ["no folder", { path: "arm" }, "Built-ins name one folder path"],
  ["more than its folder", { folder: "arm/0.1.0+dev", sha256: "x" }, "name one folder path"],
  ["a folder of several versions' copies", { folder: "arm" }, "holds no tack.yaml"],
])("refuses built-ins that name %s", async (_case, builtins, message) => {
  const { path } = await withBuiltins(builtins);

  await expect(loadCampaign(path)).rejects.toThrow(message);
});

it("refuses built-ins that hold a link", async () => {
  const { path, copy } = await withBuiltins({ folder: "arm/0.1.0+dev" });
  await symlink("/etc/hosts", join(copy, "skills/linked.md"));

  await expect(loadCampaign(path)).rejects.toThrow("regular files: skills/linked.md");
});
