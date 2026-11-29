/**
 * Simulation-first sending. Every action:
 *   1. builds its instructions,
 *   2. simulates against devnet and stops with a plain-language reason if the
 *      program would reject it (nothing reaches the wallet),
 *   3. asks the wallet to sign and send,
 *   4. waits for `confirmed`, then refreshes the affected reads.
 * A toast follows each step and links the transaction on Solana Explorer.
 */
import { useCallback, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ComputeBudgetProgram, Transaction, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import { TxFailure, explainError, type FriendlyError } from "./errors";
import { invalidate } from "./store";
import { useToast } from "./toast";
import { useWalletModal } from "./wallet-modal";

export interface TxSpec {
  /** Action name, used in toasts and on the pending button ("Deposit"). */
  label: string;
  /** The instructions to send. Required unless `prebuilt` is given. */
  build?: () => Promise<TransactionInstruction[]>;
  /** Toast title once confirmed ("Deposited 1,000.00 USDC into Senior"). */
  success: string;
  /** Query key prefixes to refresh after confirmation. Defaults to every chain read. */
  invalidate?: string[];
  /** Turns failures into plain language (defaults to the v1 program's errors). */
  explain?: (e: unknown, logs?: string[] | null) => FriendlyError;
  /** Compute unit limit, prepended as a ComputeBudget instruction (default: the runtime's 200,000). */
  computeUnits?: number;
  /**
   * A transaction a server key already partly signed, with its blockhash. Used
   * instead of `build`; the wallet adds its signature as the fee payer.
   */
  prebuilt?: () => Promise<{ tx: Transaction; lastValidBlockHeight: number }>;
}

const ALL_READS = ["pool:", "lines:", "changes:", "positions:", "activity:", "line-history:", "v2:"];

export function useTx() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, signTransaction } = useWallet();
  const { show, update } = useToast();
  const { setOpen } = useWalletModal();
  const [pending, setPending] = useState<string | null>(null);

  const run = useCallback(
    async (spec: TxSpec): Promise<string | null> => {
      if (!publicKey) {
        setOpen(true);
        return null;
      }
      setPending(spec.label);
      const id = show({ tone: "pending", title: `${spec.label}: checking`, body: "Simulating on devnet before you sign." });
      const explain = spec.explain ?? explainError;
      try {
        let tx: Transaction;
        let blockhash: string;
        let lastValidBlockHeight: number;
        if (spec.prebuilt) {
          const pre = await spec.prebuilt();
          tx = pre.tx;
          blockhash = tx.recentBlockhash!;
          lastValidBlockHeight = pre.lastValidBlockHeight;
        } else {
          if (!spec.build) throw new Error("Nothing to send: the action has no instructions.");
          const ixs = await spec.build();
          if (spec.computeUnits) ixs.unshift(ComputeBudgetProgram.setComputeUnitLimit({ units: spec.computeUnits }));
          ({ blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed"));
          tx = new Transaction({ feePayer: publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
        }

        const sim = await connection.simulateTransaction(new VersionedTransaction(tx.compileMessage()), {
          sigVerify: false,
          replaceRecentBlockhash: true,
          commitment: "confirmed",
        });
        if (sim.value.err) throw new TxFailure(explain(sim.value.err, sim.value.logs));

        update(id, { title: `${spec.label}: approve in your wallet`, body: "Simulation passed. Nothing is sent until you approve." });
        // Sign in the wallet, then broadcast through this app's devnet connection, so
        // the transaction lands on devnet whatever network the wallet itself is set to.
        // Wallets without signTransaction fall back to their own send.
        let signature: string;
        if (signTransaction) {
          const signed = await signTransaction(tx);
          signature = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: true, maxRetries: 3 });
        } else {
          signature = await sendTransaction(tx, connection, { skipPreflight: true, maxRetries: 3 });
        }
        update(id, { title: `${spec.label}: confirming`, body: "Sent to devnet.", signature });

        const conf = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
        if (conf.value.err) {
          const landed = await connection
            .getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" })
            .catch(() => null);
          const f = explain(conf.value.err, landed?.meta?.logMessages ?? null);
          update(id, { tone: "error", title: f.title, body: `${f.detail} The transaction landed and failed; no state changed.`, signature });
          return null;
        }

        update(id, { tone: "ok", title: spec.success, body: undefined, signature });
        const keys = spec.invalidate ?? ALL_READS;
        invalidate(...keys);
        // A second pass catches RPC nodes that lag the confirmation.
        setTimeout(() => invalidate(...keys), 3500);
        return signature;
      } catch (e) {
        const f = explain(e);
        update(id, { tone: "error", title: f.title, body: f.detail });
        return null;
      } finally {
        setPending(null);
      }
    },
    [connection, publicKey, sendTransaction, signTransaction, show, update, setOpen],
  );

  return { run, pending, busy: pending !== null };
}
