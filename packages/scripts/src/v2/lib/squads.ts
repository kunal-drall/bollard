/**
 * The Risk Council as a Squads v4 multisig. Every council action in the v2 setup goes
 * through `Council.execute`: create the vault transaction and its proposal, approve it
 * with two members, execute it (the vault PDA signs the inner bollard_v2 instructions),
 * then close the transaction and proposal accounts so their rent returns to the rent
 * collector (the deployer, who paid it).
 */
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
} from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { send } from "../../lib/tx";

const { Permissions } = multisig.types;

export interface CouncilKeys {
  /** Member 1: also the fee payer, proposal creator, rent payer and rent collector. */
  deployer: Keypair;
  /** Members 2 and 3 (keys/v2/council-1.json, council-2.json). */
  others: Keypair[];
  /** One-time key the multisig PDA is derived from (keys/v2/squads-create-key.json). */
  createKey: Keypair;
}

type ProposalState = "none" | "draft" | "active" | "approved" | "executing" | "executed" | "rejected" | "cancelled";

const big = (v: { toString(): string }) => BigInt(v.toString());

export class Council {
  readonly multisigPda: PublicKey;
  readonly vault: PublicKey;
  /** Proposals executed by this process (index, label, signature). */
  readonly log: Array<{ index: bigint; label: string; signature: string }> = [];

  constructor(
    readonly connection: Connection,
    readonly keys: CouncilKeys,
    readonly threshold = 2,
  ) {
    this.multisigPda = multisig.getMultisigPda({ createKey: keys.createKey.publicKey })[0];
    this.vault = multisig.getVaultPda({ multisigPda: this.multisigPda, index: 0 })[0];
  }

  get members(): Keypair[] {
    return [this.keys.deployer, ...this.keys.others];
  }

  /** Create the multisig if it does not exist (2-of-3, no time lock, autonomous). Returns true if created. */
  async ensure(): Promise<boolean> {
    const info = await this.connection.getAccountInfo(this.multisigPda, "confirmed");
    if (info) {
      const ms = await multisig.accounts.Multisig.fromAccountAddress(this.connection, this.multisigPda, "confirmed");
      const want = this.members.map((m) => m.publicKey.toBase58()).sort();
      const have = ms.members.map((m) => m.key.toBase58()).sort();
      if (ms.threshold !== this.threshold || want.join() !== have.join()) {
        throw new Error(
          `Multisig ${this.multisigPda.toBase58()} exists with threshold ${ms.threshold} and members ${have.join(", ")}, not the keys under keys/v2`,
        );
      }
      return false;
    }
    const [programConfig] = multisig.getProgramConfigPda({});
    const cfg = await multisig.accounts.ProgramConfig.fromAccountAddress(this.connection, programConfig, "confirmed");
    const ix = multisig.instructions.multisigCreateV2({
      treasury: cfg.treasury,
      createKey: this.keys.createKey.publicKey,
      creator: this.keys.deployer.publicKey,
      multisigPda: this.multisigPda,
      configAuthority: null,
      threshold: this.threshold,
      members: this.members.map((m) => ({ key: m.publicKey, permissions: Permissions.all() })),
      timeLock: 0,
      rentCollector: this.keys.deployer.publicKey,
      memo: "Bollard v2 Risk Council (devnet demo)",
    });
    await send(this.connection, "create Squads multisig (2-of-3)", [ix], this.keys.deployer, [this.keys.createKey]);
    return true;
  }

  private async transactionIndex(): Promise<bigint> {
    const ms = await multisig.accounts.Multisig.fromAccountAddress(this.connection, this.multisigPda, "confirmed");
    return big(ms.transactionIndex);
  }

  private async proposalState(index: bigint): Promise<{ state: ProposalState; approved: PublicKey[] }> {
    const [pda] = multisig.getProposalPda({ multisigPda: this.multisigPda, transactionIndex: index });
    const info = await this.connection.getAccountInfo(pda, "confirmed");
    if (!info) return { state: "none", approved: [] };
    const [p] = multisig.accounts.Proposal.fromAccountInfo(info);
    return { state: p.status.__kind.toLowerCase() as ProposalState, approved: p.approved };
  }

  private async approveAll(index: bigint, already: PublicKey[]): Promise<void> {
    let count = already.length;
    for (const m of this.members) {
      if (count >= this.threshold) return;
      if (already.some((k) => k.equals(m.publicKey))) continue;
      const ix = multisig.instructions.proposalApprove({
        multisigPda: this.multisigPda,
        transactionIndex: index,
        member: m.publicKey,
      });
      await send(this.connection, `  approve #${index} (${m.publicKey.toBase58().slice(0, 4)}…)`, [ix], this.keys.deployer, [m]);
      count++;
    }
  }

