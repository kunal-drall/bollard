/**
 * Renders the share-token images that the Metaplex metadata JSON points to:
 *
 *   pnpm --filter @bollard/e2e token-images
 *
 * Writes apps/web/public/tokens/blusdc.png (Senior) and bfusdc.png (Fender), 512x512,
 * from the brand mark (apps/web/src/components/brand/mark.tsx) with a small tranche
 * label, in headless Chrome. Wallets crop token images to a circle, so everything
 * that matters sits inside the inscribed circle.
 *
 *   Senior: the mark in concrete on a rope-blue disc.
 *   Fender: the mark on an ink disc inside a rope-blue ring.
 *
 * `-- --v2` writes the bollard_v2 set to apps/web/public/tokens/v2 instead: the same two
 * designs with the pool's stable under the tranche label (blusdc, bfusdc, blusdg, bfusdg),
 * and the devnet test stable tUSDG (the mark in ink on concrete, labelled TEST USDG).
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const V2 = process.argv.includes("--v2");
const OUT = path.join(ROOT, V2 ? "apps/web/public/tokens/v2" : "apps/web/public/tokens");

// Brand tokens from apps/web/src/app/globals.css (light theme), and the dark-theme rope
// for the rope on ink, where the light-theme rope is too dark to read.
const C = { concrete: "#ededE8", ink: "#0d0e0f", rope: "#1f3bff", ropeOnInk: "#5a71ff" };

/** The rope path, read from the Mark component so the token art never drifts from the logo. */
function ropePath(): string {
  const src = readFileSync(path.join(ROOT, "apps/web/src/components/brand/mark.tsx"), "utf8");
  const m = src.match(/ROPE_PATH = "([^"]+)"/);
  if (!m) throw new Error("ROPE_PATH not found in mark.tsx");
  return m[1]!;
}

interface Variant {
  file: string;
  label: string;
  /** Everything outside the inner disc. */
  ground: string;
  /** Inner disc (the ring is the ground showing around it), or null for a plain disc. */
  disc: string | null;
  rope: string;
  bitts: string;
  text: string;
  /** Second, smaller label line (v2: the pool's stable). */
  sub?: string;
}

const SENIOR = { label: "Senior", ground: C.rope, disc: null, rope: C.concrete, bitts: C.ink, text: C.concrete };
const FENDER = { label: "Fender", ground: C.rope, disc: C.ink, rope: C.ropeOnInk, bitts: C.concrete, text: C.concrete };

const VARIANTS: Variant[] = V2
  ? [
      { file: "blusdc.png", ...SENIOR, sub: "USDC" },
      { file: "bfusdc.png", ...FENDER, sub: "USDC" },
      { file: "blusdg.png", ...SENIOR, sub: "USDG" },
      { file: "bfusdg.png", ...FENDER, sub: "USDG" },
      { file: "tusdg.png", label: "Test", ground: C.concrete, disc: null, rope: C.ink, bitts: C.rope, text: C.ink, sub: "USDG" },
    ]
  : [
      { file: "blusdc.png", ...SENIOR },
      { file: "bfusdc.png", ...FENDER },
    ];

function svg(v: Variant, rope: string): string {
  // The mark's 64-unit box, centred on the figure-eight (32, 32), scaled to 5.2 px per unit.
  // The tail's end lands about 180 px from the centre, inside the Fender disc (r = 206).
  const s = 5.2;
  const tx = 256 - 32 * s;
  const ty = 214 - 32 * s;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${v.ground}"/>
  ${v.disc ? `<circle cx="256" cy="256" r="206" fill="${v.disc}"/>` : ""}
  <g transform="translate(${tx} ${ty}) scale(${s})">
    <path d="${rope}" fill="none" stroke="${v.rope}" stroke-width="4.2" stroke-linejoin="round"/>
    <path d="M52.8 38.7 L63 47" fill="none" stroke="${v.rope}" stroke-width="4.2" stroke-linecap="round"/>
    <circle cx="16.6" cy="32" r="5.6" fill="${v.bitts}"/>
    <circle cx="47.4" cy="32" r="5.6" fill="${v.bitts}"/>
  </g>
  <text x="256" y="368" text-anchor="middle" fill="${v.text}" font-family="'Martian Mono', ui-monospace, monospace"
    font-size="30" font-weight="500" letter-spacing="5">${v.label.toUpperCase()}</text>
  ${
    v.sub
      ? `<text x="256" y="404" text-anchor="middle" fill="${v.text}" font-family="'Martian Mono', ui-monospace, monospace"
    font-size="22" font-weight="500" letter-spacing="4" opacity="0.8">${v.sub.toUpperCase()}</text>`
      : ""
  }
</svg>`;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const rope = ropePath();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
    for (const v of VARIANTS) {
      await page.setContent(
        `<!doctype html><html><head>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Martian+Mono:wght@500&display=block">
<style>html,body{margin:0;width:512px;height:512px;overflow:hidden;background:${v.ground}}svg{display:block}</style>
</head><body>${svg(v, rope)}</body></html>`,
        { waitUntil: "networkidle" },
      );
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const loaded = await page.evaluate(() => document.fonts.check('500 30px "Martian Mono"'));
      if (!loaded) throw new Error("Martian Mono did not load; the label would fall back to another font");
      await page.screenshot({ path: path.join(OUT, v.file), clip: { x: 0, y: 0, width: 512, height: 512 } });
      console.log(`wrote ${path.relative(ROOT, path.join(OUT, v.file))}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
