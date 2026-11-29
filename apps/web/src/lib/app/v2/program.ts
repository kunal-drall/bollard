import { EventParser, type Program } from "@anchor-lang/core";
import type { Connection } from "@solana/web3.js";
import { v2 } from "@bollard/sdk";

type P = Program<v2.BollardV2>;

const programs = new WeakMap<Connection, P>();
const parsers = new WeakMap<P, EventParser>();

/** Read-only bollard_v2 client (decode accounts, build instructions). Sending goes through the wallet. */
export function readProgramV2(connection: Connection): P {
  let p = programs.get(connection);
  if (!p) {
    p = v2.getReadonlyProgramV2(connection);
    programs.set(connection, p);
  }
  return p;
}

/** Anchor event parser for bollard_v2 logs (events from Squads CPIs included). */
export function eventParserV2(program: P): EventParser {
  let ep = parsers.get(program);
  if (!ep) {
    ep = new EventParser(v2.PROGRAM_ID_V2, program.coder);
    parsers.set(program, ep);
  }
  return ep;
}

export type ProgramV2 = P;
