// AI Accountant → Settings: shapes, defaults and the codes pre-loaded for a new
// firm (taken from the firm's LEAP set-up). Shared by the server and the screens.

export type AcctSettings = {
  taxBasis: "cash" | "accrual";
  lockDate: string | null; // nothing can be recorded on or before this date
  fiscalYearStart: string; // MM-DD
  trustCheckAsterisks: boolean; // fill the amount line with *** on printed trust checks
  enforcePaymentDetails: boolean; // check numbers required on checks
  minutesPerUnit: number; // time is rounded up to this (0 = exact minutes)
  invoiceTermDays: number;
  lateFeeRate: number; // % a year, shown on invoices
  invoiceNumbering: "yearly" | "continue"; // INV-2026-0001, or carry on from the old system's numbers
  nextInvoiceNumber: number; // with "continue": the next number (never below the highest used)
  aging: [number, number, number];
  glCodes: Record<GlKey, string>;
  offices: { name: string; fullName: string; tracking: string }[]; // GL reporting groups
};

export type GlKey =
  | "undepositedFunds"
  | "receivablesAdjustment"
  | "receivables"
  | "clientFees"
  | "expenseRecoveries"
  | "paymentsReceived"
  | "clientCredits"
  | "operatingExpenses"
  | "discountsGiven"
  | "receivableWriteOffs"
  | "expenseWriteOffs"
  | "supplierPurchaseOrders";

export const GL_FIELDS: { group: string; items: [GlKey, string][] }[] = [
  {
    group: "Assets",
    items: [
      ["undepositedFunds", "Undeposited funds"],
      ["receivablesAdjustment", "Receivables adjustment"],
      ["receivables", "Receivables"],
    ],
  },
  {
    group: "Income",
    items: [
      ["clientFees", "Client fees"],
      ["expenseRecoveries", "Expense recoveries"],
      ["paymentsReceived", "Payments received"],
      ["clientCredits", "Client credits"],
    ],
  },
  {
    group: "Expense / cost of sales",
    items: [
      ["operatingExpenses", "Operating account expenses"],
      ["discountsGiven", "Discounts given"],
      ["receivableWriteOffs", "Receivable write-offs"],
      ["expenseWriteOffs", "Expense write-offs"],
      ["supplierPurchaseOrders", "Supplier purchase orders"],
    ],
  },
];

export const DEFAULT_SETTINGS: AcctSettings = {
  taxBasis: "cash",
  lockDate: null,
  fiscalYearStart: "01-01",
  trustCheckAsterisks: true,
  enforcePaymentDetails: true,
  minutesPerUnit: 6,
  invoiceTermDays: 30,
  lateFeeRate: 0,
  invoiceNumbering: "yearly",
  nextInvoiceNumber: 5261,
  aging: [30, 60, 90],
  glCodes: {
    undepositedFunds: "LEAP Undeposited Funds",
    receivablesAdjustment: "LEAP Debtors Adjustment",
    receivables: "LEAP Debtors",
    clientFees: "LEAP Client Fees",
    expenseRecoveries: "LEAP Cost Recoveries",
    paymentsReceived: "LEAP Payments Received",
    clientCredits: "LEAP Client Credits",
    operatingExpenses: "LEAP Office Payment",
    discountsGiven: "LEAP Discounts Given",
    receivableWriteOffs: "LEAP Debtor Write Offs",
    expenseWriteOffs: "LEAP Payment Write Offs",
    supplierPurchaseOrders: "",
  },
  offices: [
    { name: "Brick, NJ", fullName: "Brick, NJ", tracking: "Brick_NJ" },
    { name: "Rutherford, NJ", fullName: "Rutherford, NJ", tracking: "Rutherford_NJ" },
  ],
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt;
};

