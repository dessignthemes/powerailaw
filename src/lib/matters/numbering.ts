// Matter numbers: <ABBREVIATION>-<YEAR>-<RUNNING NUMBER>, e.g. REP-2026-0001.
// The database assigns the number when the matter is saved (migration 0025).

// Abbreviations offered for each matter type. The firm can type any other.
export const SUGGESTED_CODES: Record<string, { code: string; label: string }[]> = {
  "Real Estate": [
    { code: "REP", label: "Purchase" },
    { code: "RES", label: "Sale" },
    { code: "REF", label: "Refinance" },
  ],
  Litigation: [{ code: "LIT", label: "Litigation" }],
  "Estate Planning": [{ code: "EP", label: "Estate planning" }],
  Probate: [{ code: "PRO", label: "Probate" }],
  "Family Law": [{ code: "FAM", label: "Family law" }],
  Immigration: [{ code: "IMM", label: "Immigration" }],
  "Personal Injury": [{ code: "PI", label: "Personal injury" }],
  "Criminal Defense": [{ code: "CRIM", label: "Criminal defense" }],
  "Business / Corporate": [{ code: "BUS", label: "Business" }],
  // Prefixes the firm already uses on its matter numbers.
  "Real Estate Purchase": [{ code: "REP", label: "Purchase" }],
  "Real Estate Sale": [{ code: "RES", label: "Sale" }],
  "Mortgage / Deed": [
    { code: "DEED", label: "Deed prep" },
    { code: "MTG", label: "Mortgage & note" },
  ],
  "Immigration – General": [{ code: "IL", label: "Immigration" }],
  "Collections & Debt": [{ code: "COL", label: "Collections" }],
  "Debt Collection": [{ code: "COL", label: "Collections" }],
};

// 2–6 characters, letters first (REP, RES, LIT, EP …).
export const CODE_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;

export function cleanCode(v: unknown): string {
  return String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}

export function isValidCode(v: unknown): boolean {
  return CODE_PATTERN.test(cleanCode(v));
}

export function formatMatterNumber(code: string, year: number, seq: number): string {
  return `${code}-${year}-${String(seq).padStart(4, "0")}`;
}

// Codes for a template field typed as "REP, RES".
export function parseCodes(v: unknown): string[] {
  const list = Array.isArray(v) ? v : String(v ?? "").split(/[\s,;]+/);
  const out: string[] = [];
  for (const x of list) {
    const c = cleanCode(x);
    if (CODE_PATTERN.test(c) && !out.includes(c)) out.push(c);
  }
  return out.slice(0, 20);
}

// A full matter number typed by hand (REP-2026-3709, VD-2026-A-4270 …):
// letters, digits and - . / only, starting with a letter or digit.
export const NUMBER_PATTERN = /^[A-Z0-9][A-Z0-9./-]{1,39}$/;
export function cleanNumber(v: unknown): string {
  return String(v ?? "").toUpperCase().replace(/\s+/g, "").slice(0, 40);
}

// The abbreviation inside a number (REP from REP-2026-3709), when it has one.
export function codeFromNumber(number: string): string | null {
  const first = number.split(/[-./]/)[0] ?? "";
  return CODE_PATTERN.test(first) ? first : null;
}

// ── Administration → Matter numbering (laid out like LEAP's Numbering page) ──
// Each number is up to 6 components, each followed by a delimiter.

export type NumberPart = "empty" | "code" | "text" | "year4" | "year2" | "month" | "seq" | "seq3" | "seq4" | "seq5" | "seq6";
export type NumberComponent = { part: NumberPart; text: string; delim: string };
export type NumberFormat = { auto: boolean; last: number; parts: NumberComponent[] };
export type MatterNumbering = { matter: NumberFormat; archive: NumberFormat };

export const PART_OPTIONS = (kind: "matter" | "archive"): [NumberPart, string][] => {
  const n = kind === "matter" ? "Matter number" : "Archive number";
  return [
    ["empty", "Empty"],
    ["code", "Matter type abbreviation (REP, RES…)"],
    ["text", "Fixed text"],
    ["year4", "Year with 4 digits"],
    ["year2", "Year with 2 digits"],
    ["month", "Month (2 digits)"],
    ["seq", `${n} (not padded)`],
    ["seq3", `${n} padded to 3 characters`],
    ["seq4", `${n} padded to 4 characters`],
    ["seq5", `${n} padded to 5 characters`],
    ["seq6", `${n} padded to 6 characters`],
  ];
};

const comp = (part: NumberPart, delim = "", text = ""): NumberComponent => ({ part, text, delim });
const sixOf = (list: NumberComponent[]) => [...list, ...Array.from({ length: 6 }, () => comp("empty"))].slice(0, 6);

export const DEFAULT_NUMBERING: MatterNumbering = {
  matter: { auto: true, last: 0, parts: sixOf([comp("code", "-"), comp("year4", "-"), comp("seq4")]) },
  archive: { auto: false, last: 0, parts: sixOf([comp("code", "-"), comp("year4", "-A-"), comp("seq4")]) },
};

const PARTS = new Set<NumberPart>(["empty", "code", "text", "year4", "year2", "month", "seq", "seq3", "seq4", "seq5", "seq6"]);
export const cleanDelim = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9./-]/g, "").slice(0, 6);
export const cleanText = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);

function readFormat(raw: unknown, d: NumberFormat): NumberFormat {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const last = Number(r.last);
  const parts = Array.isArray(r.parts)
    ? sixOf(
        (r.parts as Record<string, unknown>[]).slice(0, 6).map((p) => {
          const part = PARTS.has(p?.part as NumberPart) ? (p.part as NumberPart) : "empty";
          return comp(part, cleanDelim(p?.delim), part === "text" ? cleanText(p?.text) : "");
        })
      )
    : d.parts;
  return {
    auto: typeof r.auto === "boolean" ? r.auto : d.auto,
    last: Number.isFinite(last) && last >= 0 && last <= 999999999 ? Math.round(last) : d.last,
    parts: parts.some((p) => p.part.startsWith("seq")) ? parts : d.parts, // a format always needs the running number
  };
}

export function readNumbering(raw: unknown): MatterNumbering {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { matter: readFormat(r.matter, DEFAULT_NUMBERING.matter), archive: readFormat(r.archive, DEFAULT_NUMBERING.archive) };
}

// Builds a number from a format. Components with nothing to show (no
// abbreviation, Empty) are left out together with their delimiter.
export function buildNumber(f: NumberFormat, v: { code?: string | null; year: number; month?: number; seq: number }): string {
  let out = "";
  for (const p of f.parts) {
    let piece = "";
    switch (p.part) {
      case "code":
        piece = v.code ? cleanCode(v.code) : "";
        break;
      case "text":
        piece = p.text;
        break;
      case "year4":
        piece = String(v.year);
        break;
      case "year2":
        piece = String(v.year).slice(-2);
        break;
      case "month":
        piece = String(v.month ?? new Date().getMonth() + 1).padStart(2, "0");
        break;
      case "empty":
        break;
      default: {
        const width = p.part === "seq" ? 0 : Number(p.part.slice(3));
        piece = String(v.seq).padStart(width, "0");
      }
    }
    if (piece) out += piece + p.delim;
  }
  return out.replace(/[-./]+$/, "") || String(v.seq);
}
