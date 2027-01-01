# @tackup/website

The Tack landing page and public docs, in one [Rspress](https://rspress.rs) 2.1 site, served at
https://tackup.dev. It is a private workspace package: it is deployed, never published to npm.

```sh
bun run website:dev     # local dev server
bun run website:build   # static site in apps/website/dist
```

## Layout

| Path                              | Content                                                                    |
| --------------------------------- | -------------------------------------------------------------------------- |
| `docs/index.tsx`                  | The landing page, a custom TSX route without the docs chrome               |
| `docs/docs/*.mdx`                 | The docs pages                                                             |
| `docs/public/`                    | Static files: illustrations, favicon, `robots.txt` and the `_headers` file |
| `components/landing/`             | Landing sections, copy (`content.ts`), its Markdown twin and the mark      |
| `components/site.ts`              | The site's origin and the canonical address of each page                   |
| `components/llms-txt.ts`          | How `llms.txt` lists the pages, the landing page first                     |
| `components/audience.tsx`         | `<Agent>` and `<Human>`                                                    |
| `components/terminal.tsx`         | `<Terminal>`, a command and its output in a terminal frame                 |
| `components/terminal-video.tsx`   | `<TerminalVideo>`, a terminal recording in the same frame                  |
| `components/media.ts`             | Where the recordings are served, from `TACK_MEDIA_URL`                     |
| `components/guide-video.tsx`      | `<GuideVideo>`, a guide's recording in `<TerminalVideo>`                   |
| `components/command-groups.ts`    | The command reference's pages and the commands each one documents          |
| `components/command-reference.ts` | The parts of each command's section written from the CLI grammar           |
| `styles/tokens.css`               | Brand tokens: the only file to change for a new palette, type or corners   |
| `theme/index.tsx`                 | The alpha bar above every page, and the notice in each Markdown twin       |
| `functions/_middleware.ts`        | The Cloudflare Pages Function for `Accept: text/markdown`                  |

## Writing docs for people and agents

Every build writes `llms.txt`, `llms-full.txt` and a Markdown twin beside each HTML page, such as
`docs/getting-started.md` beside `docs/getting-started.html`. Their links are absolute, on the
site's origin, so they still lead somewhere when an agent keeps the text without its address. The
landing and features pages write their twins in `markdown.ts` beside their copy, with the facts their
figures draw.

- `<Human>` content appears only in the HTML page.
- `<Agent>` content appears only in the Markdown twin and the `llms` files.
- `<Terminal commands={[...]} output="...">` draws a terminal window in HTML and a `text` fence in
  Markdown. Keep multi-line output with leading spaces in an `export const` at the top of the MDX
  file: MDX strips indentation inside JSX attribute expressions.

## The command reference

`docs/reference/commands.mdx` lists every command, and `docs/reference/commands/` holds one page per
command group, with a section per command. Each section's usage, arguments, flags, output, exit codes
and examples come from the CLI grammar, the tree `tack --help` reads, between two markers; the prose
around them is written by hand. After a change to a command or its help, run
`bun run commands:reference` from the repository root. A new command needs a place in
`components/command-groups.ts` and an empty section on its page:

```mdx
## tack source frobnicate

{/* Generated from the CLI grammar: run `bun run commands:reference` after changing tack source frobnicate. */}

{/* End of the generated part. */}
```

`docs-pages.test.ts` fails until every command has exactly one up-to-date section.

## Terminal recordings

The features page and the guides show terminal recordings of the real `tack`, in `<TerminalVideo>`.
The videos are not in the repository: a build shows them only when `TACK_MEDIA_URL` names where they
are served, such as the media bucket's domain. Under it, a recording is `<folder>/<name>.av1.mp4`,
`.h264.mp4` and `-poster.webp`, with `features` and `guides` as the folders. Without `TACK_MEDIA_URL`, the
features page keeps its static figures and the guides show no recording.

`scripts/videos/` holds the features page's tapes, renders them into the ignored
`docs/public/videos/features/` and uploads them; its README shows how. For a local build of those
files, run `TACK_MEDIA_URL=/videos bun run build`.

A recording on the features page plays while at least half of it is in view, loops without sound
and pauses out of view; a click or the window bar's button toggles it. With reduced motion nothing
plays by itself and the controls show. Under 640px its text is too small to read, so the page shows
the static figure instead.

## Illustrations

Only optimised web assets are committed: AVIF and WebP at 768, 1280 and 1916 px for the story
plate, `hero-saddle`. The source PNGs stay outside the repository, and no illustration has baked-in text. The one screenshot, `docs-reader` at 640 and 1280 px, is the real
docs reader serving the Atlas example (`bun run reader:example`).

## Hosting on Cloudflare Pages

The site deploys through a Cloudflare Pages project connected with the Git integration. Each push to
`main` deploys to production. The project builds with `bun install --frozen-lockfile && bun run build`,
with `apps/website` as the root directory and `dist` as the output directory, so Pages also picks up
`functions/`.

The Git integration builds no preview: its preview branch control is set to none. A pull request
from a branch of this repository gets a preview when it carries the label `preview-website`:
`.github/workflows/website-preview.yml` builds the site and deploys `dist` and `functions/` with
`wrangler pages deploy`, which a Git-integrated project accepts once its
[automatic deployments are off](https://developers.cloudflare.com/pages/configuration/git-integration/#disable-automatic-deployments).
`.github/workflows/README.md` describes the workflow.

- `docs/public/_headers` serves `.md` files as `text/markdown` and sets `Vary: Accept`.
- `docs/public/_redirects` sends the addresses of moved pages, and of their Markdown twins, to the
  page that holds their content now; a test checks each target exists.
- `docs/public/.well-known/agent-skills/index.json` lists the `set-up-tack` skill for skill
  installers, such as `npx skills add https://tackup.dev`. The build copies the skill from
  `skills/set-up-tack` at the repository root, the folder `npx skills add nclsndr/tack` reads, and a
  test keeps the index's digest equal to the file's.
- `docs/public/robots.txt` lets every crawler read every page and names the sitemap. Keep
  Cloudflare's managed `robots.txt` and its AI crawler block off for the zone: either one would
  replace or prepend rules that shut agents out.
- `functions/_middleware.ts` answers a request whose `Accept` header names `text/markdown` with the
  page's Markdown twin, so `curl -H 'Accept: text/markdown' https://<site>/docs/getting-started`
  returns Markdown while browsers keep getting HTML.
