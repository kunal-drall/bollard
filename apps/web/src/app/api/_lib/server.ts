// Server-only helpers for the API routes (the `_lib` folder is private: not a route).
// Import these only from route handlers: they read server env vars.
import { Connection } from "@solana/web3.js";
import { DEVNET } from "@bollard/sdk";

/**
 * RPC for server routes. `RPC_URL` (server-only, may carry an API key) wins, then the
 * public `NEXT_PUBLIC_RPC_URL`, then the devnet default from the SDK config.
 */
export function serverRpcUrl(): string {
  return process.env.RPC_URL?.trim() || process.env.NEXT_PUBLIC_RPC_URL?.trim() || DEVNET.rpcUrl;
}

let cached: { url: string; connection: Connection } | null = null;

export function serverConnection(): Connection {
  const url = serverRpcUrl();
  if (!cached || cached.url !== url) cached = { url, connection: new Connection(url, "confirmed") };
  return cached.connection;
}

/** The demo runs on devnet only. Refuse to act if the RPC points at mainnet. */
export function isMainnetRpc(url = serverRpcUrl()): boolean {
  return /mainnet/i.test(url);
}

/** Client IP for rate limiting (Vercel sets x-forwarded-for; the first entry is the client). */
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim() || "unknown";
  return headers.get("x-real-ip")?.trim() || "unknown";
}

/** A short, secret-free description of an error for logs and JSON responses. */
export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.split("\n")[0]!.slice(0, 300);
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
}
