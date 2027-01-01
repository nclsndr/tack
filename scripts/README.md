# @tackup/scripts

The scripts that build, gate, release and maintain this repository. They are not part of a published package.

| Folder     | Holds                                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `package`  | The two npm packages: bundles, manifests, licenses and packing                                                                            |
| `gate`     | The package gate, which installs the packages, and the runtime gate, which runs a Tack command through what a user does                   |
| `release`  | What the release workflows decide: whether to release, which commit to tag, the notes, and whether an Experimental build may be published |
| `version`  | The one repository version: the bump, the lockstep check and Experimental versions                                                        |
| `install`  | Installing this checkout as the global `tack`                                                                                             |
| `generate` | Files generated from code                                                                                                                 |
| `guidance` | The drift check for skills and docs                                                                                                       |
| `ci`       | Which CI jobs a pull request needs                                                                                                        |
| `videos`   | The website's terminal recordings: VHS tapes, the throwaway machine they run on, and the upload to the media bucket                       |
| `shared`   | What the folders share                                                                                                                    |

A file named `*.command.ts` is a command, which reads its arguments and environment, calls the modules beside it and reports. It has no logic to test. Every other module can be imported without running anything, and its test sits beside it.

`release` commands run in jobs that install no dependency, so `release`, `version` and `shared` import only Node, Bun and the repository's own dependency-free modules.
