/**
 * Link helpers that work on both setups:
 * - production: NEXT_PUBLIC_APP_HOST=app.bollard.credit, NEXT_PUBLIC_SITE_HOST=bollard.credit
 * - local / preview: one host, app lives under /app
 */
const APP_HOST = process.env.NEXT_PUBLIC_APP_HOST;
const SITE_HOST = process.env.NEXT_PUBLIC_SITE_HOST;

/** Path for links inside the app (same host). */
export function appPath(path = "/"): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (APP_HOST) return p;
  return p === "/" ? "/app" : `/app${p}`;
}

/** URL for links from the site (landing, docs) into the app. */
export function appUrl(path = "/"): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (APP_HOST) return `https://${APP_HOST}${p === "/" ? "" : p}`;
  return p === "/" ? "/app" : `/app${p}`;
}

/** URL for links from the app to the site (landing, docs). */
export function siteUrl(path = "/"): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (SITE_HOST) return `https://${SITE_HOST}${p}`;
  return p;
}

export const EXPLORER = (sig: string, kind: "tx" | "address" = "tx") =>
  `https://explorer.solana.com/${kind}/${sig}?cluster=devnet`;
