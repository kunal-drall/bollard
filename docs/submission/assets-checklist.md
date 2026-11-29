# Assets and submission checklist

Everything the Dev3pack form and the repo need, in the order the team will use it. The rules come from the official FAQ ([hack.dev3pack.xyz/faq](https://hack.dev3pack.xyz/faq), read 29 Nov 2026); the reasoning is in [playbook.md](playbook.md).

> **Deadline: Sunday 29 Nov 2026, today.** Exact UTC hours are in the dashboard. Submissions can be edited until the cutoff, so create the project entry now and fill it in as assets land.

> **Write the form text yourselves.** §4 gives the facts each field needs and the questions to answer, not paste-ready copy. Judges read these fields as the founders' own words, and Stage 2 checks founder-market fit.

The public Dev3pack pages don't publish image sizes, counts or character limits. Read them off the form itself (step 2) and adjust the sizes below if they differ.

---

## 1. Gallery images (form step 2)

Defaults: 1920×1080 PNG (16:9). Export at 2x (3840×2160) and downscale for crisp text. If the form limits file size, export JPG at about 85%. Follow the Load system: `--concrete` ground, one `--rope` accent, Funnel Display headline, Martian Mono labels, no gradients, no device mockups, no stock imagery. Each image gets a caption of seven words or fewer that states its point ([Hale](https://www.ycombinator.com/blog/how-to-design-a-better-pitch-deck): screenshots need cropping and a caption).

Order matters: image 1 is most likely the card thumbnail.

| # | File | Shows | Caption idea |
|---|---|---|---|
| 1 | `01-cover.png` | Wordmark, the team's one-liner, an `SwlStamp` reading `SWL 250,000 USDC · DEVNET DEMO DESK`, and `app.bollard.credit` in mono | the one-liner itself |
| 2 | `02-pool.png` | `/app` cropped to pool value, Senior and Fender NAV, and the Fender share against the 20% mark | `ONE POOL · TWO TOKENS` |
| 3 | `03-borrow.png` | `/app/borrow` as Desk Alder: SWL stamp, the collateral `TensionBar` with min and call marks, the attestation countdown, and the nine-item checklist all green | `9 CHECKS BEFORE ANY USDC MOVES` |
| 4 | `04-lookthrough.png` | `/app/lookthrough` with three desks in three states (Active, Frozen, Called or Delinquent) and the waterfall | `EVERY LINE'S RISK, PUBLIC` |
| 5 | `05-attestation.png` | Composite. Left: the Explorer transaction with the Memo (report JSON) and `post_attestation`. Right: a terminal running `printf '%s' '<memo>' \| shasum -a 256` whose output matches the line's `last_report_hash` | `REPORT HASH MATCHES ON-CHAIN` |
| 6 | `06-council.png` | `/app/council`: a pending `RaiseLimit` with its countdown, and the Harbormaster panel (freeze, cut, call; no loosen) | `TIGHTEN NOW · LOOSEN AFTER TIMELOCK` |
| 7 | `07-architecture.png` | A diagram of the roles (Risk Council, Harbormaster, Guardian, borrower, lender), the Pool, Line and PendingChange accounts, the cash and collateral vault PDAs, and the Senior and Fender mints, labelled with who can do what | `WHO CAN DO WHAT` |
| 8 | `08-loss-order.png` | The waterfall diagram (collateral, then Fender, then Senior) with the 20% Fender minimum marked | `WHO LOSES FIRST` |
| 9 | `09-limits.png` (optional) | The `/docs` "What v0 cannot do" section, cropped | `WHAT V0 CANNOT DO` |

Other sizes from the same sources:

| File | Size | Use |
|---|---|---|
| `thumb-youtube.png` | 1280×720 | Video thumbnail, from image 1 |
| `social-card.png` | 1200×630 | Link preview for X and Telegram. If the landing workstream sets an OG image, reuse it. |
| `deck.pdf` | 1920×1080 pages | The [pitch-outline.md](pitch-outline.md) deck, linked from the README and description |

**How to capture.**
- Use a clean Chrome profile at 1440 px wide (or the recording zoom), light theme.
- For single components (stamp, gauge, checklist): DevTools, select the node, then "Capture node screenshot" at device pixel ratio 2.
- Keep "Devnet demo desk" labels visible in every frame showing a desk.
- Never crop out a label to make test USDC look like real money.

**Where to save.** `docs/submission/assets/`, which is the research workstream's folder. Copying anything into `apps/web/public/` is the lead's call.

## 2. Logo files

The source is `apps/web/src/components/brand/mark.tsx`: the `ROPE_PATH` figure-eight around two bitts, on a 64×64 viewBox. The app icon is `apps/web/src/app/icon.svg`.

| File | Spec |
|---|---|
| `mark.svg` | Bitts `#0d0e0f` (`--ink`), rope `#1f3bff` (`--rope`), transparent background, 64×64 viewBox. Use stroke width 4.2 at large sizes; icon.svg uses 4.6 for small sizes. |
| `mark-dark.svg` | Bitts `#ececE7`, rope `#5a71ff` (the dark-theme tokens) |
| `mark-mono.svg` | Everything in `#0d0e0f`, for one-colour use |
| `wordmark.svg` / `wordmark-dark.svg` | Mark plus lowercase "bollard" in Funnel Display semibold, tracking −0.03em, **text converted to outlines** so it renders without the font |
| `mark-1024.png`, `mark-512.png`, `mark-256.png` | Square, mark centred on `#ededE8` (`--concrete`) with about 12% padding |
| `avatar-400.png` | 400×400 for X, Telegram and the Dev3pack profile, same as above |
| `favicon` | Already shipped as `apps/web/src/app/icon.svg` |

Palette reference:

| Theme | `--concrete` | `--slab` | `--ink` | `--steel` | `--seam` | `--rope` | `--ok` | `--warn` | `--breach` |
|---|---|---|---|---|---|---|---|---|---|
| Light | `#ededE8` | `#f7f7f4` | `#0d0e0f` | `#5e6368` | `#d3d3cc` | `#1f3bff` | `#13814a` | `#b87900` | `#d7331f` |
| Dark | `#0c0d0e` | | | | | `#5a71ff` | | | |

## 3. README sections

The README is currently two lines, and Stage 2 inspects repo quality ([FAQ](https://hack.dev3pack.xyz/faq)). It is the lead's file; this is the section list to fill.

1. **Title and one-liner.** The wordmark, the tagline, and three links: live app, docs, demo video.
2. **Status banner.** Devnet only, not audited, test USDC with no value, borrowers are fictional devnet demo desks. Copy the tone of the docs callout.
3. **What it is.** The pool, Senior and Fender, part-secured lines with an SWL, Harbormaster, Risk Council, Lookthrough. Five lines, linking `/docs`.
4. **Try it in three minutes.** Link `/docs/devnet-guide`. Note that the program refuses a Senior deposit while Fender is under 20% of pool value; deposit into Fender instead.
5. **How it uses Solana.** These are facts from the repo; check them before publishing:
   - Anchor `=1.0.2`, one program, 18 instructions.
   - PDA-owned cash and collateral vaults; Senior and Fender mints with the pool PDA as mint authority and no freeze authority.
   - Memo plus `post_attestation` in one transaction, with the report hash stored on the line.
   - Instructions-sysvar introspection for the durable-nonce guard.
   - Anchor events on every state change.
   - Clients: `@anchor-lang/core` 1.2.2 and `@solana/web3.js` v1; Wallet Standard via `@solana/wallet-adapter-react`.
   - Harbormaster runs as a GitHub Actions keeper every 10 minutes.
6. **Program reference.** Program ID `CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi` (devnet), with an Explorer link. A table of the nine draw checks. A link to `/docs/program`.
7. **Architecture.** Gallery image 7 and the repo layout (programs, sdk, scripts, web).
8. **Run it locally.** `tools/env.sh`; `pnpm program:test` (15 LiteSVM tests); `pnpm seed`; `pnpm harbormaster:tick`; `pnpm dev`. List the env vars by name only (`NEXT_PUBLIC_RPC_URL`, `FAUCET_SECRET`, …), never values.
9. **Security model and v0 limits.** Link `/docs/security` and repeat "What v0 cannot do" in five bullets.
10. **Research and sources.** Link `docs/research-facts.md`.
11. **Built before vs during Dev3pack.** Required by the FAQ. Structure:
    - **Before the event:** the team lists any research, design or code done before 27 Nov 2026. If none, say so. Only the team can confirm this.
    - **During the event (27–29 Nov 2026):** from `git log`, the first commit is 28 Nov 2026 21:45 IST. The scaffold, design system and routing (#9), the Anchor program with LiteSVM tests (#10) and the docs (#11) were merged by 23:51 IST. Add each later PR (app, keeper, landing, seed) with its link when merged.
    - **Third-party code:** Anchor, Fumadocs, Next.js, the wallet adapter. Open-source libraries are allowed per the FAQ.
    - **AI assistance:** the FAQ allows it ("what matters is that the project is yours"). Disclose it if the team wants to; the founders must be able to explain the code.
12. **Team.** Names, roles and handles, written by the team.
13. **License.** Apache-2.0 (`LICENSE`).

## 4. The five form steps

### Step 1: Project

| Field | Value or notes |
|---|---|
| **Name** | Bollard |
| **One-liner** | Your words. Include who (Solana trading firms), what (USDC credit lines) and the difference (part-secured, every line's risk public). The README tagline is the team's existing line. Test it Seibel's way: send it to a smart friend and see whether they can explain it back without questions ([YC](https://www.ycombinator.com/blog/how-to-pitch-your-company/)). Leave out "institutional-grade", "revolutionary" and "next-gen". |
| **Category (optional)** | Pick the closest to DeFi, lending or credit from the dropdown. Leave it blank only if nothing fits. |
| **Contract address** | `CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi`, devnet (the FAQ accepts devnet). **It must be deployed before submitting:** at 00:10 IST on 29 Nov, `solana program show … --url devnet` returned "Unable to find the account". If the field doesn't take a network, write "devnet" in the description. |
| **Hub** | The build station the team registered with, or online. Check whether that country has a $500 local track (the home page says "In selected countries"). |
| **Description** | Your words. Outline below. |

**Description outline.** One short paragraph per item; target about 250–400 words unless the form caps it.

1. **Problem, with two sourced numbers.** About $850M borrowed in DefiLlama's uncollateralized-lending category and $0 on Solana. Top market makers pay 8.5–11% on Wildcat. Ask yourselves: why does this matter to a trading firm on Solana today?
2. **What Bollard does.** One pool, Senior and Fender, part-secured lines with an SWL, and the nine checks. Ask: could a judge repeat it after one read?
3. **What is live on devnet now.** List only what works at submission time: the pages, the faucet, the keeper cadence, the three demo desks and their states.
4. **How it uses Solana.** Pick three or four items from README §5. This feeds the "Solana/SDK depth" signal.
5. **What makes it different.** Tighten-only Harbormaster, fail-closed staleness, the durable-nonce guard with a timelock, and Lookthrough. Back each with a test name or a page.
6. **What v0 cannot do.** Two lines: Solana-only view, USDC-only collateral, one council key, no audit.
7. **Built during the event.** One line pointing to the README section.
8. **Team.** Two lines on why you. This is the founder-market fit question: what have you seen of how trading-firm credit goes wrong?
9. **Links.** Docs (`bollard.credit/docs`), the deck PDF, and the Lookthrough URL.

### Step 2: Images

Upload images 1–8 from §1 in that order (add 9 if there is room). Check that the thumbnail crop of image 1 still reads.

### Step 3: Links and video

| Field | Value | Check |
|---|---|---|
| Demo video | YouTube (Public or Unlisted) or Loom | Plays in a signed-out private window. Runs 2:45 or less in the player. Shows the real product ([demo-script.md](demo-script.md)). |
| Repo | `https://github.com/kunal-drall/bollard` (the current `origin`) | **Public**, since open source is mandatory. The README is filled in (§3). No secrets in history: `keys/` and `.env*` are gitignored; the lead should double-check before flipping visibility. |
| Live link | `https://app.bollard.credit` | Loads signed out. `/app/lookthrough` works without a wallet. The docs at `bollard.credit/docs` work. |

### Step 4: Team

- Confirm every member has accepted the team invite on the platform. The maximum is 4 members.
- Each member must be eligible under the terms they applied with. "Eligibility compliance" is the first Stage 1 signal.

### Step 5: Review and submit

Run §5 below, then submit. Edits stay open until the cutoff, so submit a complete version early and improve it afterwards.

## 5. Final pre-submit checklist

- [ ] The program is deployed on devnet, and the contract address resolves on Explorer (devnet).
- [ ] The pool is seeded; Lookthrough shows the three desks with their labels; Harbormaster has attested within the last 30 minutes.
- [ ] The video is 2:45 or less in the player, publicly reachable, with English subtitles. Every frame is the real app, Explorer, the docs or the repo.
- [ ] The repo is public; the README has the before/during section and the status banner; no secrets in the tree or history.
- [ ] `app.bollard.credit`, `/app/lookthrough`, `bollard.credit/docs` and `bollard.credit/about` load in a signed-out private window on desktop, and on a phone if possible.
- [ ] Every number in the form, images and deck appears in `docs/research-facts.md` with its source, or is a program parameter named as such.
- [ ] Demo values are labelled as test USDC on fictional devnet demo desks wherever they appear.
- [ ] Team members are confirmed; the hub is chosen; partner tracks are opted into only if the project actually uses them (the FAQ says judges check).
- [ ] The UTC cutoff in the dashboard is noted, and someone owns pressing Submit at least an hour before it.
