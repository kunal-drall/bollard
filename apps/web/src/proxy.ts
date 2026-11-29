import { NextResponse, type NextRequest } from "next/server";

const APP_HOST = process.env.NEXT_PUBLIC_APP_HOST; // e.g. app.bollard.credit
const SITE_HOST = process.env.NEXT_PUBLIC_SITE_HOST; // e.g. bollard.credit

export function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").split(":")[0];
  const url = request.nextUrl;

  // app.bollard.credit/<path>  ->  /app/<path>
  if (APP_HOST && host === APP_HOST) {
    if (url.pathname.startsWith("/app")) {
      const clean = url.clone();
      clean.pathname = url.pathname.replace(/^\/app/, "") || "/";
      return NextResponse.redirect(clean);
    }
    const rewritten = url.clone();
    rewritten.pathname = `/app${url.pathname === "/" ? "" : url.pathname}`;
    return NextResponse.rewrite(rewritten);
  }

  // bollard.credit/  ->  app.bollard.credit
  if (SITE_HOST && (host === SITE_HOST || host === `www.${SITE_HOST}`)) {
    if (url.pathname === "/") return NextResponse.redirect(`https://${APP_HOST ?? `app.${SITE_HOST}`}`, 308);
    if (url.pathname.startsWith("/app")) {
      const target = url.pathname.replace(/^\/app/, "") || "";
      return NextResponse.redirect(`https://${APP_HOST ?? `app.${SITE_HOST}`}${target}${url.search}`, 308);
    }
    return NextResponse.next();
  }

  // Any other host (localhost, *.vercel.app): "/" opens the app.
  if (url.pathname === "/") {
    const to = url.clone();
    to.pathname = "/app";
    return NextResponse.redirect(to);
  }
  return NextResponse.next();
}

// Static files skip the proxy entirely, so they are served as-is on every host. That
// includes /tokens/* (the share-token metadata JSON and images that wallets fetch from
// bollard.credit), listed by prefix as well as covered by the extension rule.
export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icon|apple-icon|opengraph-image|robots.txt|sitemap.xml|brand/|tokens/|.*\\.(?:svg|png|jpg|jpeg|webp|gif|ico|txt|xml|json|woff2?)$).*)"],
};
