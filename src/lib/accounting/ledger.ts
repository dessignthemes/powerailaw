// Matter accounting and the trust (IOLTA) triple ledger: shapes and maths shared
// by the server and the screens, so both agree on every number.

export type LedgerAccount = "trust" | "operating";

export type LedgerEntry = {
  id: string;
  account: LedgerAccount;
  kind: "income" | "expense" | "transfer"; // trust: deposit · paid out · earned fees to operating
  date: string;
  description: string;
  counterparty: string; // received from / paid to
  amount: number; // always positive; kind says which way
  method: string;
  checkNumber: string | null;
  category: string;
  matterId: string | null;
  clientId: string | null;
  invoiceId: string | null;
  bankAccountId: string | null;
  clearedOn: string | null;
  voidedAt: string | null;
  voidReason: string;
  reconciled: boolean;
  excluded: boolean; // set aside in the AI Accountant (not voided)
  source: string;
  createdAt: string;
  balance?: number; // running balance after this entry (register / client ledger)
};

export type ReconLine = { id: string; date: string; kind: LedgerEntry["kind"]; description: string; counterparty: string; checkNumber: string | null; amount: number; matterId: string | null };

export type ReconPreview = {
  periodEnd: string;
  statementBalance: number | null;
  registerBalance: number;
  clientLedgersTotal: number;
  depositsInTransit: number;
  outstandingChecks: number;
  adjustedBank: number | null;
  balanced: boolean;
  clients: { matterId: string; clientId: string | null; balance: number }[];
  unlinked: number; // trust money not on any client ledger
  negative: number; // client ledgers below zero
  open: ReconLine[]; // on the register up to the period end, not yet on a bank statement
  cleared: ReconLine[]; // marked cleared for this statement (not yet locked)
  locked: boolean; // this month is already reconciled
  lastReconciled: string | null;
};

export type Reconciliation = {
  id: string;
  periodEnd: string;
  statementBalance: number;
  depositsInTransit: number;
  outstandingChecks: number;
  adjustedBank: number;
  registerBalance: number;
  clientLedgersTotal: number;
  balanced: boolean;
  notes: string;
  preparedBy: string | null;
  createdAt: string;
  clientBalances: { matterId: string; clientId: string | null; balance: number }[];
  outstanding: ReconLine[];
};

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

// Counts toward balances: not voided and not set aside.
export const counts = (e: Pick<LedgerEntry, "voidedAt" | "excluded">) => !e.voidedAt && !e.excluded;
// Money in is +, money out (paid out, moved to operating, checks) is −.
export const signed = (e: Pick<LedgerEntry, "kind" | "amount">) => (e.kind === "income" ? e.amount : -e.amount);

// Oldest first, with the running balance after each entry.
export function withRunning(list: LedgerEntry[]): LedgerEntry[] {
  const sorted = [...list].sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));
  let bal = 0;
  return sorted.map((e) => {
    if (counts(e)) bal = round2(bal + signed(e));
    return { ...e, balance: bal };
  });
}

export const TRUST_IN_METHODS: [string, string][] = [
  ["check", "Check"],
  ["wire", "Wire"],
  ["ach", "ACH / electronic transfer"],
  ["cashiers_check", "Cashier's check"],
  ["card", "Card (LawPay trust)"],
  ["online", "Online payment"],
  ["cash", "Cash"],
  ["other", "Other"],
];
// No cash or ATM withdrawals from a trust account: checks and bank transfers only.
export const TRUST_OUT_METHODS: [string, string][] = [
  ["check", "Trust check"],
  ["wire", "Wire"],
  ["ach", "Electronic transfer"],
];
export const OPERATING_OUT_METHODS: [string, string][] = [
  ["check", "Check"],
  ["card", "Card"],
  ["ach", "ACH / electronic transfer"],
  ["wire", "Wire"],
  ["cash", "Cash"],
  ["other", "Other"],
];
export const methodLabel = (key: string) =>
  [...TRUST_IN_METHODS, ...TRUST_OUT_METHODS, ...OPERATING_OUT_METHODS].find(([k]) => k === key)?.[1] ?? key;

export function trustKindLabel(e: Pick<LedgerEntry, "kind" | "account">) {
  if (e.account === "trust") return e.kind === "income" ? "Deposit" : e.kind === "transfer" ? "Earned fees to operating" : "Paid out";
  return e.kind === "income" ? "Payment received" : e.kind === "transfer" ? "Transfer" : "Check / expense";
}

// The last day of the month before `iso` (the usual statement to reconcile).
export function lastMonthEnd(iso: string) {
  const [y, m] = iso.split("-").map(Number);
  const d = new Date(y, m - 1, 0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function toCsv(rows: (string | number | null)[][]) {
  return rows.map((r) => r.map((c) => (c == null ? "" : /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(",")).join("\n");
}
