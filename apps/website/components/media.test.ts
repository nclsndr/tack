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
  ])("sit in the folder under %s: AV1, the H.264 fallback, then the poster", (base) => {
    expect(recordingFiles(base, "guides", "add-a-source")).toEqual({
      av1: {
        src: "https://media.example.com/guides/add-a-source.av1.mp4",
        type: 'video/mp4; codecs="av01.0.12M.08"',
      },
      h264: {
        src: "https://media.example.com/guides/add-a-source.h264.mp4",
        type: 'video/mp4; codecs="avc1.640032"',
      },
      poster: "https://media.example.com/guides/add-a-source-poster.webp",
    });
  });

  it("keep a site-relative address for files the local build serves", () => {
    expect(recordingFiles("/videos", "features", "projects-explore")?.h264.src).toBe(
      "/videos/features/projects-explore.h264.mp4",
    );
  });
});
