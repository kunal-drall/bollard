/**
 * Turn wallet, RPC and program failures into plain language: what happened and
 * what to do about it. Program errors are mapped from the IDL codes (6000-6028).
 */
import { errorName, type BollardErrorName } from "@bollard/sdk";

export interface FriendlyError {
  title: string;
  detail: string;
  /** Program error name, when the failure came from Bollard. */
  name?: BollardErrorName;
  code?: number;
  logs?: string[];
}

const PROGRAM_ERRORS: Record<BollardErrorName, { title: string; detail: string }> = {
  Unauthorized: { title: "Not allowed for this wallet", detail: "Only the key the program expects can do this, such as the line's borrower or the Risk Council." },
  InvalidState: { title: "Not possible in the current state", detail: "The line or pool is not in a state that allows this. Refresh to see its current state." },
  InvalidParams: { title: "A value is out of range", detail: "Check the amounts and percentages and try again." },
  ZeroAmount: { title: "Amount too small", detail: "Enter an amount above zero. Very small amounts can round down to zero shares or USDC." },
  MathOverflow: { title: "Amount too large", detail: "The amount is too large for the program to compute." },
  InvalidTranche: { title: "Wrong tranche", detail: "Pick Senior or Fender." },
  WrongMint: { title: "Wrong token", detail: "That token account is not for the pool's test USDC." },
  DurableNonceForbidden: { title: "Durable nonce rejected", detail: "Authority actions cannot use a durable nonce. Send it as a normal transaction." },
  DepositsPaused: { title: "Deposits are paused", detail: "The Guardian or Risk Council paused deposits. Redemptions still work." },
  SubordinationBreached: { title: "Fender would fall below its minimum", detail: "This would leave Fender under its minimum share of pool value. Deposit less into Senior, add to Fender first, or redeem less Fender." },
  TrancheWipedOut: { title: "Tranche value is zero", detail: "This tranche has shares outstanding but no value left, so deposits into it are blocked." },
  InsufficientLiquidity: { title: "Not enough free cash", detail: "The pool does not hold enough free cash to pay this out. Redeem less or wait for repayments." },
  LineNotActive: { title: "Line is not Active", detail: "Only an Active line can draw or withdraw collateral." },
  LineMatured: { title: "Line has matured", detail: "A matured line can be repaid but not drawn." },
  DrawsPaused: { title: "Draws are paused", detail: "The Guardian or Risk Council paused draws for the whole pool." },
  ExceedsAvailableLimit: { title: "Over the available limit", detail: "Principal would exceed the limit times the available factor. Draw less." },
  InsufficientCollateral: { title: "Collateral too low", detail: "Collateral would fall below the minimum ratio. Post collateral first, or draw or withdraw less." },
  StaleAttestation: { title: "Attestation is stale", detail: "The last Harbormaster attestation is older than the pool allows. Draws resume after a fresh attestation." },
  EquityCovenantBreached: { title: "Equity below covenant", detail: "The last attested equity is under the line's covenant minimum." },
  ExceedsFenderCover: { title: "Unsecured amount exceeds Fender", detail: "The unsecured part of this line would be larger than Fender's value. Post more collateral or draw less." },
  BelowCashBuffer: { title: "Pool cash buffer", detail: "This would take the pool's free cash below its buffer. Try a smaller amount." },
  InvalidDrawDestination: { title: "Wrong destination", detail: "Drawn USDC can only go to a USDC account owned by the line's draw wallet." },
  TimelockNotElapsed: { title: "Timelock still running", detail: "Wait for the countdown to finish, then try again." },
  CannotLoosen: { title: "That would loosen the line", detail: "Tightening can only lower the available factor. Loosening goes through the timelocked queue." },
  FactorBelowFloor: { title: "Below the factor floor", detail: "The available factor cannot go below 20%." },
  ChangeAlreadyExecuted: { title: "Already executed", detail: "This change has already taken effect." },
  InsufficientFees: { title: "More than fees owed", detail: "The amount exceeds the protocol fees the pool holds." },
  InvalidSysvar: { title: "Malformed transaction", detail: "The instructions sysvar could not be read." },
  ReportMemoMissing: { title: "Report memo missing", detail: "An attestation must carry its report JSON as a Memo in the same transaction, and the memo must hash to the report hash." },
};

