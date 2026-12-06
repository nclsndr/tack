# Website recordings

The website's terminal recordings are [VHS](https://github.com/charmbracelet/vhs) tapes: each one
types commands into a real zsh, running a real `tack` built from this checkout, on a throwaway
machine. Re-running a tape gives the same video, so a wording or pacing change is a diff to its tape,
then a re-render. The videos are never committed: they are served from a media bucket.

| File                    | What                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `record.sh`             | Builds Tack, then for each recording rebuilds the machine and renders the tape              |
| `theme.tape`            | The settings and colours every tape shares, put in front of each one                        |
| `preview-first.tape`    | Features page, "Under everything": a `tack sync` preview, nothing written, then `--apply`   |
| `projects-explore.tape` | Features page, 02 Projects: pick in `tack explore`, then a new worktree gets the same links |
| `setup-world.sh`        | The throwaway machine: the source `~/agent-setup`, the project `~/code/app`, two agents     |
| `session.zsh`           | The recorded shell: the machine's `HOME`, the site's prompt, captions                       |
| `upload.sh`             | Puts the rendered files in the media bucket                                                 |

## Render

Needs `vhs` (`brew install vhs`, which brings `ffmpeg`) and `tree`. From the repository root:

```sh
scripts/videos/record.sh                   # every recording
scripts/videos/record.sh preview-first     # one
```

VHS records in real time: each recording takes one to two minutes. They land in
`apps/website/docs/public/videos/features/` as `<name>.webm`, `<name>.mp4` and `<name>-poster.png`.
Git ignores that folder. Read a frame at the end of every step before you publish
(`ffmpeg -ss <seconds> -i <name>.mp4 -frames:v 1 frame.png`): no username, machine path or private
name may show.

See them in the site with a local build:

```sh
cd apps/website && TACK_MEDIA_URL=/videos bun run build && bun run preview
```

## Upload

`upload.sh` puts every file of a folder in the media bucket, under the same folder, with its content
type and a one-day cache lifetime. It lists what it would upload until you pass `--apply`:

```sh
scripts/videos/upload.sh features
R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… scripts/videos/upload.sh features --apply
```

The keys are an R2 API token's, limited to Object Read & Write on the media bucket. The site shows
the recordings once its build sets `TACK_MEDIA_URL` to the bucket's domain; without it, the features
page keeps its static figures.
