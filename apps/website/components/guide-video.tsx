/**
 * The terminal recording of a guide: the real `tack` running the guide's steps on a throwaway
 * machine. The video holds the terminal's content only; this frame draws the window around it, as
 * `<Terminal>` does.
 *
 * The videos are not in the repository. A build shows them only when `TACK_GUIDE_VIDEOS` names
 * the folder or address that serves `<name>.webm`, `<name>.mp4` and `<name>-poster.png`, such as
 * `/videos/guides` for files copied into the ignored `docs/public/videos/guides`. Without it, the
 * page shows no recording.
 */
import { siteOrigin } from "./site.ts";

type GuideVideoProps = {
  /** The guide's file name, which names its recording. */
  readonly name: string;
  /** What the recording shows, for the window bar and assistive technology. */
  readonly title: string;
};

/** Where the recordings are served, without a trailing slash; empty when the build has none. */
const videosBase = (import.meta.env.TACK_GUIDE_VIDEOS ?? "").replace(/\/+$/u, "");

/** A guide's recording in a terminal frame, or nothing when the build serves no recordings. */
export function GuideVideo({ name, title }: GuideVideoProps) {
  if (videosBase === "") return null;
  const file = `${videosBase}/${name}`;
  // The Markdown twin's links are absolute, so they still lead somewhere without the page's address.
  if (import.meta.env.SSG_MD === true)
    return (
      <>{`\n[Watch the recording: ${title}](${file.startsWith("/") ? siteOrigin : ""}${file}.mp4)\n`}</>
    );
  return (
    <figure className="tack-terminal tack-terminal-video">
      <figcaption className="tack-terminal-bar">
        <span className="tack-terminal-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span>{title}</span>
      </figcaption>
      <video
        controls
        muted
        playsInline
        preload="none"
        poster={`${file}-poster.png`}
        aria-label={title}
      >
        <source src={`${file}.webm`} type="video/webm" />
        <source src={`${file}.mp4`} type="video/mp4" />
      </video>
    </figure>
  );
}
