import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentOrgId } from "@/lib/data/org";
import { ContactInputError } from "@/lib/data/contacts";
import { coreFields, emptyProfile, formatAddress, newPerson, normalizeProfile, parsePersonName, personName, type CardType, type ContactKind as LineKind, type ContactLine, type Profile } from "@/lib/clients/card";

// The full card (the same one clients have) for any contact: realtors,
// attorneys, title officers, the other side… Opened from Contacts. The card's
// details are kept in contacts.profile (migration 0078); name, email, phone,
// address and notes are kept in step so lists, emails and matching still work.

export class ContactCardSetupError extends Error {
  constructor() {
    super("The full contact card needs a one-time database update: run supabase/migrations/0078_contact_profiles.sql in the Supabase SQL editor. Name, email, phone and address were saved; the other details will be kept once it's run.");
  }
}

type Row = {
  id: string;
  kind: string;
  name: string;
  role: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  mobile?: string | null;
  work_phone?: string | null;
  home_phone?: string | null;
  fax?: string | null;
  address: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  notes: string | null;
  category?: string | null;
  vendor_type?: string | null;
  employer_id?: string | null;
  profile?: unknown;
};

const db = () => createAdminClient();
const typeOf = (kind: string): CardType => (kind === "person" ? "person" : "company");
const norm = (s: string) => s.replace(/\D/g, "") || s.trim().toLowerCase();

// Puts a value in the first empty line of that kind, or adds a line, unless it's there already.
function ensureLine(lines: ContactLine[], kind: LineKind, value: string | null | undefined) {
  const v = (value ?? "").trim();
  if (!v || lines.some((l) => l.value.trim() && norm(l.value) === norm(v))) return lines;
  const empty = lines.findIndex((l) => l.kind === kind && !l.value.trim());
  if (empty >= 0) return lines.map((l, i) => (i === empty ? { ...l, value: v } : l));
  return [...lines, { kind, value: v }];
}

// The contact as a card: the saved card, brought up to date with the contact's
// own columns (they can change elsewhere: matter details, Outlook, imports).
export function profileOf(c: Row): { cardType: CardType; profile: Profile } {
  const cardType = typeOf(c.kind);
  const p = c.profile ? normalizeProfile(c.profile) : emptyProfile();
  if (cardType === "person") {
    const first = p.people[0] ?? newPerson();
    // The name changed elsewhere (or there's no card yet): take it from the contact.
    if (c.name.trim() && personName(first).toLowerCase() !== c.name.trim().toLowerCase()) Object.assign(first, parsePersonName(c.name));
    let lines = first.contacts;
    lines = ensureLine(lines, "Email", c.email);
    lines = ensureLine(lines, "Cell", c.mobile);
    lines = ensureLine(lines, "Phone", c.phone);
    lines = ensureLine(lines, "Phone", c.work_phone);
    lines = ensureLine(lines, "Phone", c.home_phone);
    lines = ensureLine(lines, "Fax", c.fax);
    first.contacts = lines;
    if (!first.employer && c.company) first.employer = c.company;
    p.people[0] = first;
  } else {
    if (c.name.trim() && p.company.name.trim() !== c.name.trim()) p.company.name = c.name.trim();
    let lines = p.company.contacts;
    lines = ensureLine(lines, "Email", c.email);
    lines = ensureLine(lines, "Phone", c.phone);
    lines = ensureLine(lines, "Phone", c.work_phone);
    lines = ensureLine(lines, "Cell", c.mobile);
    lines = ensureLine(lines, "Fax", c.fax);
    p.company.contacts = lines;
  }
  if (!formatAddress(p.address.street) && (c.address || c.city || c.zip)) {
    p.address.street = { ...p.address.street, street: c.address ?? "", city: c.city ?? "", state: c.state ?? "", zip: c.zip ?? "" };
  }
  if (!p.notes.trim() && c.notes) p.notes = c.notes;
  return { cardType, profile: p };
}

async function load(orgId: string, id: string): Promise<Row> {
  const { data } = await db().from("contacts").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
  if (!data) throw new ContactInputError("That contact wasn't found. It may have been deleted or merged.");
  return data as Row;
}

const meta = (c: Row) => ({
  kind: c.kind,
  category: c.category ?? "",
  vendorType: c.vendor_type ?? "",
  role: c.role ?? "",
  employerId: c.employer_id ?? null,
});

