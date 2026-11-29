# Bollard

Read `SPEC.md` (the build contract) and `docs/dev/program-notes.md` (where the deployed program differs from the spec) before changing code.

## Environment gotchas

- The repo lives inside an APFS disk image stored on the exFAT T7 SSD (`/Volumes/T7/bollard-dev.sparsebundle`, mounted at `/Volumes/bollard-dev`). After a reboot run `hdiutil attach /Volumes/T7/bollard-dev.sparsebundle`. Never move the repo onto the exFAT drive itself: it has no symlinks (pnpm breaks) and writes `._` files that corrupt git packs.
- `source tools/env.sh` before any `solana`, `anchor` or `cargo` command. It pins `SDKROOT` to the macOS 15 SDK because host Rust cannot link against the macOS 27 SDK.
- The Solana CLI's default keypair belongs to another project (Nectar). Always pass `-k ~/.config/solana/id.json` (the Bollard deployer, `4BCxAq3NF3C3fjauPAEzXDBoFQRxzQF4KzgR7LLP7EuU`). Never sign with anything under `~/.nectar`.
- Anchor crates are pinned to `=1.0.2`; 1.2.x does not compile against anchor-lang 1.0.2. Keep the program binary small (`opt-level = "z"`, about 337 KB) so devnet deploys stay affordable.
- Next.js is 16.4: host routing lives in `src/proxy.ts` (Proxy replaced Middleware). Read `apps/web/AGENTS.md` before using an unfamiliar Next API.

## Conventions

- Commits are authored as kunal-drall only, with no `Co-Authored-By` or session trailers. Every change goes issue → branch → PR with `Closes #n` → squash merge.
- No fake data. Demo borrowers are fictional devnet "demo desks" and are labelled that way in the UI. Market figures in public copy come only from `docs/research-facts.md`, with their source.
- Follow the "Load" design system in `SPEC.md`: no gradients, glassmorphism, emoji icons or generic rounded card grids.
- Build links with `appPath()`, `appUrl()` and `siteUrl()` from `apps/web/src/components/brand/links.ts`. `NEXT_PUBLIC_APP_HOST` and `NEXT_PUBLIC_SITE_HOST` are set only in Vercel production; locally the app lives under `/app`.
- Never commit `target/deploy/*-keypair.json`, `keys/` or `.env*`.

## Deploy

- Vercel project `bollard` (root `apps/web`) deploys `main` automatically. `bollard.credit` redirects to `app.bollard.credit`; the landing page is `/about` and the docs are `/docs`.
- Program ID on devnet: `CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi`.
