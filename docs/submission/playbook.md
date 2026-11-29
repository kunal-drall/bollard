# Submission playbook

How winning Solana hackathon teams, Colosseum accelerator companies and YC-style founders pitch and demo at prototype stage, and what that means for Bollard's Dev3pack submission.

Researched 28–29 Nov 2026. Project evidence comes from Colosseum Copilot. Its pitch and demo summaries are Colosseum's own write-ups of each team's submitted videos, not the videos themselves, so check a team's video before quoting it. Everything else links to the page it came from.

Companion files: [demo-script.md](demo-script.md), [pitch-outline.md](pitch-outline.md), [assets-checklist.md](assets-checklist.md).

---

## 0. The rules we are judged by (Dev3pack, official FAQ)

Source: [hack.dev3pack.xyz/faq](https://hack.dev3pack.xyz/faq), read 29 Nov 2026. The answers below are quoted from the FAQ.

| Rule | What the FAQ says | What it means for us |
|---|---|---|
| Deadline | "The hard deadline is Sunday, 29 November 2026. Exact UTC hours will be confirmed in the dashboard." Submissions can be edited "right up to the Sunday, 29 November cutoff." | That is **today**. Create the project entry early and keep editing it; don't wait for the video to be finished. Check the exact UTC cutoff in the dashboard. |
| Form | "5 steps: (1) Project — name, one-liner, optional category, contract address, hub, and description. (2) Images. (3) Links & video — demo video, repo, live link. (4) Team — confirm your team members. (5) Review & submit." | See [assets-checklist.md](assets-checklist.md) §4. |
| Video | "Under 3 minutes — strict. Videos longer than 3 minutes are disqualified from prize eligibility. Show the product in action (a real demo, not a pitch deck). Host on YouTube, Loom, or any public link." | Target 2:40, never above 2:45. Dev3pack takes **one** video, and it must be a demo. Colosseum asks for a separate pitch video and technical demo; we fold a 15-second pitch into the demo instead. |
| Judging | "Two stages using Product and Technical rubrics. Stage 1: All submissions are scored and filtered to the top 100. Stage 2: … code inspection, founder-market fit, and live demo verification. Key signals include eligibility compliance, product clarity, real-world impact, demo quality, deployment, repo quality, and Solana/SDK depth." | Stage 1 is a skim: the video and the form decide whether anyone opens the repo. Stage 2 means anything shown on camera must also work when a judge clicks the live link. |
| Network | "Either works — both mainnet and devnet smart contract/program addresses are accepted." | Devnet is fine. The program has to be **deployed**, though: `solana program show CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi --url devnet` returned "Unable to find the account" at 00:10 IST on 29 Nov. |
| Open source | "Does my project have to be open source?" "Yes, it is mandatory." | The repo must be public before submitting. |
| Prior work | "Pre-existing code from your own Solana projects is allowed; be transparent in the README about what was built before vs. during." | The README needs a before/during section ([assets-checklist.md](assets-checklist.md) §3). |
| AI tools | "Yes — use whatever helps you ship faster. What matters is that the project is yours, you understand it, and you can demo and explain it." | The founders must be able to explain every instruction and check out loud. Stage 2 can ask. |
| Prizes | The home page lists "$10,000+ Best App Overall on Solana", "$500 Local tracks: in selected countries", Seeker phones for "Best Mobile App Built on Solana Mobile", and the Bridge Accelerator (from 7 Dec) ([hack.dev3pack.xyz](https://hack.dev3pack.xyz/)). | We compete in the main Solana track. Check whether our hub has a local track. Solana Mobile doesn't apply. |

Dev3pack and Colosseum are different events. Colosseum's patterns show what Solana-ecosystem judges reward, but where the two differ, Dev3pack's FAQ wins.

---

## 1. Patterns, evidence, and what they mean for Bollard

### P1. Show the working product, not slides

**Evidence**
- Dev3pack requires "a real demo, not a pitch deck" ([FAQ](https://hack.dev3pack.xyz/faq)).
- Colosseum's evidence summaries list a "Limitations" section for every project, and slide-only material is flagged even for winners. On [Kormos](https://colosseum.com/projects/explore/kormos) (Cypherpunk, 2nd Place DeFi, $20,000, accelerator C4), the pitch summary says "No Live Product Interface Demonstrated", while its separate technical demo shows a working Earn/Lock UI. On [TAPEDRIVE](https://colosseum.com/projects/explore/tapedrive) (Breakout Grand Prize, $50,000), the pitch was slide-based but the technical demo ran real CLI writes and reads on devnet. On [attn.markets](https://colosseum.com/projects/explore/attn.markets) (Cypherpunk first-place award, $25,000), the pitch was "Pitch Deck Demonstration Only" and the demo created a 2-of-2 Squads safe on devnet.
- Armani (Backpack), in Superteam's judge-tips video: a working UI is more pitchable than "just an API or often just a deck" ([Solana Compass summary, Feb 2023](https://solanacompass.com/learn/Superteam/5-pro-tips-to-win-the-solana-hackathon); [video](https://www.youtube.com/watch?v=SSYKC8RPoRE), which Superteam's past-winners page links as its advice).

**For Bollard:** every scene in the video is the live devnet app or Solana Explorer. Diagrams go in the gallery images and the docs, not the video.

### P2. Say what it is in one sentence, in the first 15 seconds

**Evidence**
- Michael Seibel: lead with what you do "in the simplest language". The test is two sentences a smart friend can repeat back without questions, and "make it sound dumber than you think it should" ([YC, Jul 2016](https://www.ycombinator.com/blog/how-to-pitch-your-company/)).
- Paul Graham's first rule is "Explain what you're doing", and "Better a narrow description than a vague one" ([How to Present to Investors](https://paulgraham.com/investors.html)).
- Geoff Ralston: the best presentations are, first, "clearly and simply presented" ([YC, Jul 2016](https://www.ycombinator.com/blog/guide-to-demo-day-pitches/)).
- In Colosseum's workshop, the co-founders list "Failing to clearly explain the core idea" and "Over-relying on buzzwords" among the mistakes to avoid ([Colosseum blog, May 2025](https://blog.colosseum.com/perfecting-your-hackathon-submission/)).

**For Bollard:** the narrow version is: credit lines for Solana trading firms, part-secured, with every line's risk public. Skip "institutional-grade", "next-generation" and "revolutionizing credit". Stage 1 judges are skimming hundreds of entries.

### P3. Prove it happened on-chain

**Evidence**
- [Reflect Protocol](https://colosseum.com/projects/explore/reflect-protocol) (Radar Grand Prize, $50,000, C2): its pitch ran a live swap of 1 rSOL to USDR, then opened SolanaFM to show the resulting instructions (Drift deposit, perp order, token mint).
- [Unruggable](https://colosseum.com/projects/explore/unruggable-3) (Cypherpunk Grand Prize, $30,000, C4): its technical demo signs on a prototype device and verifies the result on Solscan.
- Dev3pack scores "deployment" and "Solana/SDK depth" ([FAQ](https://hack.dev3pack.xyz/faq)). Colosseum lists "Failing to explain Solana integration clearly" as a common mistake ([workshop](https://blog.colosseum.com/perfecting-your-hackathon-submission/)).

**For Bollard:** we have unusually good material for this. After the draw, open the transaction on Explorer. On Lookthrough, open an attestation transaction: the Memo with the report JSON and `post_attestation` sit in one transaction, and the hash on the line matches. That shows Solana depth on screen without any explaining.

### P4. Say what doesn't work yet; judges record it anyway

**Evidence**
- The evidence summaries record gaps plainly. On [Yumi Finance](https://colosseum.com/projects/explore/yumi-finance) (Cypherpunk 1st Place DeFi, $25,000, C4), the passport check was "closed/skipped", bank linking said "Coming soon", and the demo store charged $1.85 on Solana against a $338.99 cart. On attn.markets, the backend failed during recording and the borrower flow was "constructed before the hackathon". [Paystream](https://colosseum.com/projects/explore/paystream-1) (Breakout, 5th Place DeFi) disclosed mainnet maths bugs and an unaudited-contract whitelist. All three still placed.
- Paul Graham: "Don't try to seem more than you are." Ralston: "Exaggerations, or worse, outright untruths, are fatal errors."
- Dev3pack Stage 2 includes "live demo verification", so a judge will click the live link.

**For Bollard:** the docs already have a "What v0 cannot do" section. Put one honest line in the video close (devnet, unaudited, fictional demo desks), keep the "Devnet demo desk" labels visible, and never present test USDC as real money. This is also on-brand: the design system's copy rule is "Say what the product cannot do."

### P5. Market numbers: few, specific, sourced, bottom-up

**Evidence**
- Seibel and Ralston both prefer bottom-up market estimates ("It is vastly better to be concrete and bottoms up"). Graham: "Specific numbers are good," while broad market-size figures carry little weight.
- [Credible Finance](https://colosseum.com/projects/explore/credible-finance-1) (Cypherpunk 2nd Place Stablecoins, $20,000, C4) showed a live admin dashboard with a $200,000 rolling credit limit and public Dune volume. The evidence summary also notes that only the India corridor had live volume.

**For Bollard:** use only [research-facts.md](../research-facts.md), and show the source on screen in small mono type. The strongest bottom-up pair is about $850M borrowed in DefiLlama's uncollateralized-lending category versus $0 on Solana, plus the 8.5–11% top market makers already pay on Wildcat. The $22.98B CeFi figure is context for one slide only, never the headline.

### P6. Lending winners show the whole loop with live risk numbers

**Evidence**
- Paystream's demo goes deposit, collateral toggle, borrow with real-time LTV and liquidation metrics, repay, withdraw.
- Kormos's technical demo shows a senior "Protected Deposit" and junior "Lock" tranches, a portfolio table, and timed withdrawals. Its architecture slide names NAV calculation and "tranched first-loss waterfalls".
- Yumi shows an LP vault funding purchases, with repayments flowing back.

**For Bollard:** cover both sides on camera. A lender deposits; a borrower draws through the nine checks. Then show the part competitors rarely show, a line under stress: Birch frozen for stale data, Cedar margin-called, and the waterfall.

### P7. Tranches alone are not novel to these judges; lead with the mechanism

**Evidence:** senior/junior structures are common in the Copilot corpus.
- Winners: Kormos (senior/junior), [Pencil Finance](https://colosseum.com/projects/explore/pencil-finance-1) (Cypherpunk, 4th Place RWAs, dual-tranche student loans), [Housd](https://colosseum.com/projects/explore/housd) (Frontier winner, C5, senior/junior real-estate debt).
- No award recorded: [Prism Protocol](https://colosseum.com/projects/explore/prism-protocol) (Frontier, Prime/Core/Alpha tranches).
- Results not yet announced: Crypto World's Fair entries close to Bollard include [Vanna Protocol](https://colosseum.com/projects/explore/vanna-protocol) (undercollateralized cross-margin credit), [Credit Markets](https://colosseum.com/projects/explore/credit-markets-1) (originator first-loss vaults) and [Tackt.xyz](https://colosseum.com/projects/explore/tackt.xyz) (portfolio-backed USDC credit for traders). Those results aren't out, so a missing award there means nothing.

**For Bollard:** "two tranches" is table stakes. What sets Bollard apart, all verifiable in the repo:
1. **Harbormaster can only tighten.** No instruction lets its key loosen anything (test `harbormaster_cannot_loosen`).
2. **Nine on-chain draw checks**, including "unsecured debt ≤ Fender's value" at every draw (test `each_draw_check_fails_with_its_own_error`).
3. **Stale data fails closed.** No attestation means no draws, and `crank` freezes the line.
4. **Durable-nonce guard plus a public timelock** on every loosening change. This is the Drift lesson (test `durable_nonce_guard_rejects_authority_instructions`).
5. **Lookthrough**: every line's live risk, public, with no login.

The positioning insight, all from research-facts: today's credit options on and off Solana are either fully collateralized (Kamino and Jupiter Lend, and even Maple's syrupUSDC book is 150.4% collateralized) or unsecured (Wildcat). Bollard sits in between: part-secured, with the unsecured part capped by first-loss capital and shown in public.

### P8. Founder-market fit carries real weight at Stage 2

**Evidence**
- Dev3pack Stage 2 names "founder-market fit" ([FAQ](https://hack.dev3pack.xyz/faq)).
- Colosseum lists "Omitting team background information" as a mistake. Its FAQ asks whether the team has "the right skills and experience to succeed in this market" ([colosseum.com/hackathon](https://colosseum.com/hackathon#h-faq-12)).
- Maddy (Solana Foundation) in Superteam's tips: judges ask "why are you and your team well-suited to continue developing the product?"
- Seibel's team questions: number of founders, a technical co-founder, how long you've known each other, full time or not.
- The [CrowdBrain](https://colosseum.com/projects/explore/crowdbrain) pitch (Frontier Grand Prize, $30,000, C5) names its founders.

**For Bollard:** the team writes this, not an agent. The video has no team scene because Dev3pack wants a demo. Team background goes in the form description, the README and pitch slide 9. Answer one question in your own words: why are we the people who know how trading-firm credit fails?

### P9. Show momentum: work done in the time available

**Evidence**
- Seibel: "I want to feel impressed with how much you've done in the period of time you've had to do it."
- Colosseum: judges may ask about progress after the hackathon, and updates "strengthen a submission by demonstrating momentum" ([workshop](https://blog.colosseum.com/perfecting-your-hackathon-submission/)).

**For Bollard:** the git history is the evidence. The first commit is dated 28 Nov 2026 21:45 IST. By 23:51 that night the scaffold (#9), the Anchor program with 15 LiteSVM tests (#10) and the docs (#11) were merged. The app, keeper and landing page follow as their PRs merge. List every PR in the README's before/during section with links. Don't add numbers we can't show.

### P10. Clear narration and legible frames beat production polish

**Evidence**
- Colosseum: "A clear and well-structured narrative is more valuable than professional video editing", and it warns against "overly flashy visuals with little substance" ([workshop](https://blog.colosseum.com/perfecting-your-hackathon-submission/)).
- Superteam DE: don't treat the video as "a hype montage" ([Superteam DE hackathon hub](https://superteamde.gitbook.io/superteamde/hackathon-hub/submission-and-pitching)).
- Graham: "Talk slowly and clearly", and "Don't talk and drive." Kevin Hale: slides must be "legible, simple, obvious", and "Screenshots are almost always illegible, complex, and non-obvious" unless cropped and captioned ([YC, Nov 2015](https://www.ycombinator.com/blog/how-to-design-a-better-pitch-deck)). Ralston: "more than 7 words on a slide is likely to be too many."

**For Bollard:**
- Record the screen first, then record narration separately to the cut. That avoids talking and driving.
- Zoom the browser so numbers read at 720p.
- Add one mono caption per scene, seven words or fewer.
- No music bed under narration, no stock footage, no AI voice.
- The Load design system already looks considered. Let the product be the visual.

### P11. Test every link before you submit

**Evidence:** Colosseum's mistakes list includes "Forgetting to grant judges access to google docs, pitch videos, github repos". Superteam DE's checklist: "Test every link, repo, video, and doc before submitting."

**For Bollard:** open the repo, live link, video and docs in a private window, signed out. Follow the full checklist in [assets-checklist.md](assets-checklist.md) §5.

### P12. What grand prizes have in common

| Project | Event and prize | What the submission showed (per Copilot summaries) |
|---|---|---|
| [Reflect Protocol](https://colosseum.com/projects/explore/reflect-protocol) | Radar Grand Prize, $50,000, C2 | A working swap with the on-chain settlement shown in an explorer |
| [TAPEDRIVE](https://colosseum.com/projects/explore/tapedrive) | Breakout Grand Prize, $50,000, C3 | A Solana-native primitive with a concrete cost claim ("~1,400 times cheaper", the team's claim) and real devnet CLI runs |
| [Unruggable](https://colosseum.com/projects/explore/unruggable-3) | Cypherpunk Grand Prize, $30,000, C4 | A real device signing, open-source code, self-reported traction |
| [CrowdBrain](https://colosseum.com/projects/explore/crowdbrain) | Frontier Grand Prize, $30,000, C5 | Live teleoperation of robot arms, with the founders named |

**The common thread:** something real and Solana-specific happens on screen, and there is one concrete claim the viewer can repeat. For Bollard, that claim is: **the risk engine can only tighten, and every line's risk is public.**

---

## 2. Five decisions this playbook drives

1. **One demo video, 2:40.** A 15-second opener, then the real app. No slides in the video ([demo-script.md](demo-script.md)).
2. **The differentiators are mechanisms, not adjectives.** Tighten-only Harbormaster, nine checks, fail-closed staleness, the durable-nonce guard with a timelock, and Lookthrough.
3. **Every number comes from research-facts.md, with its source on screen.** Demo values are labelled as test USDC on fictional devnet demo desks.
4. **Honesty is a feature.** One line in the video, a section in the README, and "What v0 cannot do" in the docs.
5. **The team writes the form text, team story and founder-market fit in its own words.** [assets-checklist.md](assets-checklist.md) gives outlines and questions, not paste-ready copy.

## 3. Sources

**Dev3pack**
- [hack.dev3pack.xyz/faq](https://hack.dev3pack.xyz/faq): rules, form, video, judging (read 29 Nov 2026)
- [hack.dev3pack.xyz](https://hack.dev3pack.xyz/): prizes and dates

**Colosseum**
- [Perfecting Your Hackathon Submission](https://blog.colosseum.com/perfecting-your-hackathon-submission/) (Colosseum co-founders' workshop, 8 May 2025)
- [How to Win a Colosseum Hackathon](https://blog.colosseum.com/how-to-win-a-colosseum-hackathon/) (20 Feb 2024)
- [Colosseum hackathon FAQ: How will submissions be judged?](https://colosseum.com/hackathon#h-faq-12)
- [Announcing the Winners of the Solana Breakout Hackathon](https://blog.colosseum.com/announcing-the-winners-of-the-solana-breakout-hackathon/) (2 Jul 2025)
- Colosseum Copilot project records (pitch and demo summaries), linked per project above

**Superteam and Solana judges**
- Superteam's past-hackathon-winners page (superteam.fun/build/past-hackathon-winners) was stuck in a 308 self-redirect loop on 28–29 Nov 2026. The [Wayback snapshot of 10 Aug 2026](http://web.archive.org/web/20260810103309/https://superteam.fun/build/past-hackathon-winners) shows the page shell, but its winners list loads client-side and didn't render. The page links its advice video, used above: [5 Pro-Tips to Win the Solana Hackathon](https://www.youtube.com/watch?v=SSYKC8RPoRE) ([summary on Solana Compass](https://solanacompass.com/learn/Superteam/5-pro-tips-to-win-the-solana-hackathon), Feb 2023, with Armani, Mert, Chase Barker, Maddy and others).
- [Superteam DE: Submission & Pitching](https://superteamde.gitbook.io/superteamde/hackathon-hub/submission-and-pitching)

**YC and investors**
- [Michael Seibel: How to Pitch Your Company](https://www.ycombinator.com/blog/how-to-pitch-your-company/) (19 Jul 2016)
- [Geoff Ralston: A Guide to Demo Day Presentations](https://www.ycombinator.com/blog/guide-to-demo-day-pitches/) (25 Jul 2016)
- [Kevin Hale: How to Design a Better Pitch Deck](https://www.ycombinator.com/blog/how-to-design-a-better-pitch-deck) (15 Nov 2015)
- [Paul Graham: How to Present to Investors](https://paulgraham.com/investors.html) (2006, rev. 2010)
