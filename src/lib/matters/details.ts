// Matter details: the parties, property and contract figures each matter type needs.
// Purchase (REP): our client is the buyer. Sale (RES): our client is the seller.

import { normPerson, samePersonLoose } from "@/lib/contacts/names";

export type DetailKind = "text" | "money" | "email" | "phone" | "names";
export type DetailField = { key: string; label: string; kind?: DetailKind; placeholder?: string };
export type DetailSection = { id: string; title: string; client?: boolean; fields: DetailField[] };
export type DetailValue = { value: string; source?: string | null; manual?: boolean };
export type MatterDetails = Record<string, DetailValue>;

const contact = (prefix: string, who: string, firmLabel: string): DetailField[] => [
  { key: `${prefix}Firm`, label: firmLabel },
  { key: `${prefix}Name`, label: who },
  { key: `${prefix}Email`, label: "Email", kind: "email" },
  { key: `${prefix}Phone`, label: "Phone", kind: "phone" },
];
// An attorney's office: the attorney plus paralegals / assistants on the file.
const lawOffice = (prefix: string): DetailField[] => [
  ...contact(prefix, "Attorney", "Law firm"),
  { key: `${prefix}Staff`, label: "Paralegal / staff", kind: "names", placeholder: "Paralegals, assistants (separated by commas)" },
];
const party = (prefix: "buyer" | "seller", label: string): DetailField[] => [
  { key: `${prefix}Names`, label, kind: "names", placeholder: "Names, separated by commas" },
  { key: `${prefix}Email`, label: "Email", kind: "email" },
  { key: `${prefix}Phone`, label: "Phone", kind: "phone" },
  { key: `${prefix}Address`, label: "Current address" },
];

const PROPERTY: DetailSection = {
  id: "property",
  title: "Property",
  fields: [
    { key: "property", label: "Address" },
    { key: "county", label: "County" },
  ],
};
const CONTRACT: DetailSection = {
  id: "contract",
  title: "Contract details",
  fields: [
    { key: "price", label: "Purchase price", kind: "money" },
    { key: "deposit1", label: "First deposit", kind: "money" },
    { key: "deposit2", label: "Second deposit", kind: "money" },
    { key: "totalDeposit", label: "Total deposit", kind: "money" },
    { key: "escrowHolder", label: "Deposit held by", placeholder: "Who holds the deposit in escrow" },
    { key: "depositPayableTo", label: "Deposit payable to", placeholder: "Escrow holder (check payee)" },
    { key: "depositMailedTo", label: "Deposit mailed to", placeholder: "Escrow holder's address" },
    { key: "mortgageAmount", label: "Mortgage amount", kind: "money" },
    { key: "amountToClose", label: "Cash to close", kind: "money" },
  ],
};
const CLOSING: DetailSection = {
  id: "closing",
  title: "Settlement",
  fields: [{ key: "settlementAgent", label: "Settlement agent" }],
};
// The lender, the loan officer and whoever else at the lender works the file.
const LENDER: DetailSection = {
  id: "lender",
  title: "Lender",
  fields: [
    { key: "lender", label: "Lender" },
    { key: "loanOfficerName", label: "Loan officer" },
    { key: "loanOfficerEmail", label: "Email", kind: "email" },
    { key: "loanOfficerPhone", label: "Phone", kind: "phone" },
    { key: "lenderTeam", label: "Processor / associates", kind: "names", placeholder: "Processor, assistants (separated by commas)" },
  ],
};
const TITLE: DetailSection = {
  id: "title",
  title: "Title company",
  fields: [
    { key: "titleCompany", label: "Title company" },
    { key: "titleContactName", label: "Title officer / closer" },
    { key: "titleContactEmail", label: "Email", kind: "email" },
    { key: "titleContactPhone", label: "Phone", kind: "phone" },
    { key: "titleTeam", label: "Associates", kind: "names", placeholder: "Processors, assistants (separated by commas)" },
  ],
};
const MORE: DetailSection = {
  id: "more",
  title: "Additional",
  fields: [
    { key: "inspector", label: "Inspector" },
    { key: "surveyor", label: "Surveyor" },
  ],
};

// Where the client came from: linked to the referrer's contact card, so Reports
// can show which attorneys, realtors and lenders send the firm business.
export const REFERRAL_TYPES = ["Attorney", "Realtor", "Lender", "Title company", "Past client", "Friend or family", "Website / online", "Other"];
const REFERRAL: DetailSection = {
  id: "referral",
  title: "Referred by",
  fields: [
    { key: "referralType", label: "Source", placeholder: "Attorney, realtor, lender, past client…" },
    { key: "referralName", label: "Person" },
    { key: "referralFirm", label: "Company / firm" },
    { key: "referralEmail", label: "Email", kind: "email" },
    { key: "referralPhone", label: "Phone", kind: "phone" },
  ],
};
export const REFERRAL_KEYS = REFERRAL.fields.map((f) => f.key);

