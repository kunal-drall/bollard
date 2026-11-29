/**
 * The Risk Council as a Squads v4 multisig, from the browser. The pool's
 * authority is the multisig's vault, so every council action is a proposal:
 * a member creates the vault transaction and its proposal (and approves it in
 * the same transaction), other members approve until the threshold, and any
 * member executes it, at which point the vault signs the inner bollard_v2
 * instructions. Executed proposals can be closed to return their rent.
 *
 * `@sqds/multisig` is loaded on demand, so only council views pay for it.
 */
import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionMessage,
  type AccountInfo,
  type Connection,
  type TransactionInstruction,
} from "@solana/web3.js";
import { v2 } from "@bollard/sdk";
import type { ProgramV2 } from "./program";

type Squads = typeof import("@sqds/multisig");
let squadsLib: Promise<Squads> | null = null;
export function loadSquads(): Promise<Squads> {
  squadsLib ??= import("@sqds/multisig");
  return squadsLib;
}

const big = (v: { toString(): string } | number | bigint) => BigInt(v.toString());

export type ProposalStatusKey = "none" | "draft" | "active" | "approved" | "rejected" | "executing" | "executed" | "cancelled";

export interface DecodedAction {
  programId: PublicKey;
  /** bollard_v2 instruction name (camelCase), or null for any other program. */
  name: string | null;
  args: Record<string, unknown>;
  /** Named accounts for bollard_v2 instructions (IDL order). */
  accounts: Record<string, PublicKey>;
  /** Other programs: a short description. */
  other: string | null;
}

export interface ProposalView {
  index: bigint;
  proposal: PublicKey;
  transaction: PublicKey;
  txExists: boolean;
  status: ProposalStatusKey;
  statusAt: number | null;
  approved: PublicKey[];
  rejected: PublicKey[];
  cancelled: PublicKey[];
  creator: PublicKey | null;
  actions: DecodedAction[];
  /** At or below the multisig's stale index: can no longer be approved or executed. */
  stale: boolean;
  /** Why execution would fail now, when known in advance (an account it creates already exists). */
  blocked: string | null;
}

export interface CouncilState {
  multisig: PublicKey;
  vault: PublicKey;
  threshold: number;
  members: PublicKey[];
  transactionIndex: bigint;
  staleTransactionIndex: bigint;
  rentCollector: PublicKey | null;
  timeLock: number;
  vaultLamports: number;
  proposals: ProposalView[];
}

/** How many of the most recent proposals to read. */
const RECENT = 12;

function decodeActions(program: ProgramV2, keys: PublicKey[], ixs: Array<{ programIdIndex: number; accountIndexes: ArrayLike<number>; data: ArrayLike<number> }>): DecodedAction[] {
  return ixs.map((ix) => {
    const programId = keys[ix.programIdIndex] ?? PublicKey.default;
    const accountKeys = Array.from(ix.accountIndexes, (i) => keys[i] ?? PublicKey.default);
    if (!programId.equals(v2.PROGRAM_ID_V2)) {
      let other = `Instruction for ${programId.toBase58().slice(0, 4)}…`;
      if (programId.equals(SystemProgram.programId)) other = "System Program transfer or account creation";
      return { programId, name: null, args: {}, accounts: {}, other };
    }
    try {
      // BorshInstructionCoder has decode (the coder interface only types encode). Pass hex:
      // decode compares with Buffer.equals, which a browser Uint8Array does not have.
      const coder = program.coder.instruction as unknown as { decode(data: string, encoding: "hex"): { name: string; data: unknown } | null };
      const hex = Array.from(ix.data, (b) => b.toString(16).padStart(2, "0")).join("");
      const decoded = coder.decode(hex, "hex");
      if (!decoded) throw new Error("undecodable");
      const def = program.idl.instructions.find((i) => i.name === decoded.name);
      const accounts: Record<string, PublicKey> = {};
      def?.accounts.forEach((a, i) => {
        if (accountKeys[i] && "name" in a) accounts[a.name] = accountKeys[i]!;
      });
      return { programId, name: decoded.name, args: decoded.data as Record<string, unknown>, accounts, other: null };
    } catch {
      return { programId, name: null, args: {}, accounts: {}, other: "bollard_v2 instruction (could not decode)" };
    }
  });
}

