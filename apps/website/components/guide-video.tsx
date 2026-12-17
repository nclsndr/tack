/**
 * The terminal recording of a guide: the real `tack` running the guide's steps on a throwaway
 * machine, in `<TerminalVideo>`'s frame, started by the reader.
 *
 * The videos are not in the repository. A build shows them only when `TACK_MEDIA_URL` names where
 * the media is served (see `media.ts`): a guide's recording is `guides/<name>.av1.mp4`, `.h264.mp4`
 * and `-poster.webp` under it. Without it, the page shows no recording.
 */
import { mediaUrl, recordingFiles } from "./media.ts";
import { siteOrigin } from "./site.ts";
import { TerminalVideo } from "./terminal-video.tsx";

type GuideVideoProps = {
  /** The guide's file name, which names its recording. */
  readonly name: string;
  /** What the recording shows, for the window bar and assistive technology. */
  readonly title: string;
};

/** A guide's recording in a terminal frame, or nothing when the build serves no recordings. */
export function GuideVideo({ name, title }: GuideVideoProps) {
  const files = recordingFiles(mediaUrl, "guides", name);
  if (files === undefined) return null;
  // The Markdown twin's links are absolute, so they still lead somewhere without the page's address.
  // They name the H.264 file, which every player opens.
  if (import.meta.env.SSG_MD === true)
    return (
      <>{`\n[Watch the recording: ${title}](${files.h264.src.startsWith("/") ? siteOrigin : ""}${files.h264.src})\n`}</>
    );
  // The docs preset of the recording kit: 1600x1200, shown about 800px wide.
  return (
    <TerminalVideo
      files={files}
      title={title}
      label={title}
      width={1600}
      height={1200}
      play="on-demand"
    />
  );
}
