import { Banner, Layout as BaseLayout } from "@rspress/core/theme-original";
import { usePage } from "@rspress/core/runtime";
import type { ComponentProps } from "react";
import { alphaNotice, releasesUrl } from "../components/site.ts";

export * from "@rspress/core/theme-original";

/**
 * The layout of every page, the landing and features pages included: Rspress's own, under a bar that
 * says Tack is in alpha. The bar is one fixed height and has no close button, so the page never
 * shifts. It is dark on the landing and features pages, as they are. A Markdown twin opens with the
 * whole notice instead.
 */
export function Layout(props: ComponentProps<typeof BaseLayout>) {
  const { page } = usePage();
  if (import.meta.env.SSG_MD === true) {
    return (
      <>
        {`> ${alphaNotice}\n\n`}
        <BaseLayout {...props} />
      </>
    );
  }
  return (
    <BaseLayout
      {...props}
      top={
        <Banner
          className={`alpha-bar${page.pageType === "custom" ? " tack-theme-dark" : ""}`}
          customChildren={
            <p>
              Tack is in alpha and changes often. <a href={releasesUrl}>Release notes</a>
            </p>
          }
        />
      }
    />
  );
}