/** Multisig, vault balance and the most recent proposals with their decoded instructions. */
export async function fetchCouncil(connection: Connection, program: ProgramV2): Promise<CouncilState | null> {
  const cfg = v2.DEVNET_V2.council;
  if (!cfg) return null;
  const sq = await loadSquads();
  const [msInfo, vaultInfo] = await connection.getMultipleAccountsInfo([cfg.multisig, cfg.vault], "confirmed");
  if (!msInfo) return null;
  const [ms] = sq.accounts.Multisig.fromAccountInfo(msInfo as AccountInfo<Buffer>);
  const txIndex = big(ms.transactionIndex);
  const staleIndex = big(ms.staleTransactionIndex);
  const indices: bigint[] = [];
  for (let i = txIndex; i >= BigInt(1) && indices.length < RECENT; i -= BigInt(1)) indices.push(i);
  const proposalPdas = indices.map((i) => sq.getProposalPda({ multisigPda: cfg.multisig, transactionIndex: i })[0]);
  const txPdas = indices.map((i) => sq.getTransactionPda({ multisigPda: cfg.multisig, index: i })[0]);
  const infos = indices.length ? await connection.getMultipleAccountsInfo([...proposalPdas, ...txPdas], "confirmed") : [];
  const proposals: ProposalView[] = indices.map((index, k) => {
    const pInfo = infos[k];
    const tInfo = infos[indices.length + k];
    let status: ProposalStatusKey = "none";
    let statusAt: number | null = null;
    let approved: PublicKey[] = [];
    let rejected: PublicKey[] = [];
    let cancelled: PublicKey[] = [];
    if (pInfo) {
      const [p] = sq.accounts.Proposal.fromAccountInfo(pInfo as AccountInfo<Buffer>);
      status = p.status.__kind.toLowerCase() as ProposalStatusKey;
      const ts = (p.status as unknown as { timestamp?: { toString(): string } }).timestamp;
      statusAt = ts ? Number(ts.toString()) : null;
      approved = p.approved;
      rejected = p.rejected;
      cancelled = p.cancelled;
    }
    let creator: PublicKey | null = null;
    let actions: DecodedAction[] = [];
    if (tInfo) {
      try {
        const [t] = sq.accounts.VaultTransaction.fromAccountInfo(tInfo as AccountInfo<Buffer>);
        creator = t.creator;
        actions = decodeActions(program, t.message.accountKeys, t.message.instructions);
      } catch {
        actions = [];
      }
    }
    return {
      index,
      proposal: proposalPdas[k]!,
      transaction: txPdas[k]!,
      txExists: !!tInfo,
      status,
      statusAt,
      approved,
      rejected,
      cancelled,
      creator,
      actions,
      stale: index <= staleIndex,
      blocked: null,
    };
  });

  // An approval or queued change fixes the address of the account it creates when it is
  // proposed. If another proposal created that account first, this one can no longer execute.
  const creates: Array<{ p: ProposalView; key: PublicKey; what: string }> = [];
  for (const p of proposals) {
    if (!p.txExists || p.status === "executed" || p.status === "cancelled" || p.status === "rejected") continue;
    for (const a of p.actions) {
      if (a.name === "approveLine" && a.accounts.line) creates.push({ p, key: a.accounts.line, what: "the line it would open already exists" });
      if (a.name === "queueChange" && a.accounts.change) creates.push({ p, key: a.accounts.change, what: "the change slot it would use is taken" });
      if (a.name === "openLine" && a.accounts.line) creates.push({ p, key: a.accounts.line, what: "the line it would open already exists" });
    }
  }
  if (creates.length) {
    const exist = await connection.getMultipleAccountsInfo(creates.map((c) => c.key), "confirmed");
    creates.forEach((c, i) => {
      if (exist[i] && !c.p.blocked) c.p.blocked = `It can no longer execute: ${c.what}. Cancel it and propose again.`;
    });
  }

  return {
    multisig: cfg.multisig,
    vault: cfg.vault,
    threshold: ms.threshold,
    members: ms.members.map((m) => m.key),
    transactionIndex: txIndex,
    staleTransactionIndex: staleIndex,
    rentCollector: ms.rentCollector ?? null,
    timeLock: ms.timeLock,
    vaultLamports: vaultInfo?.lamports ?? 0,
    proposals,
  };
}

