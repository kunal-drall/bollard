"use client";

import { useCallback } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction, VersionedTransaction, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { v2 } from "@bollard/sdk";
import { TxFailure } from "../errors";
import { useQuery } from "../store";
import { useTx } from "../tx";
import { useToast } from "../toast";
import { explainErrorV2 } from "./errors";
import { useProgramV2 } from "./hooks";
import { councilIsSquads, rolesV2, type PoolBundleV2 } from "./models";
import { fetchCouncil, proposeBatches, type CouncilState, type DecodedAction } from "./squads";

export function useCouncil() {
  const { connection } = useConnection();
  const program = useProgramV2();
  return useQuery<CouncilState | null>(v2.DEVNET_V2.council ? "v2:council" : null, () => fetchCouncil(connection, program), { interval: 20_000 });
}

/**
 * Simulate council instructions as if the vault had signed them (signatures are
 * not verified in simulation), so a proposal that would fail on execution is
 * caught before it is created.
 */
async function simulateAsAuthority(connection: Connection, authority: PublicKey, ixs: TransactionInstruction[]): Promise<void> {
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: authority, blockhash, lastValidBlockHeight: 0 }).add(...ixs);
  const sim = await connection.simulateTransaction(new VersionedTransaction(tx.compileMessage()), {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
  });
  if (sim.value.err) {
    const raw = JSON.stringify(sim.value.err);
    if (/AccountNotFound|InsufficientFunds/i.test(raw) || sim.value.logs?.some((l) => /insufficient lamports/i.test(l))) {
      throw new TxFailure({
        title: "The council vault needs SOL",
        detail: "The vault pays the rent of the accounts council actions create. Fund it from this page, then propose again.",
      });
    }
    const f = explainErrorV2(sim.value.err, sim.value.logs);
    throw new TxFailure({ ...f, title: `The council action would fail: ${f.title.charAt(0).toLowerCase()}${f.title.slice(1)}` });
  }
}

export type CouncilMode = "direct" | "squads" | "none";

/**
 * Run a Risk Council action. When the connected wallet is the pool authority it signs
 * directly; when the authority is the Squads vault and the wallet is a member, the
 * action becomes a proposal (created and approved by this member in one go, or in two
 * transactions when it is large). Returns the signature (direct) or the proposal index.
 */
export function useCouncilAction(pool: PoolBundleV2 | undefined) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const { show } = useToast();
  const roles = rolesV2(pool, publicKey);
  const mode: CouncilMode = !pool || !publicKey ? "none" : roles.includes("council") ? "direct" : roles.includes("member") && councilIsSquads(pool) ? "squads" : "none";

  const act = useCallback(
    async (label: string, build: (authority: PublicKey) => Promise<TransactionInstruction[]>, success: string): Promise<string | bigint | null> => {
      if (!pool || !publicKey) return null;
      if (mode === "direct") return run({ label, build: () => build(publicKey), success, explain: explainErrorV2 });
      if (mode !== "squads") return null;
      const authority = pool.account.authority;
      let batches: TransactionInstruction[][];
      let index: bigint;
      try {
        const inner = await build(authority);
        await simulateAsAuthority(connection, authority, inner);
        ({ index, batches } = await proposeBatches(connection, publicKey, inner, label));
      } catch (e) {
        const f = explainErrorV2(e);
        show({ tone: "error", title: f.title, body: `${f.detail} No proposal was created.` });
        return null;
      }
      for (let i = 0; i < batches.length; i++) {
        const last = i === batches.length - 1;
        const sig = await run({
          label: batches.length > 1 ? `Propose #${index} (${i + 1} of ${batches.length})` : `Propose #${index}`,
          build: async () => batches[i]!,
          success: last ? `Proposal #${index} created and approved by you: ${success}` : `Proposal #${index}: transaction stored`,
          explain: explainErrorV2,
          invalidate: ["v2:council"],
        });
        if (!sig) return null;
      }
      return index;
    },
    [pool, publicKey, mode, run, connection, show],
  );

  return { act, mode, busy };
}

/** Plain text for an instruction inside a proposal. */
export function describeAction(
  a: DecodedAction,
  ctx: {
    poolLabel: (pool: string) => string | null;
    lineName: (line: string) => string | null;
    appName: (app: string) => string | null;
    assetName: (asset: string) => string | null;
  },
): string {
  if (!a.name) return a.other ?? "Instruction";
  const acc = (k: string) => a.accounts[k]?.toBase58() ?? "";
  const short = (k: string) => `${k.slice(0, 4)}…${k.slice(-4)}`;
  const line = () => ctx.lineName(acc("line")) ?? `line ${short(acc("line"))}`;
  const where = ctx.poolLabel(acc("pool"));
  const sfx = where ? ` (${where})` : "";
  const arg = (k: string) => a.args[k] as { toString(): string } | undefined;
  switch (a.name) {
    case "approveLine":
      return `Approve ${ctx.appName(acc("application")) ?? `application ${short(acc("application"))}`}${sfx}`;
    case "rejectLine":
      return `Reject ${ctx.appName(acc("application")) ?? `application ${short(acc("application"))}`}${sfx}`;
    case "councilRestore":
      return `Restore ${line()} from its freeze${sfx}`;
    case "declareDefault":
      return `Declare ${line()} in default and seize its collateral${sfx}`;
    case "queueChange": {
      const kind = v2.changeKindKeyV2(a.args.kind as Record<string, unknown>);
      const target = acc("target");
      const name = ctx.lineName(target) ?? ctx.assetName(target) ?? short(target);
      return `Queue ${v2.changeKindLabelV2(kind).toLowerCase()} for ${name} (value ${arg("value")?.toString() ?? "?"})${sfx}`;
    }
    case "cancelChange":
      return `Cancel queued change ${short(acc("change"))}${sfx}`;
    case "setPaused":
      return `Set deposits ${a.args.deposits ? "paused" : "open"} and draws ${a.args.draws ? "paused" : "open"}${sfx}`;
    case "tighten": {
      const act = Number(a.args.action);
      return `${act === 0 ? "Freeze" : act === 1 ? `Cut the available factor of` : "Margin-call"} ${line()}${act === 1 ? ` to ${(Number(a.args.value) / 100).toFixed(0)}%` : ""}${sfx}`;
    }
    case "tightenAsset":
      return `Tighten collateral asset ${ctx.assetName(acc("asset")) ?? short(acc("asset"))}${sfx}`;
    case "addCollateralAsset":
      return `Register a collateral asset (mint ${short(acc("mint"))})${sfx}`;
    case "setShareMetadata":
      return `Set share token metadata${sfx}`;
    case "gateFender":
      return `Gate Fender through Token ACL${sfx}`;
    case "recordRecovery":
      return `Record the sale of seized collateral${sfx}`;
    case "withdrawFees":
      return `Withdraw protocol fees${sfx}`;
    case "removeRole":
      return `Remove the ${Number(a.args.role) === 0 ? "guardian" : "Harbormaster"}${sfx}`;
    case "openLine":
      return `Open a line directly${sfx}`;
    default:
      return `${a.name}${sfx}`;
  }
}
