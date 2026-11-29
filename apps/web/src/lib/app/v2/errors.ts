/**
 * Plain language for bollard_v2 failures. Codes 6000–6028 keep their v1 meaning,
 * so they reuse the v1 text unless v2 changed what they mean (multi-asset
 * collateral, any stablecoin); 6029–6058 are new. Squads and token errors that a
 * council or Fender action can hit are mapped too.
 */
import { v2, type BollardErrorName } from "@bollard/sdk";
import { TxFailure, explainError, programErrorText, type FriendlyError } from "../errors";

type Text = { title: string; detail: string };

const V2_TEXT: Partial<Record<v2.BollardV2ErrorName, Text>> = {
  WrongMint: { title: "Wrong token or account", detail: "A token account in the transaction is not for this pool's stable, share or collateral mint." },
  InsufficientCollateral: {
    title: "Collateral value too low",
    detail: "The line's collateral value (after haircuts and max-share caps) would fall below the minimum ratio. Post collateral first, or draw or withdraw less.",
  },
  LineNotActive: { title: "Line is not Active", detail: "Only an Active line can draw. Collateral can be withdrawn from Active lines, or from Defaulted lines for leftovers." },
  ZeroAmount: { title: "Amount too small", detail: "Enter an amount above zero. Very small amounts can round down to zero shares or zero stable." },
  UseRedemptionQueue: { title: "Senior exits through the queue", detail: "Senior shares are redeemed by epoch: request a redemption, then claim once the epoch is processed." },
  RedemptionWindowClosed: { title: "Fender window closed", detail: "Fender redemptions open for a fixed time in every period. Wait for the next window." },
  FenderLocked: { title: "Fender still locked", detail: "Fender shares stay in escrow until the lockup after the last deposit ends." },
  SeniorQueueFirst: {
    title: "Senior's queue comes first",
    detail: "Senior shares committed to the redemption queue must fit in the liquidity above the buffer before Fender can exit. Redeem less Fender or wait for the next epoch.",
  },
  EpochNotEnded: { title: "Epoch still open", detail: "The open epoch can be processed once its countdown ends." },
  SettleRequestFirst: { title: "Claim the earlier epoch first", detail: "Your request still holds shares from a processed epoch. Claim first; it can go in the same transaction." },
  NothingToClaim: { title: "Nothing to claim yet", detail: "No processed epoch has filled any of your queued shares since your last claim." },
  InvalidEpoch: { title: "Epoch accounts out of order", detail: "The claim must pass the processed epochs in id order from your request's epoch." },
  UnsupportedMint: { title: "Unsupported mint", detail: "This Token-2022 mint has an extension the pool refuses (transfer fees, a transfer hook, non-transferable or frozen by default)." },
  AssetDisabled: { title: "Asset not open for posting", detail: "This collateral asset is not enabled. Assets are listed through a timelocked change." },
  TooManyPositions: { title: "Four assets already held", detail: "A line holds at most four collateral assets. Post more of one it already holds." },
  ValuationIncomplete: {
    title: "Collateral could not be valued",
    detail: "Every held asset and its Pyth price must be passed. If the SOL price is stale, wait a few seconds for the feed to update and try again.",
  },
  InvalidPriceAccount: { title: "Price account rejected", detail: "The Pyth account is not a fully verified PriceUpdateV2 owned by the Pyth receiver." },
  WrongPriceFeed: { title: "Wrong price feed", detail: "The Pyth account is for a different feed than the asset's." },
  StalePrice: { title: "Pyth price too old", detail: "The price was published longer ago than the pool allows. The devnet feed updates every few seconds; try again shortly." },
  PriceConfidenceTooWide: { title: "Price too uncertain", detail: "Pyth's confidence interval is wider than the pool accepts. Try again when the market settles." },
  ApplicationNotPending: { title: "Application already decided", detail: "This application was approved or rejected already." },
  LineNotEmpty: { title: "Line still holds something", detail: "A line closes only with no debt, no booked loss and no collateral left." },
  InsufficientRecovery: { title: "More than the recovery vault holds", detail: "The sale amount is larger than the seized tokens not yet sold." },
  ProceedsBelowFloor: { title: "Proceeds under the floor", detail: "A sale must pay at least the booked value released and the value at today's price and the seizure haircut." },
  ChangeCancelled: { title: "Change was cancelled", detail: "The Risk Council cancelled this change; it can no longer execute." },
  WrongChangeTarget: { title: "Wrong change target", detail: "This change kind targets a different account (a line, an asset or the pool)." },
  ChangeStale: {
    title: "Change is stale",
    detail: "Its target changed after it was queued (version counter), so it can no longer execute. Queue it again.",
  },
  SlippageExceeded: { title: "Price moved past your limit", detail: "The shares or payout would be below the minimum you set. Refresh and try again, or allow more slippage." },
  InvalidCredential: { title: "Credential missing", detail: "This tranche needs a credential from the pool's issuer. Request the demo credential first." },
  CredentialExpired: { title: "Credential expired", detail: "Your credential has passed its expiry. Request a new demo credential." },
  ShareAccountFrozen: {
    title: "Fender account still frozen",
    detail: "In a gated pool every Fender account starts frozen. Thaw yours through Token ACL first (you must be on the allowlist).",
  },
  ParNotAllowed: { title: "Par pricing not allowed", detail: "A par-priced asset other than the pool's stable needs a timelocked AllowPar first." },
  AssetWeightBelowFloor: { title: "Asset weight below the floor", detail: "Haircut and max share together would value the asset under 10% of market." },
  RedeemCommitted: {
    title: "Those shares are committed",
    detail: "Shares rolled over from a processed epoch cannot be cancelled; they stay queued until filled. Only shares queued into the open epoch can be cancelled.",
  },
};

