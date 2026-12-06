import { describe, expect, it } from "vitest";
import { recordingFiles } from "./media.ts";

describe("a recording's files", () => {
  it("are absent when the build has no media address, so the page keeps its figures", () => {
    expect(recordingFiles("", "features", "preview-first")).toBeUndefined();
  });

  it.each([
    "https://media.example.com",
    "https://media.example.com/",
    "https://media.example.com//",
  ])("sit in the folder under %s, webm then mp4 then the poster", (base) => {
    expect(recordingFiles(base, "guides", "add-a-source")).toEqual({
      webm: "https://media.example.com/guides/add-a-source.webm",
      mp4: "https://media.example.com/guides/add-a-source.mp4",
      poster: "https://media.example.com/guides/add-a-source-poster.png",
    });
  });

  it("keep a site-relative address for files the local build serves", () => {
    expect(recordingFiles("/videos", "features", "projects-explore")?.mp4).toBe(
      "/videos/features/projects-explore.mp4",
    );
  });
});
