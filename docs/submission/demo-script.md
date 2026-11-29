# Demo video script

**Target 2:40. Hard cap 2:45.** Dev3pack disqualifies any video over 3:00 from prizes and requires "a real demo, not a pitch deck" ([FAQ](https://hack.dev3pack.xyz/faq)). Every frame below is the live devnet app, Solana Explorer, the docs or the repo. Why it is built this way: [playbook.md](playbook.md) §1, P1–P4 and P10.

The narration is a draft for the founders to say in their own voice. Keep the numbers and the honest lines; change the wording freely. Read at about 150 words a minute. The full script is about 375 words.

---

## 1. Pre-flight (start 60 minutes before recording)

### Chain state

Check each item in the app and in Explorer, not in the seed log.

| Check | Expected | If not |
|---|---|---|
| Program deployed | `solana program show CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi --url devnet` prints a program account | Stop. The live link and the contract-address field both depend on it. |
| Pool seeded | `/app` shows pool value, both NAVs and three lines. Test deposits per `seed.ts`: Fender 200,000, Senior 800,000. | Lead runs `pnpm seed`. |
| Desk Alder | **Active**, SWL 250,000, about 150,000 drawn, 60,000 collateral, attestation younger than the 30-minute max age | Check the Harbormaster workflow ran in the last 10 minutes (`.github/workflows/harbormaster.yml`, cron every 10 min). If it didn't, run `pnpm harbormaster:tick`. |
| Desk Birch | **Frozen**, stale data | Wait for the max age to pass, then crank (`seed -- --wait-stale`). |
| Desk Cedar | **Called** with a countdown, or **Delinquent** if the cure window has passed and a crank ran | Both work; pick the matching narration line in shot 5. The docs say the devnet cure window is 300 s, but `seed.ts` defaults to 600 s, so read the countdown on screen. |
| Fender share on `/app` | Note the figure | **If it's under 20%, a Senior deposit will be refused on camera.** See shot 3. With the seed's exact 200k/800k split it starts at 20.0%: any Senior deposit pushes it below 20%, and Cedar's booked loss takes it to about 14%. |
| Pending change (optional) | One `RaiseLimit` on Desk Alder, queued 60–90 s before you record shot 6, so its 120-second countdown is on screen | Lead queues it with the council key, off camera. Otherwise use the shot 6 line without the countdown. |

### Wallets

Use two separate Chrome profiles so no wallet switching is filmed.

- **Profile A, "Lender".** A fresh devnet wallet with devnet SOL from [faucet.solana.com](https://faucet.solana.com) and test USDC from `/app/faucet`. A fresh wallet shows what any judge can do.
- **Profile B, "Desk Alder".** The wallet imports the demo key `keys/desk-alder.json` (devnet-only, gitignored). The seed tops it up to 0.003 SOL, enough for a few transactions.
- **Never import `~/.config/solana/id.json` into a browser wallet.** It is the deployer, the program upgrade authority and the Risk Council key. No council transaction is signed on camera.
- Set both wallets to **Devnet**. Approve one throwaway transaction in each first, so no first-run wallet screens appear while recording.

### Screen and recording

- Display at 1920×1080 (or record a 1920×1080 region) at 30 fps. Browser zoom 110–125% so numbers read at 720p.
- Hide the bookmarks bar and all extensions except the wallet. Turn on macOS Focus so no notifications appear. Close other tabs.
- Use one theme throughout (light shows the Load palette best), with motion enabled so numbers tick and gauges ease.
- Record each shot as its own clip, with 2 s of stillness before and after. Record the narration separately to the cut, so nobody talks and drives ([Graham](https://paulgraham.com/investors.html)).

---

## 2. Shot list

Times are cumulative. "Caption" is a burned-in label in Martian Mono, uppercase, seven words or fewer, bottom-left on a `--slab` plate with a 1px `--seam` border. Source captions are smaller, in `--steel`.

### Shot 1 · 0:00–0:15 · Opener (15 s)

| | |
|---|---|
| **Screen** | 0:00–0:04 `bollard.credit/about` hero with the wordmark, still. 0:04–0:15 cut to `app.bollard.credit` (`/app`). The pool figures tick in. |
| **Action** | None. Let the page load and settle. |
| **Narration** | "About eight hundred and fifty million dollars is borrowed through DeFi's uncollateralized lending protocols. On Solana: zero. Bollard is credit lines for Solana trading firms, part-secured, with every line's risk public. Everything here is live on devnet." |
| **Caption** | `≈$850M BORROWED · $0 ON SOLANA` with the source line `DefiLlama, uncollateralized-lending category, Nov 2026` |

### Shot 2 · 0:15–0:35 · Pool overview, `/app` (20 s)

| | |
|---|---|
| **Screen** | `/app`, Profile A, wallet not yet connected. |
| **Action** | Slow scroll from the pool value to Senior NAV and target APR, Fender NAV, the Fender share against the 20% mark, then cash against the buffer. Hover the "Devnet demo desk" label on one line. |
| **Narration** | "This is the pool. Lenders choose one of two tokens. Senior is paid first and accrues at a seven percent target. Fender takes losses first and earns what's left. Fender must stay at least twenty percent of the pool, and cash must stay above its buffer." |
| **Caption** | `ONE POOL · TWO TOKENS` |

### Shot 3 · 0:35–1:00 · Lend, `/app/lend` (25 s)

| | |
|---|---|
| **Screen** | `/app/lend`, Profile A. |
| **Action, variant 3A (Fender share at or under 20%; likely with the current seed)** | Connect the wallet. Choose **Senior**, type `1,000`. Show the refusal: the page's pre-check, or the wallet simulation failing with the program error. Switch to **Fender**, type `1,000`, Deposit, approve in the wallet. Show the confirmation toast, open the Explorer link for 2 s, come back, and show the new bfUSDC balance. |
| **Action, variant 3B (Fender share comfortably above 20%)** | Connect, choose **Senior**, type `1,000`, Deposit, approve, toast, Explorer, back, new blUSDC balance. |
| **Narration, 3A** | "I'm a lender with test USDC from the faucet. A Senior deposit is refused right now: Fender is under twenty percent of the pool, and the program won't let Senior grow until more first-loss capital comes in. So I deposit a thousand into Fender. Shares mint at NAV. Here's the transaction." |
| **Narration, 3B** | "I'm a lender with test USDC from the faucet. I deposit a thousand into Senior. Shares mint at the current NAV. Here's the transaction. If this deposit had pushed Fender under twenty percent of the pool, the program would have refused it." |
| **Caption** | 3A: `SUBORDINATION CHECK · ENFORCED ON-CHAIN`. 3B: `MINTED AT NAV · DEVNET TX` |

### Shot 4 · 1:00–1:35 · Borrow, `/app/borrow` (35 s)

| | |
|---|---|
| **Screen** | Hard cut to Profile B, `/app/borrow`, wallet connected as Desk Alder. |
| **Action** | Hold on the line card: the `SwlStamp` (SWL 250,000 USDC), drawn and available amounts, the collateral `TensionBar` with its min and call marks, the attestation countdown, and the nine-item covenant checklist, all green. Type `10,000` in Draw, then Draw, approve, toast. Drawn ticks up by 10,000 and the gauge eases. Open the Explorer link for 2 s and point at the destination, the desk's draw wallet. |
| **Optional beat (only if the checklist previews the typed amount; trim shot 2 by 5 s to fit)** | Type `30,000` first. The collateral item turns red (60,000 collateral is under 35% of 180,000), so nothing can be signed. Then change it to `10,000`. |
| **Narration** | "Now I'm Desk Alder, a fictional devnet demo desk. Its line has a safe working load of two hundred and fifty thousand. Collateral sits in a vault the program owns, measured against a thirty-five percent minimum and a thirty percent call mark. Every draw runs nine checks in the program, among them a fresh attestation, the equity covenant, unsecured debt within Fender's value, and the cash buffer. All green. I draw ten thousand, and it can only land in the desk's registered draw wallet." |
| **Optional extra line** | "Ask for thirty thousand and the collateral check fails before anything is signed." |
| **Caption** | `9 CHECKS · IN THE PROGRAM` |

### Shot 5 · 1:35–2:05 · Lookthrough, `/app/lookthrough` (30 s)

| | |
|---|---|
| **Screen** | Profile A with the wallet disconnected, or a private window, to show no login is needed. |
| **Action** | Hold on the three desks with their state chips (Alder Active, Birch Frozen, Cedar Called or Delinquent), collateral ratios and unsecured-vs-Fender. Click Alder's last report hash, which opens the attestation transaction in Explorer. Show the Memo instruction (report JSON) and `post_attestation` in the same transaction for 3 s. Back to Lookthrough, then scroll to the pool waterfall. |
| **Narration** | "Lookthrough is public; no wallet needed. Alder is active. Birch is frozen: Harbormaster stopped attesting it, so the line froze. Stale data fails closed. Cedar's equity fell below its covenant, so Harbormaster margin-called it, *[if Called:]* and the cure clock is running. *[If Delinquent:]* It didn't cure, and its expected loss is booked against Fender. Each attestation is one signed transaction: the full report in a memo, its hash on the line. Anyone can check it. And the waterfall: collateral first, then Fender, then Senior." |
| **Caption** | `PUBLIC · NO LOGIN · READ FROM CHAIN` |

### Shot 6 · 2:05–2:22 · Risk Council, `/app/council` (17 s)

| | |
|---|---|
| **Screen** | `/app/council`, Profile A, which sees the read-only view. |
| **Action** | Hold on the pending change with its countdown (if one is queued). Then show the Harbormaster panel: Freeze, Cut factor and Margin call, and no loosening control. |
| **Narration** | "The Risk Council approves lines. Anything that loosens a line waits on a public timelock: a hundred and twenty seconds here, seventy-two hours by default. *[If queued:]* Here's a limit raise counting down. Harbormaster can freeze, cut or margin-call. It can never loosen." |
| **Caption** | `TIGHTEN NOW · LOOSEN AFTER A TIMELOCK` |

### Shot 7 · 2:22–2:32 · Docs and code (10 s)

| | |
|---|---|
| **Screen** | 2:22–2:27 `bollard.credit/docs/security`, scrolled to "The durable-nonce guard". 2:27–2:32 a terminal at the repo root running `pnpm program:test` (`cargo test -p bollard`), ending on the `test result: ok` line. Record this clip the same day and check it really passes. |
| **Narration** | "Council instructions refuse pre-signed durable-nonce transactions, the mechanism behind the Drift loss. The program is open source, with its tests in the repo." |
| **Caption** | `DRIFT: ≈$285M · 1 APR 2026` with the source line `BlockSec; CoinDesk` |

### Shot 8 · 2:32–2:42 · Close (10 s)

| | |
|---|---|
| **Screen** | The `bollard.credit/about` hero, or a plain `--concrete` frame with the Wordmark and three lines in Martian Mono: `app.bollard.credit` · `bollard.credit/docs` · the GitHub repo URL. |
| **Narration** | "Bollard. Devnet only, not audited, and every desk you saw is fictional. Try it at app dot bollard dot credit." |
| **Caption** | `DEVNET · UNAUDITED · DEMO DESKS ARE FICTIONAL` |

**Total: 2:42**, with variant 3A and without the optional beat in shot 4.

---

## 3. Time budget and cuts

| Shot | Seconds | Words (approx.) |
|---|---|---|
| 1 Opener | 15 | 37 |
| 2 Overview | 20 | 46 |
| 3 Lend (3A) | 25 | 51 |
| 4 Borrow | 35 | 84 |
| 5 Lookthrough | 30 | 69 (Called) / 74 (Delinquent) |
| 6 Council | 17 | 41 |
| 7 Docs and code | 10 | 23 |
| 8 Close | 10 | 20 |
| **Total** | **162** | **≈375, about 140 words a minute** |

No shot runs faster than 150 words a minute. Time the narration against the cut and adjust before recording the voice.

If the cut runs long, drop these in order:
1. The Explorer cutaway in shot 4 (keep the toast). Saves 2 s.
2. "and cash must stay above its buffer" in shot 2. Saves 2 s.
3. The terminal half of shot 7 (keep the docs). Saves 5 s.
4. The pending-change line in shot 6. Saves 3 s.

Never cut the opener's one-liner, the honest close, or the Lookthrough attestation proof.

## 4. Post-production

- **Cut waits, don't fake them.** Jump-cut wallet confirmation waits, but keep every toast and Explorer frame. No mock screens, no speed ramps over changing numbers. Stage 2 includes "live demo verification", so a judge must be able to repeat everything.
- **Audio.** No music under narration; a quiet 2 s sting at the open and close at most. Normalize the voice to about −16 LUFS with peaks under −1 dBTP. Use a human voice, not text-to-speech.
- **Subtitles.** Upload an English `.srt` to YouTube. Judges are worldwide and many watch muted.
- **Export.** MP4, H.264, 1920×1080, 30 fps. Check the duration in the player after upload, not in the editor: it must read 2:45 or less.
- **Hosting.** YouTube, Public or Unlisted. Open the link in a signed-out private window before pasting it into the form. A suggested title for the team to adjust: "Bollard: credit lines for Solana trading firms (Dev3pack demo, devnet)".
- **Thumbnail.** 1280×720, built from gallery image 1 ([assets-checklist.md](assets-checklist.md) §1).

## 5. Fallbacks while recording

| Problem | Do this |
|---|---|
| Public RPC rate-limits (requests time out) | Wait 30 s and retake the shot. If the app supports a dedicated devnet RPC through `NEXT_PUBLIC_RPC_URL`, use it on the deployment you record from. |
| Draw fails on camera | Read the failing check in the checklist. If it's freshness, the Harbormaster tick is late: run it and retake. A failed draw that names its check also makes a good shot. |
| Cedar has moved from Called to Delinquent between takes | Use the Delinquent line in shot 5. |
| Pending change executed before you filmed it | Have the lead queue another (120 s timelock), or drop the line. |
| A wallet popup covers the numbers | Move the popup window to the right edge before recording. |