// Stored settings merged over the defaults (and cleaned), so old or partial data is safe.
export function readSettings(raw: unknown): AcctSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const aging = Array.isArray(r.aging) && r.aging.length === 3 ? (r.aging.map((x, i) => Math.round(num(x, 1, 3650, d.aging[i]))) as [number, number, number]) : d.aging;
  const gl = { ...d.glCodes };
  if (r.glCodes && typeof r.glCodes === "object")
    for (const k of Object.keys(gl) as GlKey[]) {
      const v = (r.glCodes as Record<string, unknown>)[k];
      if (typeof v === "string") gl[k] = v.slice(0, 100);
    }
  return {
    taxBasis: r.taxBasis === "accrual" ? "accrual" : "cash",
    lockDate: typeof r.lockDate === "string" && DATE.test(r.lockDate) ? r.lockDate : null,
    fiscalYearStart: typeof r.fiscalYearStart === "string" && /^\d{2}-\d{2}$/.test(r.fiscalYearStart) ? r.fiscalYearStart : d.fiscalYearStart,
    trustCheckAsterisks: typeof r.trustCheckAsterisks === "boolean" ? r.trustCheckAsterisks : d.trustCheckAsterisks,
    enforcePaymentDetails: typeof r.enforcePaymentDetails === "boolean" ? r.enforcePaymentDetails : d.enforcePaymentDetails,
    minutesPerUnit: [0, 1, 5, 6, 10, 15, 30].includes(Number(r.minutesPerUnit)) ? Number(r.minutesPerUnit) : d.minutesPerUnit,
    invoiceTermDays: Math.round(num(r.invoiceTermDays, 0, 365, d.invoiceTermDays)),
    lateFeeRate: num(r.lateFeeRate, 0, 100, d.lateFeeRate),
    invoiceNumbering: r.invoiceNumbering === "continue" ? "continue" : "yearly",
    nextInvoiceNumber: Math.round(num(r.nextInvoiceNumber, 1, 99999999, d.nextInvoiceNumber)),
    aging: aging[0] < aging[1] && aging[1] < aging[2] ? aging : d.aging,
    glCodes: gl,
    offices: Array.isArray(r.offices)
      ? (r.offices as Record<string, unknown>[])
          .filter((o) => o && typeof o.name === "string" && o.name.trim())
          .slice(0, 50)
          .map((o) => ({ name: String(o.name).trim().slice(0, 80), fullName: String(o.fullName ?? o.name).trim().slice(0, 120), tracking: String(o.tracking ?? "").trim().slice(0, 80) }))
      : d.offices,
  };
}

// Rounds minutes up to the firm's billing unit (6 → 0.1 hour).
export const roundToUnit = (minutes: number, unit: number) => (unit > 1 ? Math.ceil(minutes / unit) * unit : minutes);

export type PaymentKind = "wire" | "check" | "cashiers_check" | "cash" | "card" | "online" | "ach" | "other";
export const PAYMENT_KINDS: [PaymentKind, string][] = [
  ["wire", "Wire"],
  ["check", "Check"],
  ["cashiers_check", "Cashier's check"],
  ["cash", "Cash"],
  ["card", "Credit card"],
  ["online", "Online payments"],
  ["ach", "ACH / electronic transfer"],
  ["other", "Other"],
];
export type PaymentType = { id: string; name: string; kind: PaymentKind; active: boolean };

export const DEFAULT_PAYMENT_TYPES: [string, PaymentKind][] = [
  ["Wire", "wire"],
  ["Personal Check", "check"],
  ["Trust Check", "check"],
  ["Cashier's Check", "cashiers_check"],
  ["Cash", "cash"],
  ["Credit Card", "card"],
  ["Business Check", "check"],
  ["ACH / Electronic transfer", "ach"],
  ["LawPay", "online"],
  ["RapidPay", "online"],
  ["FeeWise", "online"],
];

export type CodeKind = "time" | "fee" | "expense";
export type ActivityCode = { id: string; kind: CodeKind; code: string; description: string; amount: number | null; groupOnInvoice: boolean; active: boolean };

export type BankAccount = {
  id: string;
  kind: "operating" | "trust";
  name: string;
  bankName: string;
  accountTitle: string;
  routingLast4: string; // full numbers never leave the server
  accountLast4: string;
  hasNumbers: boolean;
  nextCheckNumber: number | null;
  isDefault: boolean;
  active: boolean;
};

