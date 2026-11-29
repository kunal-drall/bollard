import { EventParser, type Program } from "@anchor-lang/core";
import type { Connection } from "@solana/web3.js";
import { PROGRAM_ID, getReadonlyProgram, type Bollard } from "@bollard/sdk";

const programs = new WeakMap<Connection, Program<Bollard>>();
const parsers = new WeakMap<Program<Bollard>, EventParser>();

/**
 * The Anchor client for reads and for building instructions. It has a read-only
 * provider: sending goes through the connected wallet in `tx.ts`, never through
 * this object, so it works the same with or without a wallet.
 */
export function readProgram(connection: Connection): Program<Bollard> {
  let p = programs.get(connection);
  if (!p) {
    p = getReadonlyProgram(connection);
    programs.set(connection, p);
  }
  return p;
}

export function eventParser(program: Program<Bollard>): EventParser {
  let ep = parsers.get(program);
  if (!ep) {
    ep = new EventParser(PROGRAM_ID, program.coder);
    parsers.set(program, ep);
  }
  return ep;
}