export const PURCHASE_LAYOUT: DetailSection[] = [
  { id: "buyer", title: "Buyer (our client)", client: true, fields: party("buyer", "Buyer") },
  REFERRAL,
  { id: "buyerAgent", title: "Buyer's realtor", fields: contact("buyerAgent", "Realtor", "Brokerage") },
  { id: "seller", title: "Seller", fields: party("seller", "Seller") },
  { id: "sellerAttorney", title: "Seller's attorney", fields: lawOffice("sellerAttorney") },
  { id: "listingAgent", title: "Seller's realtor (listing)", fields: contact("listingAgent", "Listing agent", "Brokerage") },
  PROPERTY,
  CONTRACT,
  LENDER,
  TITLE,
  CLOSING,
  MORE,
];

export const SALE_LAYOUT: DetailSection[] = [
  { id: "seller", title: "Seller (our client)", client: true, fields: party("seller", "Seller") },
  REFERRAL,
  { id: "listingAgent", title: "Seller's realtor (listing)", fields: contact("listingAgent", "Listing agent", "Brokerage") },
  { id: "buyer", title: "Buyer", fields: party("buyer", "Buyer") },
  { id: "buyerAttorney", title: "Buyer's attorney", fields: lawOffice("buyerAttorney") },
  { id: "buyerAgent", title: "Buyer's realtor", fields: contact("buyerAgent", "Realtor", "Brokerage") },
  PROPERTY,
  CONTRACT,
  LENDER,
  TITLE,
  CLOSING,
  MORE,
];

const GENERAL_LAYOUT: DetailSection[] = [
  { id: "client", title: "Client", client: true, fields: [{ key: "clientNames", label: "Client", kind: "names" }, { key: "clientEmail", label: "Email", kind: "email" }, { key: "clientPhone", label: "Phone", kind: "phone" }] },
  REFERRAL,
  { id: "other", title: "Other party", fields: [{ key: "otherNames", label: "Name", kind: "names" }, ...lawOffice("otherAttorney")] },
];

export type Side = "buyer" | "seller" | null;

// Which layout a matter uses: sale codes (RES) put our client on the seller side.
export function layoutFor(m: { matterCode?: string | null; category?: string | null }): { layout: DetailSection[]; side: Side } {
  const code = (m.matterCode ?? "").toUpperCase();
  if (code === "RES" || /SALE/.test(code)) return { layout: SALE_LAYOUT, side: "seller" };
  if (code === "REP" || code === "REF" || m.category === "Real Estate") return { layout: PURCHASE_LAYOUT, side: "buyer" };
  return { layout: GENERAL_LAYOUT, side: null };
}

// Every field key the AI may fill (who referred the client isn't in the documents).
export const AI_FIELDS = [
  ...new Set([...PURCHASE_LAYOUT, ...SALE_LAYOUT].flatMap((s) => s.fields.map((f) => f.key)).filter((k) => !REFERRAL_KEYS.includes(k))),
];