export async function getContactCard(id: string) {
  const c = await load(await getCurrentOrgId(), id);
  return { card: { id: c.id, ...profileOf(c) }, contact: meta(c) };
}

export async function saveContactCard(id: string, body: unknown) {
  const orgId = await getCurrentOrgId();
  const c = await load(orgId, id);
  const b = (body ?? {}) as { cardType?: string; profile?: unknown };
  const cardType: CardType = b.cardType === "company" ? "company" : "person";
  const profile = normalizeProfile(b.profile);
  const core = coreFields(cardType, profile);
  if (!core.name) throw new ContactInputError(cardType === "company" ? "Enter the company's name." : "Enter a name.");
  const lines = cardType === "company" ? profile.company.contacts : profile.people.flatMap((x) => x.contacts);
  const first = (kind: LineKind) => lines.find((l) => l.kind === kind && l.value.trim())?.value.trim() ?? null;
  const street = profile.address.street;
  const kind = cardType === "person" ? "person" : c.kind === "person" ? "company" : c.kind; // trusts and estates stay what they are
  const row: Record<string, unknown> = {
    kind,
    name: core.name.slice(0, 200),
    email: first("Email"),
    phone: first("Phone") ?? first("Cell"),
    address: [street.street, street.aptNo ? `${street.aptType || "Apt."} ${street.aptNo}` : ""].filter((x) => x && x.trim()).join(" ") || null,
    notes: profile.notes.slice(0, 5000),
    updated_at: new Date().toISOString(),
  };
  const extra: Record<string, unknown> = {
    mobile: first("Cell"),
    fax: first("Fax"),
    city: street.city.trim() || null,
    state: street.state.trim() || null,
    zip: street.zip.trim() || null,
    // Work and home numbers now live in the card's phone lines (kept in "phone" / "mobile").
    work_phone: null,
    home_phone: null,
  };
  if (cardType === "person") {
    const p = profile.people[0];
    if (p?.employer.trim() && !c.employer_id) row.company = p.employer.trim().slice(0, 200);
  } else row.company = "";

  let { error } = await db().from("contacts").update({ ...row, ...extra, profile }).eq("org_id", orgId).eq("id", id);
  if (error && /profile/.test(error.message ?? "")) {
    // Before migration 0078: keep the main details, then say what's needed.
    ({ error } = await db().from("contacts").update({ ...row, ...extra }).eq("org_id", orgId).eq("id", id));
    if (!error) throw new ContactCardSetupError();
  }
  if (error && (error.code === "42703" || error.code === "PGRST204")) ({ error } = await db().from("contacts").update(row).eq("org_id", orgId).eq("id", id));
  if (error) throw error;
  return { id, ...profileOf({ ...c, ...row, ...extra, profile } as Row) };
}

const GROUPS = ["", "client", "vendor", "government", "other"];

// The contact's group (Client, Vendor…), type, role and the company they work at.
export async function saveContactMeta(id: string, body: unknown) {
  const orgId = await getCurrentOrgId();
  const c = await load(orgId, id);
  const b = (body ?? {}) as { category?: unknown; vendorType?: unknown; role?: unknown; employerId?: unknown };
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof b.category === "string") {
    if (!GROUPS.includes(b.category)) throw new ContactInputError("Pick a group.");
    patch.category = b.category;
    if (b.category !== "vendor" && b.category !== "government") patch.vendor_type = "";
  }
  if (typeof b.vendorType === "string") patch.vendor_type = b.vendorType.trim().slice(0, 60);
  if (typeof b.role === "string") patch.role = b.role.trim().slice(0, 100);
  if (b.employerId === null || typeof b.employerId === "string") {
    const emp = b.employerId as string | null;
    if (emp) {
      if (c.kind !== "person") throw new ContactInputError("Only a person can work at a company.");
      if (emp === id) throw new ContactInputError("A contact can't work at itself.");
      const { data } = await db().from("contacts").select("id, kind, name").eq("org_id", orgId).eq("id", emp).maybeSingle();
      if (!data || (data as { kind: string }).kind === "person") throw new ContactInputError("Pick a company for “Works at”.");
      patch.employer_id = emp;
      patch.company = (data as { name: string }).name;
    } else patch.employer_id = null;
  }
  const { data, error } = await db().from("contacts").update(patch).eq("org_id", orgId).eq("id", id).select("*").maybeSingle();
  if (error) throw error;
  return meta((data ?? c) as Row);
}