/** The serialized size a transaction with these instructions would have (null if it does not fit). */
function txSize(payer: PublicKey, ixs: TransactionInstruction[]): number | null {
  try {
    const tx = new Transaction({ feePayer: payer, blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 0 }).add(...ixs);
    const msg = tx.serializeMessage();
    const signers = tx.compileMessage().header.numRequiredSignatures;
    return msg.length + 1 + 64 * signers;
  } catch {
    return null;
  }
}

const MAX_TX = 1232;

/**
 * Instructions that create proposal `index` for `inner`, executed by the vault, and
 * approve it as the creating member. Returns one batch, or two when the vault
 * transaction is too large to share a transaction with the proposal.
 */
export async function proposeBatches(
  connection: Connection,
  member: PublicKey,
  inner: TransactionInstruction[],
  memo: string,
): Promise<{ index: bigint; batches: TransactionInstruction[][] }> {
  const cfg = v2.DEVNET_V2.council;
  if (!cfg) throw new Error("No Squads council is configured.");
  const sq = await loadSquads();
  const ms = await sq.accounts.Multisig.fromAccountAddress(connection, cfg.multisig, "confirmed");
  const index = big(ms.transactionIndex) + BigInt(1);
  const message = new TransactionMessage({
    payerKey: cfg.vault,
    // Squads ignores the inner blockhash; the vault transaction executes later.
    recentBlockhash: PublicKey.default.toBase58(),
    instructions: inner,
  });
  const create = sq.instructions.vaultTransactionCreate({
    multisigPda: cfg.multisig,
    transactionIndex: index,
    creator: member,
    rentPayer: member,
    vaultIndex: cfg.vaultIndex,
    ephemeralSigners: 0,
    transactionMessage: message,
    memo: memo.slice(0, 60),
  });
  const propose = sq.instructions.proposalCreate({ multisigPda: cfg.multisig, transactionIndex: index, creator: member });
  const approve = sq.instructions.proposalApprove({ multisigPda: cfg.multisig, transactionIndex: index, member });
  const one = [create, propose, approve];
  const size = txSize(member, one);
  if (size !== null && size <= MAX_TX) return { index, batches: [one] };
  return { index, batches: [[create], [propose, approve]] };
}

export async function approveIx(member: PublicKey, index: bigint): Promise<TransactionInstruction> {
  const cfg = v2.DEVNET_V2.council!;
  const sq = await loadSquads();
  return sq.instructions.proposalApprove({ multisigPda: cfg.multisig, transactionIndex: index, member });
}

export async function rejectIx(member: PublicKey, index: bigint): Promise<TransactionInstruction> {
  const cfg = v2.DEVNET_V2.council!;
  const sq = await loadSquads();
  return sq.instructions.proposalReject({ multisigPda: cfg.multisig, transactionIndex: index, member });
}

/** Vote to cancel an approved proposal that has not executed (threshold votes cancel it). */
export async function cancelIx(member: PublicKey, index: bigint): Promise<TransactionInstruction> {
  const cfg = v2.DEVNET_V2.council!;
  const sq = await loadSquads();
  return sq.instructions.proposalCancel({ multisigPda: cfg.multisig, transactionIndex: index, member });
}

export async function executeIx(connection: Connection, member: PublicKey, index: bigint): Promise<TransactionInstruction> {
  const cfg = v2.DEVNET_V2.council!;
  const sq = await loadSquads();
  const { instruction } = await sq.instructions.vaultTransactionExecute({ connection, multisigPda: cfg.multisig, transactionIndex: index, member });
  return instruction;
}

/** Close an executed, rejected or cancelled proposal's accounts; the rent goes to the multisig's rent collector. */
export async function closeIx(rentCollector: PublicKey, index: bigint): Promise<TransactionInstruction> {
  const cfg = v2.DEVNET_V2.council!;
  const sq = await loadSquads();
  return sq.instructions.vaultTransactionAccountsClose({ multisigPda: cfg.multisig, rentCollector, transactionIndex: index });
}

export function fundVaultIx(from: PublicKey, lamports: number): TransactionInstruction {
  const cfg = v2.DEVNET_V2.council!;
  return SystemProgram.transfer({ fromPubkey: from, toPubkey: cfg.vault, lamports });
}