const num = (v: string | undefined) => {
  const n = Number((v ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
export const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Rough cash to close: price − deposits − mortgage (before closing costs and adjustments).
export function estimateToClose(d: MatterDetails): string | null {
  const price = num(d.price?.value);
  if (!price) return null;
  const rest = price - num(d.deposit1?.value) - num(d.deposit2?.value) - num(d.mortgageAmount?.value);
  return rest > 0 ? money(rest) : null;
}

export function cleanDetails(input: unknown): MatterDetails {
  const out: MatterDetails = {};
  if (!input || typeof input !== "object") return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>).slice(0, 200)) {
    if (!/^[a-zA-Z0-9]{1,40}$/.test(k) || !v || typeof v !== "object") continue;
    const x = v as Record<string, unknown>;
    const value = typeof x.value === "string" ? x.value.trim().slice(0, 500) : "";
    if (!value) continue;
    out[k] = { value, source: typeof x.source === "string" ? x.source.slice(0, 200) : null, ...(x.manual === true ? { manual: true } : {}) };
  }
  return out;
}

// ── Several buyers / sellers ─────────────────────────────────────────────────
// Buyer 1 is the Buyer section's own fields (buyerNames…). Buyer 2…6 each have
// their own name, email, phone, address and relationship to Buyer 1:
// buyer2Names, buyer2Email, buyer2Phone, buyer2Address, buyer2Relation (same for sellers).

export type PartySide = "buyer" | "seller";
export const MAX_PARTIES = 6;
export const PARTY_RELATIONS: { value: string; label: string }[] = [
  { value: "spouse", label: "Spouse" },
  { value: "partner", label: "Partner (not married)" },
  { value: "family", label: "Family member" },
  { value: "business_partner", label: "Business partner" },
  { value: "other", label: "Other" },
];
// How co-buyers take title (shown once there are two or more buyers).
export const VESTING_OPTIONS = ["Tenants by the entirety (married only)", "Joint tenants with right of survivorship", "Tenants in common"];
export const VESTING_KEY = "titleVesting";

export const partyPrefix = (side: PartySide, n: number) => (n <= 1 ? side : `${side}${n}`);
export const extraFields = (prefix: string) => [`${prefix}Names`, `${prefix}Email`, `${prefix}Phone`, `${prefix}Address`, `${prefix}Relation`];
export const EXTRA_PARTY_KEYS = (["buyer", "seller"] as PartySide[]).flatMap((side) =>
  Array.from({ length: MAX_PARTIES - 1 }, (_, i) => extraFields(partyPrefix(side, i + 2))).flat()
);

const isCompanyName = (name: string) => /^estate of\b|\bestate$|\btrust\b|\b(llc|inc|corp|corporation|company|l\.?p\.?|bank|association)\b/i.test(name);
// "William F Pivetz, Remi Barret" / "Joe & Ann Smith" → each person; a company or trust stays whole.
export function splitPartyNames(all: string): string[] {
  const t = all.trim();
  if (!t) return [];
  if (isCompanyName(t)) return [t];
  const parts = t.split(/,|;|&|\band\b/i).map((x) => x.trim()).filter((x) => x.length > 1);
  // "Joe & Ann Smith": the first name alone gets the shared family name.
  if (parts.length === 2 && !parts[0].includes(" ") && parts[1].includes(" ")) parts[0] = `${parts[0]} ${parts[1].split(/\s+/).pop()}`;
  return parts;
}

// The highest Buyer/Seller number in use (1 when only the main section is used).
export function partyCount(d: MatterDetails, side: PartySide): number {
  let n = 1;
  for (let i = 2; i <= MAX_PARTIES; i++) if (extraFields(partyPrefix(side, i)).some((k) => d[k]?.value)) n = i;
  return n;
}

export type PartyPerson = { prefix: string; name: string; email: string; phone: string; address: string; relation: string };
// Everyone on one side: the names in Buyer 1's box (several when written together),
// then Buyer 2, 3… Email and phone belong to the box they were typed in.
export function partyPeople(d: MatterDetails, side: PartySide): PartyPerson[] {
  const v = (k: string) => d[k]?.value?.trim() ?? "";
  const out: PartyPerson[] = [];
  const first = splitPartyNames(v(`${side}Names`));
  first.forEach((name, i) =>
    out.push({ prefix: side, name, email: i === 0 ? v(`${side}Email`) : "", phone: i === 0 ? v(`${side}Phone`) : "", address: v(`${side}Address`), relation: "" })
  );
  for (let i = 2; i <= MAX_PARTIES; i++) {
    const p = partyPrefix(side, i);
    const name = v(`${p}Names`);
    if (name) out.push({ prefix: p, name, email: v(`${p}Email`), phone: v(`${p}Phone`), address: v(`${p}Address`) || v(`${side}Address`), relation: v(`${p}Relation`) });
  }
  return out;
}
// "William F Pivetz, Remi Barret" — every buyer (or seller), for letters and subjects.
export const partyNames = (d: MatterDetails, side: PartySide) => partyPeople(d, side).map((p) => p.name).join(", ");

// Buyer 1's box holds several names: Buyer 1 keeps the first (and the email and
// phone), the others move to the next free Buyer 2, 3… boxes. {} when nothing to split.
export function splitChanges(d: MatterDetails, side: PartySide): Record<string, string> {
  const names = splitPartyNames(d[`${side}Names`]?.value ?? "");
  if (names.length < 2) return {};
  // Already in a Buyer 2, 3… box (a second reading of the documents): not added twice.
  const taken = Array.from({ length: MAX_PARTIES - 1 }, (_, i) => normPerson(d[`${partyPrefix(side, i + 2)}Names`]?.value ?? "")).filter(Boolean);
  const rest = names.slice(1).filter((n) => !taken.some((t) => samePersonLoose(t, normPerson(n))));
  const free = Array.from({ length: MAX_PARTIES - 1 }, (_, i) => partyPrefix(side, i + 2)).filter((p) => !d[`${p}Names`]?.value);
  if (free.length < rest.length) return {}; // not enough room: leave it as it is
  const changes: Record<string, string> = { [`${side}Names`]: names[0] };
  rest.forEach((name, i) => (changes[`${free[i]}Names`] = name));
  return changes;
}