// [code, description, amount?, groupOnInvoice?]
type Seed = [string, string, number?, boolean?];
export const DEFAULT_CODES: Record<CodeKind, Seed[]> = {
  time: [
    ["A101", "Plan and prepare for"],
    ["A102", "Research"],
    ["A103", "Draft/revise"],
    ["A104", "Review/analyze"],
    ["A105", "Communicate (in firm)"],
    ["A106", "Communicate (with client)"],
    ["A107", "Communicate (other outside counsel)"],
    ["A108", "Communicate (other external)"],
    ["A109", "Appear for/attend"],
    ["A110", "Manage data/files"],
    ["A111", "Other"],
    ["L110", "Fact Investigation/Development"],
    ["L120", "Analysis/Strategy"],
    ["L130", "Experts/Consultants"],
    ["L140", "Document/File Management"],
    ["L150", "Budgeting"],
    ["L160", "Settlement/Non-Binding ADR"],
    ["L190", "Other Case Assessment, Development and Administration"],
    ["L210", "Pleadings"],
    ["L220", "Preliminary Injunctions/Provisional Remedies"],
    ["L230", "Court Mandated Conferences"],
    ["L240", "Dispositive Motions"],
    ["L250", "Other Written Motions and Submissions"],
    ["L260", "Class Action Certification and Notice"],
    ["L310", "Written Discovery"],
    ["L320", "Document Production"],
    ["L330", "Depositions"],
    ["L340", "Expert Discovery"],
    ["L350", "Discovery Motions"],
    ["L390", "Other Discovery"],
    ["L410", "Fact Witnesses"],
    ["L420", "Expert Witnesses"],
    ["L430", "Written Motions and Submissions"],
    ["L440", "Other Trial Preparation and Support"],
    ["L450", "Trial and Hearing Attendance"],
    ["L460", "Post-Trial Motions and Submissions"],
    ["L510", "Appellate Motions and Submissions"],
    ["L520", "Appellate Briefs"],
    ["ft", "Firm Time"],
    ["wo", "Time Written Off"],
  ],
  fee: [
    ["Bankruptcy - NJ - Chapter 13", "Chapter 13"],
    ["Bankruptcy - NJ - Chapter 7", "Chapter 7"],
    ["Bankruptcy - Ocean - Chapter 7", "Chapter 7"],
    ["Bankruptcy - Ocean - Chapter 13", "Chapter 13"],
    ["Draft Real Estate Contract", ""],
    ["Immigration - Adjustment of Status", "Adjustment of Status"],
    ["Immigration - Application for Citizenship", "N400 Application for Citizenship"],
    ["Immigration - FOIA", "File FOIA request"],
    ["Immigration - Green Card Renewal", "Green Card Renewal"],
    ["Irrevocable Living Trust", ""],
    ["MPOA - NJ", "Preparation of Medical Power of Attorney"],
    ["MPOA - Ocean", "Preparation of Medical Power of Attorney"],
    ["Mortgage & Note", ""],
    ["PHCD", "Preparation of Health Care Directive"],
    ["PLWT", "Preparation of Last Will and Testament"],
    ["POA - NJ", "Preparation of Power of Attorney"],
    ["POA - Ocean", "Preparation of Power of Attorney"],
    ["PPOA", "Preparation of Power of Attorney"],
    ["PTD", "Preparation of Trust Document"],
    ["Property on the Water", "Property on the Water"],
    ["REO Property Purchase", "REO Property"],
    ["REP - NJ - Cash", "Real Estate Purchase with Cash"],
    ["REP - NJ - Mortgage", "Real Estate Purchase with Mortgage"],
    ["REP - NJ - Short Sale", ""],
    ["REP - Ocean - Cash", "Real Estate Purchase - Cash"],
    ["REP - Ocean - Mortgage", "Real Estate Purchase with a Mortgage"],
    ["REP - Ocean - Short Sale", "Short Sale Purchase"],
    ["RES - NJ", "Real Estate Sale"],
    ["RES - Ocean", "Real Estate Sale"],
    ["Real Estate - Initial Fee", "Initial Fee to Begin working on Real Estate Matter"],
    ["Revocable Living Trust", ""],
    ["Sale Docs Prep", "Preparation of Sale Documents"],
    ["Will - NJ", "Preparation of Will"],
    ["Will - Ocean", "Preparation of Will"],
  ],
  expense: [
    ["Bankruptcy Filing Fee", "", 338],
    ["Deed Recording Fee", "", 120],
    ["E101", "Copying", undefined, true],
    ["E102", "Outside printing", undefined, true],
    ["E103", "Word processing", undefined, true],
    ["E104", "Facsimile", undefined, true],
    ["E105", "Telephone"],
    ["E106", "Online research"],
    ["E107", "Delivery services/messengers"],
    ["E108", "Postage"],
    ["E109", "Local travel"],
    ["E110", "Out-of-town travel"],
    ["E111", "Meals"],
    ["E112", "Court fees"],
    ["E113", "Subpoena fees"],
    ["E114", "Witness fees"],
    ["E115", "Deposition transcripts"],
    ["E116", "Trial transcripts"],
    ["E117", "Trial exhibits"],
    ["E118", "Litigation support vendors"],
    ["E119", "Experts"],
    ["E120", "Private investigators"],
    ["E121", "Arbitrators/mediators"],
    ["E122", "Local counsel"],
    ["E123", "Other professionals"],
    ["E124", "Other"],
    ["itsf", "InfoTrack search fee", undefined, true],
    ["tpf", "Transaction Processing Fee", undefined, true],
  ],
};

export const codeLabel = (c: Pick<ActivityCode, "code" | "description">) => (c.description && c.description !== c.code ? `${c.code} · ${c.description}` : c.code);
