/**
 * A terminal recording in the site's terminal frame: the real `tack` on a throwaway machine. The
 * video holds the terminal's content only; this frame draws the window around it, as `<Terminal>`
 * does. The files come from the media address of `media.ts`.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { RecordingFiles } from "./media.ts";

type TerminalVideoProps = {
  readonly files: RecordingFiles;
  /** The label in the window bar. */
  readonly title: string;
  /** What happens in the recording, for assistive technology: a video has no text to read. */
  readonly label: string;
  /** The video's size in pixels, which sets the frame's aspect ratio before it loads. */
  readonly width: number;
  readonly height: number;
  /**
   * `loop`: a short silent loop that plays while at least half of it is in view, and pauses out of
   * view. A click or the window bar's button toggles it; with reduced motion nothing plays by
   * itself and the controls show. `on-demand`: a longer walkthrough the reader starts.
   */
  readonly play: "loop" | "on-demand";
  /** A line under the frame, which goes with the video. */
  readonly caption?: ReactNode;
  /**
   * What a screen under 640px shows in place of the video and its caption, whose text would be too
   * small to read there: `null` shows nothing. Omitted, the video shows at every width.
   */
  readonly narrow?: ReactNode;
};

/** Whether the reader asked for less motion. */
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A recording in a terminal frame, with what a narrow screen shows in its place. */
export function TerminalVideo({
  files,
  title,
  label,
  width,
  height,
  play,
  caption,
  narrow,
}: TerminalVideoProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [controls, setControls] = useState(play === "on-demand");

  useEffect(() => {
    const element = video.current;
    if (play === "on-demand" || element === null) return undefined;
    if (prefersReducedMotion() === true) {
      setControls(true);
      return undefined;
    }
    const view = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting === true) === true)
          element.play().catch(() => undefined);
        else element.pause();
      },
      { threshold: 0.5 },
    );
    view.observe(element);
    return () => view.disconnect();
  }, [play]);

  const toggle = () => {
    const element = video.current;
    if (element === null) return;
    if (element.paused === true) element.play().catch(() => undefined);
    else element.pause();
  };

  const frame = (
    <figure className="tack-terminal tack-terminal-video" data-play={play}>
      <figcaption className="tack-terminal-bar">
        <span className="tack-terminal-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span>{title}</span>
        {play === "loop" && controls === false ? (
          <button
            type="button"
            className="tack-terminal-toggle"
            aria-label={playing === true ? "Pause the recording" : "Play the recording"}
            onClick={toggle}
          >
            {playing === true ? "Pause" : "Play"}
          </button>
        ) : null}
      </figcaption>
      <video
        ref={video}
        muted
        loop={play === "loop"}
        playsInline
        preload={play === "loop" ? "metadata" : "none"}
        controls={controls}
        poster={files.poster}
        width={width}
        height={height}
        aria-label={label}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onClick={controls === true ? undefined : toggle}
      >
        <source src={files.av1.src} type={files.av1.type} />
        <source src={files.h264.src} type={files.h264.type} />
      </video>
    </figure>
  );
  return (
    <div className="tack-recording" data-narrow={narrow === undefined ? undefined : ""}>
      <div className="tack-recording-wide">
        {frame}
        {caption}
      </div>
      {narrow === undefined || narrow === null ? null : (
        <div className="tack-recording-narrow">{narrow}</div>
      )}
    </div>
  );
}
