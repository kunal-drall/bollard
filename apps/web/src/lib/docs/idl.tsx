import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";

/**
 * Reference tables generated from the program's Anchor IDL, so error codes, events and
 * instruction accounts in the docs always match the deployed interface.
 *
 * The IDL is written by the program workstream to packages/sdk/src/idl/bollard.json
 * (anchor build also leaves one in target/idl). Docs pages are prerendered, so the file
 * is read once at build time. If it is missing, the components say so instead of guessing.
 */

type IdlType =
  | string
  | { array: [IdlType, number] }
  | { vec: IdlType }
  | { option: IdlType }
  | { defined: string | { name: string } };
type IdlField = { name: string; type: IdlType; docs?: string[] };
type IdlSeed =
  | { kind: "const"; value: number[] }
  | { kind: "arg"; path: string }
  | { kind: "account"; path: string; account?: string };
type IdlAccountItem = {
  name: string;
  writable?: boolean;
  signer?: boolean;
  optional?: boolean;
  address?: string;
  pda?: { seeds: IdlSeed[] };
  accounts?: IdlAccountItem[];
};
type IdlInstruction = { name: string; docs?: string[]; accounts: IdlAccountItem[]; args: IdlField[] };
type IdlTypeDef = {
  name: string;
  type: { kind: "struct"; fields?: IdlField[] } | { kind: "enum"; variants: { name: string }[] } | { kind: string };
};
type Idl = {
  address?: string;
  metadata?: { name?: string; version?: string; spec?: string };
  instructions?: IdlInstruction[];
  accounts?: { name: string }[];
  events?: { name: string }[];
  errors?: { code: number; name: string; msg?: string }[];
  types?: IdlTypeDef[];
};

const IDL_PATHS = [
  path.join(process.cwd(), "..", "..", "packages", "sdk", "src", "idl", "bollard.json"),
  path.join(process.cwd(), "packages", "sdk", "src", "idl", "bollard.json"),
  path.join(process.cwd(), "..", "..", "target", "idl", "bollard.json"),
];

function loadIdl(): Idl | null {
  for (const p of IDL_PATHS) {
    try {
      return JSON.parse(readFileSync(p, "utf8")) as Idl;
    } catch {
      // try the next location
    }
  }
  return null;
}

const norm = (s: string) => s.replace(/_/g, "").toLowerCase();

function typeName(t: IdlType): string {
  if (typeof t === "string") return t;
  if ("array" in t) return `[${typeName(t.array[0])}; ${t.array[1]}]`;
  if ("vec" in t) return `Vec<${typeName(t.vec)}>`;
  if ("option" in t) return `Option<${typeName(t.option)}>`;
  if ("defined" in t) return typeof t.defined === "string" ? t.defined : t.defined.name;
  return JSON.stringify(t);
}

function seedText(s: IdlSeed): string {
  if (s.kind === "const") {
    const bytes = Uint8Array.from(s.value);
    const printable = s.value.every((b) => b >= 0x20 && b < 0x7f);
    return printable ? `"${new TextDecoder().decode(bytes)}"` : `0x${Buffer.from(bytes).toString("hex")}`;
  }
  if (s.kind === "arg") return `arg ${s.path}`;
  return s.path;
}

function flatten(items: IdlAccountItem[], prefix = ""): IdlAccountItem[] {
  return items.flatMap((a) => (a.accounts ? flatten(a.accounts, `${prefix}${a.name}.`) : [{ ...a, name: `${prefix}${a.name}` }]));
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="relative my-6 overflow-x-auto">
      <table>
        <thead>
          <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Missing({ what }: { what: string }) {
  return (
    <p className="not-prose my-6 border border-dashed border-seam px-4 py-3 text-[0.85rem] text-steel">
      <span className="label me-2">IDL not found</span>
      {what} are generated from the program&apos;s IDL (<code className="font-mono text-[0.8em]">packages/sdk/src/idl/bollard.json</code>),
      which was not present when these docs were built.
    </p>
  );
}

/** Accounts and arguments of one instruction, from the IDL. Renders nothing without an IDL. */
export function IdlInstruction({ name }: { name: string }) {
  const idl = loadIdl();
  const ix = idl?.instructions?.find((i) => norm(i.name) === norm(name));
  if (!ix) return null;
  const accounts = flatten(ix.accounts);
  return (
    <>
      <Table head={["Account", "Signer", "Writable", "Address or PDA seeds"]}>
        {accounts.map((a) => (
          <tr key={a.name}>
            <td><code>{a.name}</code>{a.optional ? " (optional)" : ""}</td>
            <td>{a.signer ? "yes" : ""}</td>
            <td>{a.writable ? "yes" : ""}</td>
            <td>
              {a.address ? <code>{a.address}</code> : a.pda ? <code>[{a.pda.seeds.map(seedText).join(", ")}]</code> : ""}
            </td>
          </tr>
        ))}
      </Table>
      {ix.args.length > 0 && (
        <p>
          Arguments:{" "}
          {ix.args.map((arg, i) => (
            <span key={arg.name}>
              {i > 0 ? ", " : ""}
              <code>{arg.name}: {typeName(arg.type)}</code>
            </span>
          ))}
        </p>
      )}
    </>
  );
}

/** Every custom error the program can return, from the IDL. */
export function IdlErrors() {
  const idl = loadIdl();
  if (!idl) return <Missing what="Error codes" />;
  const errors = idl.errors ?? [];
  return (
    <Table head={["Code", "Hex", "Name", "Message"]}>
      {errors.map((e) => (
        <tr key={e.code}>
          <td className="num">{e.code}</td>
          <td className="num">0x{e.code.toString(16)}</td>
          <td><code>{e.name}</code></td>
          <td>{e.msg ?? ""}</td>
        </tr>
      ))}
    </Table>
  );
}

/** Every event the program emits, with its fields, from the IDL. */
export function IdlEvents() {
  const idl = loadIdl();
  if (!idl) return <Missing what="Events" />;
  const types = new Map((idl.types ?? []).map((t) => [t.name, t]));
  const events = idl.events ?? [];
  return (
    <Table head={["Event", "Fields"]}>
      {events.map((ev) => {
        const def = types.get(ev.name)?.type;
        const fields = def && def.kind === "struct" && "fields" in def ? (def.fields ?? []) : [];
        return (
          <tr key={ev.name}>
            <td><code>{ev.name}</code></td>
            <td>
              {fields.length === 0
                ? ""
                : fields.map((f, i) => (
                    <span key={f.name}>
                      {i > 0 ? ", " : ""}
                      <code>{f.name}: {typeName(f.type)}</code>
                    </span>
                  ))}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}

/** One line saying which IDL the reference tables were built from. */
export function IdlSource() {
  const idl = loadIdl();
  if (!idl) return <Missing what="The account tables, error codes and events on these pages" />;
  return (
    <p className="not-prose my-6 border border-seam bg-slab px-4 py-3 text-[0.85rem] text-steel">
      <span className="label me-2">Generated</span>
      Tables marked &ldquo;from the IDL&rdquo; were built from the {idl.metadata?.name ?? "bollard"} IDL
      {idl.metadata?.version ? ` v${idl.metadata.version}` : ""}
      {idl.address ? <> for program <code className="font-mono text-[0.8em] text-ink">{idl.address}</code></> : null}: {idl.instructions?.length ?? 0} instructions,{" "}
      {idl.errors?.length ?? 0} errors, {idl.events?.length ?? 0} events.
    </p>
  );
}