  private async executeIndex(index: bigint, label: string, computeUnits: number): Promise<string> {
    const { instruction } = await multisig.instructions.vaultTransactionExecute({
      connection: this.connection,
      multisigPda: this.multisigPda,
      transactionIndex: index,
      member: this.keys.deployer.publicKey,
    });
    const sig = await send(
      this.connection,
      `  execute #${index} ${label}`,
      [ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnits }), instruction],
      this.keys.deployer,
    );
    this.log.push({ index, label, signature: sig });
    await this.close(index);
    return sig;
  }

  /** Close an executed (or cancelled) transaction's accounts so the rent comes back. */
  private async close(index: bigint): Promise<void> {
    const [txPda] = multisig.getTransactionPda({ multisigPda: this.multisigPda, index });
    if (!(await this.connection.getAccountInfo(txPda, "confirmed"))) return;
    const ix = multisig.instructions.vaultTransactionAccountsClose({
      multisigPda: this.multisigPda,
      rentCollector: this.keys.deployer.publicKey,
      transactionIndex: index,
    });
    try {
      await send(this.connection, `  close #${index} (rent back)`, [ix], this.keys.deployer);
    } catch (e) {
      console.warn(`  !!  could not close proposal #${index}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Finish a proposal a previous run left open (created, not executed): approve and
   * execute it; if it no longer executes, cancel it with two members and reclaim the rent.
   */
  async resumePending(): Promise<void> {
    const index = await this.transactionIndex();
    if (index === BigInt(0)) return;
    const { state, approved } = await this.proposalState(index);
    const [txPda] = multisig.getTransactionPda({ multisigPda: this.multisigPda, index });
    const txExists = !!(await this.connection.getAccountInfo(txPda, "confirmed"));
    if (state === "executed" || state === "cancelled" || state === "rejected") {
      if (txExists) await this.close(index);
      return;
    }
    if (!txExists) return;
    console.log(`  resuming council proposal #${index} (${state}) left by an earlier run`);
    if (state === "none") {
      await send(
        this.connection,
        `  propose #${index}`,
        [multisig.instructions.proposalCreate({ multisigPda: this.multisigPda, transactionIndex: index, creator: this.keys.deployer.publicKey })],
        this.keys.deployer,
      );
    }
    try {
      if (state !== "approved") await this.approveAll(index, approved);
      await this.executeIndex(index, "(resumed)", 400_000);
    } catch (e) {
      console.warn(`  !!  proposal #${index} no longer executes (${e instanceof Error ? e.message : String(e)}); cancelling it`);
      for (const m of this.members.slice(0, this.threshold)) {
        await send(
          this.connection,
          `  cancel #${index}`,
          [multisig.instructions.proposalCancel({ multisigPda: this.multisigPda, transactionIndex: index, member: m.publicKey })],
          this.keys.deployer,
          [m],
        );
      }
      await this.close(index);
    }
  }

  /**
   * Run `ixs` as the council: one vault transaction holding every instruction, so they
   * execute atomically with the vault PDA as signer. Returns the execute signature.
   */
  async execute(label: string, ixs: TransactionInstruction[], opts: { computeUnits?: number } = {}): Promise<string> {
    const index = (await this.transactionIndex()) + BigInt(1);
    const message = new TransactionMessage({
      payerKey: this.vault,
      // Squads ignores the inner blockhash; the vault transaction is executed later.
      recentBlockhash: PublicKey.default.toBase58(),
      instructions: ixs,
    });
    const deployer = this.keys.deployer.publicKey;
    const create = multisig.instructions.vaultTransactionCreate({
      multisigPda: this.multisigPda,
      transactionIndex: index,
      creator: deployer,
      rentPayer: deployer,
      vaultIndex: 0,
      ephemeralSigners: 0,
      transactionMessage: message,
      memo: label.slice(0, 60),
    });
    const propose = multisig.instructions.proposalCreate({ multisigPda: this.multisigPda, transactionIndex: index, creator: deployer });
    const approve = multisig.instructions.proposalApprove({ multisigPda: this.multisigPda, transactionIndex: index, member: deployer });
    console.log(`  council #${index}: ${label}`);
    try {
      await send(this.connection, `  propose #${index} + approve (member 1)`, [create, propose, approve], this.keys.deployer);
    } catch (e) {
      // A large message may not fit next to the proposal: send them separately.
      if (!/too large|encoding overruns|exceeds/i.test(String(e))) throw e;
      await send(this.connection, `  create vault transaction #${index}`, [create], this.keys.deployer);
      await send(this.connection, `  propose #${index} + approve (member 1)`, [propose, approve], this.keys.deployer);
    }
    await this.approveAll(index, [deployer]);
    return this.executeIndex(index, label, opts.computeUnits ?? 400_000);
  }

  /** SOL top-up for the vault, which pays the rent of every account a council instruction creates. */
  async fundVault(payer: Keypair, minLamports: number): Promise<number> {
    const have = await this.connection.getBalance(this.vault, "confirmed");
    if (have >= minLamports) return 0;
    const add = minLamports - have;
    await send(
      this.connection,
      `fund council vault ${(add / 1e9).toFixed(4)} SOL`,
      [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: this.vault, lamports: add })],
      payer,
    );
    return add;
  }
}
