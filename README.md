# Bollard

**Credit lines for Solana.** USDC credit lines for trading firms, with every line's risk public.

Lenders deposit USDC into one pool and choose a token: **Senior** (`blUSDC`), protected and built to be usable as collateral elsewhere, or **Fender** (`bfUSDC`), which takes losses first and earns the residual. Vetted trading firms draw part-secured credit lines whose rules are enforced on-chain. A risk engine called **Harbormaster** posts signed attestations and can only *tighten* a line. Every loosening change waits on a public timelock. **Lookthrough** shows every line's live risk.

> Devnet prototype built for the Dev3pack Global Hackathon. Test USDC only. The borrowers in the demo pool are fictional "demo desks". Not audited.

## Live

| | |
|---|---|
| App | https://app.bollard.credit |
| Landing | https://bollard.credit/about |
| Docs | https://bollard.credit/docs |
| Program (devnet) | [`CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi`](https://explorer.solana.com/address/CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi?cluster=devnet) |
| Demo pool (devnet) | [`GXYGjWUpDhFeF7A1X4yR3RYv6bFVqMGHo9gC1L24MuNQ`](https://explorer.solana.com/address/GXYGjWUpDhFeF7A1X4yR3RYv6bFVqMGHo9gC1L24MuNQ?cluster=devnet) |

Try it: connect Phantom, Solflare or Backpack on devnet, get test USDC at `/faucet`, deposit into Fender or Senior, then open Lookthrough.

## What the program enforces

- **Two tranches, one order of loss.** Senior accrues its target rate; Fender keeps the residual. Pool value is computed on-chain, so a loss lands on Fender before Senior without anyone deciding it.
- **Every draw check on-chain**, each with its own error: line active, before maturity, draws not paused, within limit × available factor, collateral ratio, fresh attestation, equity covenant, unsecured exposure no larger than Fender, cash buffer. Drawn USDC can only go to the line's allowlisted wallet.
- **Harbormaster can only tighten**: freeze, cut the available limit (floor 20%), margin-call. It cannot loosen anything, move funds or liquidate.
- **Loosening is slow and public.** Raising a limit or restoring a factor is a `PendingChange` that executes only after the timelock.
- **Durable-nonce guard.** Authority and keeper instructions fail if the transaction starts with `AdvanceNonceAccount`, the path used to drain Drift in April 2026.
- **Memo-backed reports.** Each attestation carries its JSON report in a Memo instruction; the program stores its sha256, so anyone can verify a report against the chain.

## Architecture

```
programs/bollard        Anchor 1.0.2 program: 18 instructions, LiteSVM tests
packages/sdk            @bollard/sdk: IDL, PDAs, pool math mirroring the program, devnet config
packages/scripts        seed (demo pool), Harbormaster tick, read-only checker
apps/web                Next.js 16: app (app.bollard.credit), landing (/about), docs (/docs), faucet + status APIs
.github/workflows       Harbormaster tick every 10 minutes
SPEC.md                 build contract; docs/dev/program-notes.md lists where the program differs
```

Hosts: `bollard.credit` redirects to `app.bollard.credit`; `src/proxy.ts` rewrites app-host paths onto `/app/*`.

## Run locally

```bash
pnpm install
source tools/env.sh                 # Solana CLI on PATH, macOS SDK pin for host Rust
anchor build && cargo test -p bollard
pnpm dev                            # http://localhost:3000 -> /app
```

Devnet scripts (deployer keypair at `~/.config/solana/id.json`; demo keys are generated under `keys/`, which is gitignored):

```bash
pnpm seed                           # create the demo pool and desks
pnpm harbormaster:tick              # attest, apply rules, crank
pnpm --filter @bollard/scripts check
```

## Built before vs during Dev3pack

- **Before the event:** market research and a protocol design brief (the thesis, competitor review, and the design of tranches, credit lines, Harbormaster and the security model).
- **During the event (28–29 Nov 2026):** all code in this repository, including the Anchor program and tests, the SDK and scripts, the devnet deployment and demo pool, the web app, the landing page and the docs. The git history starts on 28 Nov 2026.

## Roadmap

SOL and LST collateral priced through Pyth, Token ACL allowlisting for Fender, the Risk Council on a Squads multisig, read-only exchange-API connectors for Harbormaster, and an isolated Kamino market for Senior.

## License

See [LICENSE](LICENSE).
