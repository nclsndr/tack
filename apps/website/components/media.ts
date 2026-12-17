/**
 * Where the site's terminal recordings are served. The videos are not in the repository: a build
 * shows them only when `TACK_MEDIA_URL` names the address that serves them, such as the media
 * bucket's own domain, or `/videos` for files rendered into the ignored `docs/public/videos`.
 * Under that address each recording is `<folder>/<name>.av1.mp4`, `.h264.mp4` and `-poster.webp`,
 * with `features` and `guides` as the folders: `scripts/videos/record.sh` writes those files.
 */

/** The folders under the media address, one per part of the site. */
type MediaFolder = "features" | "guides";

/** One video file of a recording, with the type a `<source>` declares for it. */
type RecordingSource = {
  readonly src: string;
  readonly type: string;
};

/**
 * The `<source>` types of the two encodes. The `codecs` strings let a browser without AV1 skip that
 * file before it downloads anything. They name level 5.0, the level of the largest recording
 * (`wide`, 2160x1320); smaller ones are level 4.0, which every level 5.0 decoder plays.
 */
const sourceTypes = {
  av1: 'video/mp4; codecs="av01.0.12M.08"',
  h264: 'video/mp4; codecs="avc1.640032"',
} as const;

/** The files of one recording: AV1 first, then the H.264 fallback, as a `<video>` lists them. */
export type RecordingFiles = {
  readonly av1: RecordingSource;
  readonly h264: RecordingSource;
  readonly poster: string;
};

/**
 * The files of a recording under a media address.
 *
 * @param base The media address, as the build received it; trailing slashes are ignored.
 * @returns Nothing when the build serves no recordings, so the page keeps its static figures.
 */
export const recordingFiles = (
  base: string,
  folder: MediaFolder,
  name: string,
): RecordingFiles | undefined => {
  const root = base.replace(/\/+$/u, "");
  if (root === "") return undefined;
  const file = `${root}/${folder}/${name}`;
  return {
    av1: { src: `${file}.av1.mp4`, type: sourceTypes.av1 },
    h264: { src: `${file}.h264.mp4`, type: sourceTypes.h264 },
    poster: `${file}-poster.webp`,
  };
};

/** The media address of this build, from `TACK_MEDIA_URL`; empty when it serves no recordings. */
export const mediaUrl = import.meta.env.TACK_MEDIA_URL ?? "";
