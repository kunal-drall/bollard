import type { AnchorHTMLAttributes } from "react";
import Link from "fumadocs-core/link";
import { appUrl, siteUrl } from "@/components/brand/links";

/**
 * Links inside MDX. Write app links as `/app/<path>` and landing links as `/about`.
 * They resolve with the shared link helpers (app.bollard.credit in production, /app locally)
 * and load as full pages, so the app never inherits the docs stylesheet.
 */
export function DocLink({ href = "#", ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  if (href === "/app" || href.startsWith("/app/")) {
    return <a href={appUrl(href.slice("/app".length) || "/")} {...props} />;
  }
  if (href === "/about" || href.startsWith("/about/") || href.startsWith("/about#")) {
    return <a href={siteUrl(href)} {...props} />;
  }
  return <Link href={href} {...props} />;
}
