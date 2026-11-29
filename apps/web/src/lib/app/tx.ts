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
import { Transaction, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import { TxFailure, explainError } from "./errors";
import { invalidate } from "./store";
import { useToast } from "./toast";
import { useWalletModal } from "./wallet-modal";

export interface TxSpec {
  /** Action name, used in toasts and on the pending button ("Deposit"). */
  label: string;
  build: () => Promise<TransactionInstruction[]>;
  /** Toast title once confirmed ("Deposited 1,000.00 USDC into Senior"). */
  success: string;
  /** Query key prefixes to refresh after confirmation. Defaults to every chain read. */
  invalidate?: string[];
}

const ALL_READS = ["pool:", "lines:", "changes:", "positions:", "activity:", "line-history:"];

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
      try {
        const ixs = await spec.build();
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
        const tx = new Transaction({ feePayer: publicKey, blockhash, lastValidBlockHeight }).add(...ixs);

        const sim = await connection.simulateTransaction(new VersionedTransaction(tx.compileMessage()), {
          sigVerify: false,
          replaceRecentBlockhash: true,
          commitment: "confirmed",
        });
        if (sim.value.err) throw new TxFailure(explainError(sim.value.err, sim.value.logs));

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
          const f = explainError(conf.value.err, landed?.meta?.logMessages ?? null);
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
        const f = explainError(e);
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