/** Plain-language text for a v2 program error name (used for pre-flight previews). */
export function programErrorTextV2(name: v2.BollardV2ErrorName): Text {
  const own = V2_TEXT[name];
  if (own) return own;
  const code = v2.ERROR_CODES_V2[name];
  if (code <= 6028) return programErrorText(name as BollardErrorName);
  return { title: name, detail: "The program refused this action." };
}

/** Squads v4 error codes (Anchor custom errors 6000+ of the multisig program). */
const SQUADS_TEXT: Record<string, Text> = {
  NotAMember: { title: "Not a council member", detail: "Only members of the Squads multisig can propose, approve or execute." },
  Unauthorized: { title: "Missing Squads permission", detail: "This member does not have the permission this step needs." },
  InvalidProposalStatus: { title: "Proposal not in the right state", detail: "Refresh: it may have been approved, executed or cancelled already." },
  AlreadyApproved: { title: "Already approved", detail: "This member has already approved the proposal." },
  AlreadyRejected: { title: "Already rejected", detail: "This member has already rejected the proposal." },
  AlreadyCancelled: { title: "Already cancelled", detail: "This member has already voted to cancel the proposal." },
  StaleProposal: { title: "Proposal is stale", detail: "The multisig changed after this proposal was created, so it can no longer execute." },
  TimeLockNotReleased: { title: "Squads time lock running", detail: "The multisig time lock has not passed since approval." },
};

function squadsFailure(logs: string[] | null | undefined): FriendlyError | null {
  if (!logs?.some((l) => l.includes(v2.SQUADS_V4_PROGRAM_ID.toBase58()))) return null;
  for (const l of logs) {
    const m = /Error Code: (\w+)/.exec(l);
    if (m && SQUADS_TEXT[m[1]!]) return { ...SQUADS_TEXT[m[1]!]!, logs };
  }
  return null;
}

function codeFromLogs(logs: string[] | null | undefined): number | null {
  if (!logs) return null;
  for (const l of logs) {
    const m = /Error Number: (\d+)/.exec(l);
    if (m) return Number(m[1]);
  }
  return null;
}

function customCode(e: unknown): number | null {
  let text: string;
  try {
    text = typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e);
  } catch {
    text = String(e);
  }
  const hex = /custom program error: (0x[0-9a-f]+)/i.exec(text);
  if (hex) return parseInt(hex[1]!, 16);
  const json = /"Custom":\s*(\d+)/.exec(text);
  if (json) return Number(json[1]);
  return null;
}

/** Like `explainError`, but names bollard_v2's codes 6029–6058 and the v2 meaning of the shared ones. */
export function explainErrorV2(e: unknown, logsIn?: string[] | null): FriendlyError {
  if (e instanceof TxFailure) return e.friendly;
  const logs = logsIn ?? ((e as { logs?: string[] })?.logs || null);
  const squads = squadsFailure(logs);
  if (squads) return squads;
  const code = codeFromLogs(logs) ?? customCode(e);
  // A Bollard error inside a Squads execution is logged with the program id of bollard_v2.
  const fromBollard = !logs || logs.some((l) => l.includes(v2.PROGRAM_ID_V2.toBase58()));
  if (code !== null && fromBollard) {
    const name = v2.errorNameV2(code);
    if (name) return { ...programErrorTextV2(name), code, logs: logs ?? undefined };
  }
  const base = explainError(e, logs);
  if (base.title === "Not enough test USDC") {
    return { ...base, title: "Not enough tokens", detail: "The source account holds less than this amount. Get test stablecoins from the faucet." };
  }
  return base;
}
