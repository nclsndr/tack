/**
 * Where the site's terminal recordings are served. The videos are not in the repository: a build
 * shows them only when `TACK_MEDIA_URL` names the address that serves them, such as the media
 * bucket's own domain, or `/videos` for files rendered into the ignored `docs/public/videos`.
 * Under that address each recording is `<folder>/<name>.webm`, `.mp4` and `-poster.png`, with
 * `features` and `guides` as the folders.
 */

/** The folders under the media address, one per part of the site. */
type MediaFolder = "features" | "guides";

/** The files of one recording, in the order a `<video>` lists its sources. */
export type RecordingFiles = {
  readonly webm: string;
  readonly mp4: string;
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
  return { webm: `${file}.webm`, mp4: `${file}.mp4`, poster: `${file}-poster.png` };
};

/** The media address of this build, from `TACK_MEDIA_URL`; empty when it serves no recordings. */
export const mediaUrl = import.meta.env.TACK_MEDIA_URL ?? "";