/** Plain-language text for a program error name (used for pre-flight previews). */
export function programErrorText(name: BollardErrorName): { title: string; detail: string } {
  return PROGRAM_ERRORS[name];
}

const ANCHOR_ERRORS: Record<number, { title: string; detail: string }> = {
  2001: { title: "Not this line's key", detail: "The connected wallet does not match the account the line expects." },
  2006: { title: "Account mismatch", detail: "An account in the transaction does not match its expected address." },
  2012: { title: "Account mismatch", detail: "An account in the transaction does not match its expected address." },
  3007: { title: "Wrong account owner", detail: "An account is owned by a different program than expected." },
  3012: { title: "Missing account", detail: "An account this action needs does not exist yet." },
};

function codeFromLogs(logs: string[] | null | undefined): number | null {
  if (!logs) return null;
  for (const l of logs) {
    const m = /Error Number: (\d+)/.exec(l);
    if (m) return Number(m[1]);
  }
  return null;
}

function tokenFailure(logs: string[] | null | undefined): boolean {
  return !!logs?.some((l) => /Error: insufficient funds/i.test(l));
}

function customCode(text: string): number | null {
  const hex = /custom program error: (0x[0-9a-f]+)/i.exec(text);
  if (hex) return parseInt(hex[1], 16);
  const json = /"Custom":\s*(\d+)/.exec(text);
  if (json) return Number(json[1]);
  return null;
}

function stringify(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

export class TxFailure extends Error {
  constructor(readonly friendly: FriendlyError) {
    super(friendly.title);
    this.name = "TxFailure";
  }
}

export function explainError(e: unknown, logsIn?: string[] | null): FriendlyError {
  if (e instanceof TxFailure) return e.friendly;
  const logs = logsIn ?? ((e as { logs?: string[] })?.logs || null);
  const text = stringify(e);

  if (/reject|denied|cancel|declined/i.test(text) && /wallet|user|request/i.test(text)) {
    return { title: "Cancelled in your wallet", detail: "Nothing was sent." };
  }
  if (/WalletNotConnected|wallet not connected/i.test(text)) {
    return { title: "Wallet not connected", detail: "Connect a wallet and try again." };
  }
  if (/AccountNotFound|no record of a prior credit|insufficient lamports|insufficient funds for (fee|rent)/i.test(text)) {
    return {
      title: "No devnet SOL for fees",
      detail: "This wallet needs a little devnet SOL to pay transaction fees. Get some from faucet.solana.com, then try again.",
    };
  }

  const code = codeFromLogs(logs) ?? customCode(text);
  if (code !== null) {
    const name = errorName(code);
    if (name) return { ...PROGRAM_ERRORS[name], name, code, logs: logs ?? undefined };
    if (ANCHOR_ERRORS[code]) return { ...ANCHOR_ERRORS[code], code, logs: logs ?? undefined };
    if (code === 1 && tokenFailure(logs)) {
      return { title: "Not enough test USDC", detail: "The source account holds less USDC than this amount. Get more from the faucet.", code, logs: logs ?? undefined };
    }
  }
  if (tokenFailure(logs)) {
    return { title: "Not enough test USDC", detail: "The source account holds less USDC than this amount. Get more from the faucet.", logs: logs ?? undefined };
  }
  if (/block height exceeded|blockhash not found|expired/i.test(text)) {
    return { title: "Transaction expired", detail: "It did not land before its blockhash expired. Nothing changed; try again." };
  }
  if (/429|Too Many Requests|rate.?limit/i.test(text)) {
    return { title: "Devnet RPC is rate-limiting", detail: "The public devnet endpoint refused the request. Wait a few seconds and try again." };
  }
  if (/Failed to fetch|NetworkError|ECONN|fetch failed/i.test(text)) {
    return { title: "Can't reach devnet", detail: "The RPC request failed. Check your connection and try again." };
  }
  return { title: "Transaction failed", detail: text.length > 220 ? `${text.slice(0, 220)}…` : text, logs: logs ?? undefined };
}

/** Short message for a failed read (pool, lines, history). */
export function explainReadError(e: unknown): string {
  const text = stringify(e);
  if (/429|Too Many Requests/i.test(text)) return "The public devnet RPC is rate-limiting requests. Retrying shortly.";
  if (/Failed to fetch|NetworkError|fetch failed/i.test(text)) return "Can't reach the devnet RPC. Retrying shortly.";
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}
