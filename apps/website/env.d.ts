/** Build flags that Rspress replaces at compile time. */
interface ImportMetaEnv {
  /** True while Rspress renders a page to Markdown (SSG-MD), false in the HTML and the browser. */
  readonly SSG_MD: boolean;
  /**
   * Where the guides' terminal recordings are served, from the build's `TACK_GUIDE_VIDEOS`; empty
   * when the build serves none, and absent outside the site build.
   */
  readonly TACK_GUIDE_VIDEOS?: string;
}
