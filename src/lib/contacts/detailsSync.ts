import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanDetails, layoutFor, partyPeople, splitPartyNames, splitChanges, extraFields, partyPrefix, MAX_PARTIES, type MatterDetails, type PartySide } from "@/lib/matters/details";

// Matter details ↔ Contacts (our client, the other side, vendors, opposing attorneys, who referred the client).
// The people and companies in a matter's Details (realtors, attorneys, title
// company, lender, the other side…) are looked up in Contacts first:
//   • found  → empty Details fields are filled from the contact card (email,
//              phone, firm), and the card gets anything it was missing;
//   • not found → a contact is created: the company (law firm, brokerage…)
//              as a Vendor, and the person under it ("Works at").
// Everyone is also put on the matter's Related contacts with their role.
// No AI is used here; it is plain database matching.

const db = () => createAdminClient();

type Pro = { kind: "pro"; prefix: string; vendorType: string; role: string };
type Company = { kind: "company"; key: string; vendorType: string; role: string };
type Party = { kind: "party"; prefix: "buyer" | "seller" | "other" | "client"; role: string };
// A company with a main contact person and others on the file (lender: loan officer + processor…).
type Team = { kind: "team"; company: string; person: string; staff: string; vendorType: string; role: string; personRole: string; staffRole: string };
type Group = Pro | Company | Party | Team;

const GROUPS: Group[] = [
  { kind: "pro", prefix: "buyerAgent", vendorType: "Real estate agency", role: "Buyer's realtor" },
  { kind: "pro", prefix: "listingAgent", vendorType: "Real estate agency", role: "Listing agent" },
  { kind: "pro", prefix: "buyerAttorney", vendorType: "Law firm", role: "Buyer's attorney" },
  { kind: "pro", prefix: "sellerAttorney", vendorType: "Law firm", role: "Seller's attorney" },
  { kind: "pro", prefix: "otherAttorney", vendorType: "Law firm", role: "Other side's attorney" },
  // Who referred the client (the type comes from the Source field).
  { kind: "pro", prefix: "referral", vendorType: "", role: "Referred by" },
  { kind: "team", company: "titleCompany", person: "titleContact", staff: "titleTeam", vendorType: "Title company", role: "Title company", personRole: "Title officer", staffRole: "Title company team" },
  { kind: "team", company: "lender", person: "loanOfficer", staff: "lenderTeam", vendorType: "Lender / bank", role: "Lender", personRole: "Loan officer", staffRole: "Lender's team" },
  { kind: "company", key: "inspector", vendorType: "Inspector", role: "Inspector" },
  { kind: "company", key: "surveyor", vendorType: "Surveyor", role: "Surveyor" },
  { kind: "company", key: "settlementAgent", vendorType: "Other vendor", role: "Settlement agent" },
  { kind: "party", prefix: "buyer", role: "Buyer" },
  { kind: "party", prefix: "seller", role: "Seller" },
  { kind: "party", prefix: "other", role: "Other party" },
  { kind: "party", prefix: "client", role: "Client" },
];

// "Realtor" → the company is a Real estate agency, and so on.
function referralVendorType(source: string) {
  const s = source.toLowerCase();
  if (/attorney|lawyer|law firm|counsel/.test(s)) return "Law firm";
  if (/realtor|real estate|broker|agent/.test(s)) return "Real estate agency";
  if (/lender|bank|mortgage|loan/.test(s)) return "Lender / bank";
  if (/title/.test(s)) return "Title company";
  if (/insur/.test(s)) return "Insurance company";
  if (/accountant|cpa/.test(s)) return "Accountant";
  return "";
}

const keysOf = (g: Group) =>
  g.kind === "team"
    ? [g.company, `${g.person}Name`, `${g.person}Email`, `${g.person}Phone`, g.staff]
    : g.kind === "pro"
    ? [`${g.prefix}Firm`, `${g.prefix}Name`, `${g.prefix}Email`, `${g.prefix}Phone`, `${g.prefix}Staff`, ...(g.prefix === "referral" ? ["referralType"] : [])]
    : g.kind === "company"
      ? [g.key]
      : [
          `${g.prefix}Names`,
          `${g.prefix}Email`,
          `${g.prefix}Phone`,
          `${g.prefix}Address`,
          // Buyer 2, 3… / Seller 2, 3…
          ...(g.prefix === "buyer" || g.prefix === "seller" ? Array.from({ length: MAX_PARTIES - 1 }, (_, i) => extraFields(partyPrefix(g.prefix as PartySide, i + 2))).flat() : []),
        ];

import { normCompany, normPerson, samePersonLoose } from "@/lib/contacts/names";
import { clientCardForName } from "@/lib/contacts/toClientCard";
export { normCompany, normPerson };
const longestWord = (n: string) => n.split(" ").filter((w) => w.length >= 3).sort((a, b) => b.length - a.length)[0] ?? "";
const firstPhone = (c: ContactRow) => c.phone || c.mobile || c.work_phone || c.home_phone || null;
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

type ContactRow = {
  id: string;
  kind: string;
  name: string;
  short_name?: string | null;
  email: string | null;
  phone: string | null;
  mobile?: string | null;
  work_phone?: string | null;
  home_phone?: string | null;
  address?: string | null;
  role?: string | null;
  company?: string | null;
  employer_id?: string | null;
};

async function findCompany(orgId: string, name: string): Promise<ContactRow | null> {
  const target = normCompany(name);
  const word = longestWord(target);
  if (!target || !word) return null;
  const { data } = await db().from("contacts").select("*").eq("org_id", orgId).neq("kind", "person").ilike("name", `%${word}%`).limit(200);
  const rows = (data ?? []) as ContactRow[];
  return rows.find((r) => normCompany(r.name) === target || (!!r.short_name && normCompany(r.short_name) === target)) ?? null;
}

async function findPerson(orgId: string, name: string, email: string | null, employerId: string | null): Promise<ContactRow | null> {
  if (email) {
    const { data } = await db().from("contacts").select("*").eq("org_id", orgId).eq("kind", "person").ilike("email", email).limit(5);
    const hit = (data ?? []) as ContactRow[];
    if (hit.length) return hit.find((r) => r.employer_id === employerId) ?? hit[0];
  }
  const target = normPerson(name);
  const word = longestWord(target);
  if (!target || !word) return null;
  const { data } = await db().from("contacts").select("*").eq("org_id", orgId).eq("kind", "person").ilike("name", `%${word}%`).limit(200);
  const rows = (data ?? []) as ContactRow[];
  let same = rows.filter((r) => normPerson(r.name) === target);
  // Written a bit differently ("Remi Barret" for "Remi Pivetz-Barret"): only when there's exactly one.
  if (!same.length) {
    const loose = rows.filter((r) => samePersonLoose(normPerson(r.name), target));
    if (loose.length === 1) same = loose;
  }
  if (!same.length) return null;
  // Two people with the same name: the one at this company, or else only when there's just one.
  return same.find((r) => employerId && r.employer_id === employerId) ?? (same.length === 1 ? same[0] : null);
}

// Inserts a contact; before migration 0067 the newer columns are left out.
async function insertContact(orgId: string, userId: string | null, row: Record<string, unknown>): Promise<ContactRow | null> {
  const base = { org_id: orgId, created_by: userId, notes: "Added from a matter's details" };
  let r = await db().from("contacts").insert({ ...base, ...row }).select("*").single();
  if (r.error && /category|vendor_type|employer_id|42703|PGRST204/.test(`${r.error.code} ${r.error.message}`)) {
    const { name, kind, role, company, email, phone, address } = row as Record<string, unknown>;
    r = await db().from("contacts").insert({ ...base, name, kind, role: role ?? "", company: company ?? "", email: email ?? null, phone: phone ?? null, address: address ?? null }).select("*").single();
  }
  return r.error ? null : (r.data as ContactRow);
}

// Blanks on a contact card filled from the matter (never overwrites).
async function fillContact(orgId: string, c: ContactRow, v: { email?: string | null; phone?: string | null; address?: string | null; employerId?: string | null }) {
  const patch: Record<string, unknown> = {};
  if (v.email && !c.email) patch.email = v.email;
  if (v.phone && !firstPhone(c)) patch.phone = v.phone;
  if (v.address && !c.address) patch.address = v.address;
  if (v.employerId && !c.employer_id && c.kind === "person") patch.employer_id = v.employerId;
  if (!Object.keys(patch).length) return;
  const r = await db().from("contacts").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", c.id).eq("org_id", orgId);
  if (r.error && patch.employer_id) {
    delete patch.employer_id; // 0067 not run yet
    if (Object.keys(patch).length) await db().from("contacts").update(patch).eq("id", c.id).eq("org_id", orgId);
  }
}

async function linkToMatter(orgId: string, userId: string | null, matterId: string, contactId: string, role: string) {
  const { data } = await db().from("matter_contacts").select("id").eq("org_id", orgId).eq("matter_id", matterId).eq("contact_id", contactId).limit(1);
  if (data?.length) return false;
  const r = await db().from("matter_contacts").insert({ org_id: orgId, matter_id: matterId, contact_id: contactId, role, created_by: userId });
  return !r.error;
}

// A client record (Clients / Client Intake) with this name.
async function isClientRecord(orgId: string, name: string) {
  const target = normPerson(name);
  const word = longestWord(target);
  if (!word) return false;
  const { data } = await db().from("clients").select("name").eq("org_id", orgId).ilike("name", `%${word}%`).limit(100);
  return ((data ?? []) as { name: string }[]).some((c) => normPerson(c.name) === target || normCompany(c.name) === normCompany(name));
}

// "Mr. Joseph Zambardi & Mrs. Brenna Zambardi" ≈ "Joseph Zambardi, Brenna Zambardi": the same set of name words.
function nameWords(s: string): string {
  return [
    ...new Set(
      normPerson(s.replace(/&|\band\b|,|;/gi, " "))
        .split(" ")
        .filter((w) => w.length >= 2 && w !== "and")
    ),
  ]
    .sort()
    .join(" ");
}

// The matter's client from its Details: an existing client card with the same
// name(s); else a contact card with the same name(s) becomes a client card; else
// a new client card from the Details. Only when the matter has no client yet.
// Returns "matched" (already the matter's client), "linked" (set on the matter),
// "created" (new client card), or null when the matter already has another client.
async function assignClient(
  orgId: string,
  matterId: string,
  names: string,
  v: { email: string | null; phone: string | null; address: string | null; kind: string }
): Promise<"matched" | "linked" | "created" | null> {
  const key = nameWords(names);
  if (!key) return null;
  const { data: m } = await db().from("matters").select("client_id").eq("id", matterId).eq("org_id", orgId).maybeSingle();
  const current = (m as { client_id?: string | null } | null)?.client_id ?? null;
  const word = key.split(" ").sort((a, b) => b.length - a.length)[0];
  const { data: cl } = await db().from("clients").select("id, name").eq("org_id", orgId).ilike("name", `%${word}%`).limit(200);
  const clients = ((cl ?? []) as { id: string; name: string }[]).filter((c) => nameWords(c.name) === key);
  if (current) return clients.some((c) => c.id === current) ? "matched" : null; // never replace a client someone chose
  const set = async (clientId: string) => {
    await db().from("matters").update({ client_id: clientId }).eq("id", matterId).eq("org_id", orgId);
  };
  if (clients.length === 1) {
    await set(clients[0].id);
    return "linked";
  }
  if (clients.length > 1) {
    // Two client cards with the same name: the one with the same email, else let a person pick.
    const { data: rows } = await db().from("clients").select("id, email").in("id", clients.map((c) => c.id));
    const same = v.email ? ((rows ?? []) as { id: string; email: string | null }[]).filter((r) => (r.email ?? "").toLowerCase() === v.email!.toLowerCase()) : [];
    if (same.length !== 1) return null;
    await set(same[0].id);
    return "linked";
  }
  // A contact card with the same name(s) (e.g. from the Cards import) → a client card from it.
  const { data: ct } = await db().from("contacts").select("*").eq("org_id", orgId).ilike("name", `%${word}%`).limit(200);
  const contacts = ((ct ?? []) as (ContactRow & { category?: string | null; created_at?: string })[]).filter((c) => nameWords(c.name) === key);
  // Several cards with the same name (e.g. one from the Cards import and one made from these
  // Details): the one with the same email, else the one on this matter, else a Client card.
  let from: ContactRow | null = contacts.length === 1 ? contacts[0] : null;
  if (contacts.length > 1) {
    const byEmail = v.email ? contacts.filter((c) => (c.email ?? "").toLowerCase() === v.email!.toLowerCase()) : [];
    const { data: onMatter } = await db().from("matter_contacts").select("contact_id").eq("org_id", orgId).eq("matter_id", matterId);
    const linkedIds = new Set(((onMatter ?? []) as { contact_id: string | null }[]).map((r) => r.contact_id));
    from =
      byEmail[0] ??
      contacts.find((c) => linkedIds.has(c.id)) ??
      contacts.find((c) => c.category === "client") ??
      [...contacts].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))[0];
  }
  const type = (from ? from.kind : v.kind) === "person" ? "Individual" : "Legal entity";
  const { data: made, error } = await db()
    .from("clients")
    .insert({
      id: crypto.randomUUID(),
      org_id: orgId,
      name: from?.name ?? names.trim().slice(0, 200),
      description: from ? "Made from the contact card when the matter's details were filled in." : "Added from the matter's details.",
      status: "Active",
      type,
      email: from?.email || v.email,
      phone: (from ? firstPhone(from) : null) || v.phone,
      address: from?.address || v.address,
    })
    .select("id")
    .single();
  if (error || !made) return null;
  await set((made as { id: string }).id);
  return "created";
}

// "Ann Lee, Bob Ray" → each found in Contacts (or added) as working at the company, and put on the matter.
async function syncStaff(
  orgId: string,
  userId: string | null,
  matterId: string,
  names: string,
  company: ContactRow | null,
  v: { firm: string; role: string; category: string; vendorType: string },
  res: SyncResult
) {
  const list = names.split(/,|;|&|\band\b/i).map((x) => x.trim()).filter((x) => x.length > 1).slice(0, 8);
  for (const name of list) {
    res.people++;
    let p = await findPerson(orgId, name, null, company?.id ?? null);
    if (p) {
      res.matched++;
      await fillContact(orgId, p, { employerId: company?.id ?? null });
    } else {
      p = await insertContact(orgId, userId, { kind: "person", name, role: v.role, company: v.firm, category: v.category, vendor_type: v.vendorType, employer_id: company?.id ?? null });
      if (p) res.created++;
    }
    if (p && (await linkToMatter(orgId, userId, matterId, p.id, v.role))) res.linked++;
  }
}

const partyKind = (name: string) =>
  /^estate of\b|\bestate$/i.test(name) ? "estate" : /\btrust\b/i.test(name) ? "trust" : /\b(llc|inc|corp|corporation|company|l\.?p\.?|bank|association)\b/i.test(name) ? "company" : "person";

// Blanks on a client card filled from the matter (never overwrites).
async function fillClient(orgId: string, clientId: string, v: { email: string | null; phone: string | null; address: string | null }) {
  const { data } = await db().from("clients").select("email, phone, address").eq("id", clientId).eq("org_id", orgId).maybeSingle();
  const cur = (data ?? {}) as { email?: string | null; phone?: string | null; address?: string | null };
  const patch: Record<string, string> = {};
  if (v.email && !cur.email) patch.email = v.email;
  if (v.phone && !cur.phone) patch.phone = v.phone;
  if (v.address && !cur.address) patch.address = v.address;
  if (Object.keys(patch).length) await db().from("clients").update(patch).eq("id", clientId).eq("org_id", orgId);
}

// A client card's contact twin (kept in Contacts as a Client), so it can be linked to
// other people (spouse, partner…). Made when needed.
export async function twinContact(orgId: string, userId: string | null, clientId: string, create = true): Promise<string | null> {
  const { data } = await db().from("contacts").select("id").eq("org_id", orgId).eq("client_id", clientId).limit(1);
  const found = ((data ?? []) as { id: string }[])[0]?.id;
  if (found || !create) return found ?? null;
  const { data: cl } = await db().from("clients").select("name, type, email, phone, address").eq("id", clientId).eq("org_id", orgId).maybeSingle();
  const c = cl as { name: string; type?: string | null; email?: string | null; phone?: string | null; address?: string | null } | null;
  if (!c) return null;
  const made = await insertContact(orgId, userId, {
    kind: c.type === "Legal entity" ? "company" : "person",
    name: c.name,
    email: c.email ?? null,
    phone: c.phone ?? null,
    address: c.address ?? null,
    category: "client",
    client_id: clientId,
  });
  return made?.id ?? null;
}

// "Relationship to Buyer 1" (Spouse, Partner…) → the two are linked in Contacts, both ways.
// An existing link between them is left as it is.
const RELATION_LINK: Record<string, { type: string; back: string; note: string }> = {
  spouse: { type: "spouse", back: "spouse", note: "" },
  partner: { type: "partner", back: "partner", note: "" },
  family: { type: "other", back: "other", note: "Family member" },
  business_partner: { type: "business_partner", back: "business_partner", note: "" },
  other: { type: "other", back: "other", note: "" },
};
async function linkRelations(orgId: string, userId: string | null, people: { prefix: string; name: string; relation: string }[], cardOf: Map<string, { contactId?: string; clientId?: string }>) {
  const first = people[0];
  if (!first) return;
  const idOf = async (p: { prefix: string; name: string }) => {
    const card = cardOf.get(p.prefix + "|" + p.name);
    if (!card) return null;
    return card.contactId ?? (card.clientId ? await twinContact(orgId, userId, card.clientId) : null);
  };
  for (const p of people.slice(1)) {
    const rel = RELATION_LINK[p.relation];
    if (!rel) continue;
    try {
      const [a, b] = [await idOf(first), await idOf(p)];
      if (!a || !b || a === b) continue;
      const { data: had, error } = await db().from("contact_links").select("id").eq("org_id", orgId).eq("contact_id", a).eq("related_id", b).limit(1);
      if (error || had?.length) continue; // 0077 not run yet, or already linked
      // A row (A → B, type) reads "B is A's <type>".
      await db().from("contact_links").insert([
        { org_id: orgId, contact_id: a, related_id: b, type: rel.type, note: rel.note, created_by: userId },
        { org_id: orgId, contact_id: b, related_id: a, type: rel.back, note: rel.note, created_by: userId },
      ]);
    } catch (e) {
      console.error("Linking co-buyers failed:", e);
    }
  }
}

export type SyncResult = { created: number; matched: number; linked: number; filled: number; people: number }; // people = names/companies found in Details

// keys: only the groups these Details fields belong to (all groups when left out).
export async function syncDetailsWithContacts(orgId: string, userId: string | null, matterId: string, keys?: string[]): Promise<SyncResult> {
  const res: SyncResult = { created: 0, matched: 0, linked: 0, filled: 0, people: 0 };
  const { data: m } = await db().from("matters").select("*").eq("id", matterId).eq("org_id", orgId).maybeSingle();
  const matter = m as { details?: unknown; matter_code?: string | null; category?: string | null } | null;
  if (!matter || !("details" in matter)) return res;
  const details = cleanDetails(matter.details);
  const { side } = layoutFor({ matterCode: matter.matter_code, category: matter.category });
  // Several buyers (or sellers) read from the documents into one box: each gets their
  // own Buyer 1, 2… box. A box typed by hand is left for the Split button.
  if (side && (!keys || keys.some((k) => /^(buyer|seller)Names$/.test(k)))) {
    let split = false;
    for (const ps of ["buyer", "seller"] as PartySide[]) {
      const box = details[`${ps}Names`];
      if (!box || box.manual) continue;
      for (const [k, value] of Object.entries(splitChanges(details, ps))) {
        details[k] = { value, source: box.source ?? null };
        split = true;
      }
    }
    if (split) await db().from("matters").update({ details }).eq("id", matterId).eq("org_id", orgId);
  }
  // Our own client is in Clients already; the other side goes to Contacts.
  const ourParty = side ?? "client";
  const fills: MatterDetails = {};
  const val = (k: string) => details[k]?.value?.trim() ?? "";
  const fill = (k: string, v: string | null | undefined) => {
    if (v && v.trim() && !val(k) && !fills[k]) fills[k] = { value: v.trim(), source: "Contacts" };
  };

  const groups = GROUPS.filter((g) => !keys || keysOf(g).some((k) => keys.includes(k)));
  for (const g of groups) {
    try {
      if (g.kind === "pro") {
        const vendorType = g.prefix === "referral" ? referralVendorType(val("referralType")) : g.vendorType;
        // A referral from a past client or a friend isn't a vendor.
        const category = vendorType ? "vendor" : "other";
        const firmName = val(`${g.prefix}Firm`);
        const personName = val(`${g.prefix}Name`);
        const email = val(`${g.prefix}Email`).toLowerCase();
        const phone = val(`${g.prefix}Phone`);
        if (!firmName && !personName) continue;
        res.people++;
        let company = firmName ? await findCompany(orgId, firmName) : null;
        if (company) res.matched++;
        else if (firmName) {
          company = await insertContact(orgId, userId, { kind: "company", name: firmName, category, vendor_type: vendorType });
          if (company) res.created++;
        }
        let person: ContactRow | null = null;
        if (personName) {
          person = await findPerson(orgId, personName, isEmail(email) ? email : null, company?.id ?? null);
          if (person) {
            res.matched++;
            await fillContact(orgId, person, { email: isEmail(email) ? email : null, phone: phone || null, employerId: company?.id ?? null });
          } else {
            person = await insertContact(orgId, userId, {
              kind: "person",
              name: personName,
              role: g.role,
              company: firmName,
              email: isEmail(email) ? email : null,
              phone: phone || null,
              category,
              vendor_type: vendorType,
              employer_id: company?.id ?? null,
            });
            if (person) res.created++;
          }
        }
        // Blanks in Details from the contact cards.
        if (person) {
          fill(`${g.prefix}Email`, person.email);
          fill(`${g.prefix}Phone`, firstPhone(person));
          if (!firmName && person.employer_id) {
            const { data: emp } = await db().from("contacts").select("name").eq("id", person.employer_id).eq("org_id", orgId).maybeSingle();
            fill(`${g.prefix}Firm`, (emp as { name?: string } | null)?.name ?? person.company ?? null);
          } else if (!firmName) fill(`${g.prefix}Firm`, person.company ?? null);
        }
        const link = person ?? company;
        if (link && (await linkToMatter(orgId, userId, matterId, link.id, g.role))) res.linked++;
        const staff = val(`${g.prefix}Staff`);
        if (staff) await syncStaff(orgId, userId, matterId, staff, company, { firm: firmName, role: `${g.role} (staff)`, category, vendorType }, res);
      } else if (g.kind === "team") {
        const name = val(g.company);
        const personName = val(`${g.person}Name`);
        const email = val(`${g.person}Email`).toLowerCase();
        const phone = val(`${g.person}Phone`);
        const staff = val(g.staff);
        if (!name && !personName && !staff) continue;
        let company: ContactRow | null = null;
        if (name) {
          res.people++;
          company = await findCompany(orgId, name);
          if (company) res.matched++;
          else {
            company = await insertContact(orgId, userId, { kind: "company", name, category: "vendor", vendor_type: g.vendorType });
            if (company) res.created++;
          }
          if (company && (await linkToMatter(orgId, userId, matterId, company.id, g.role))) res.linked++;
        }
        if (personName) {
          res.people++;
          let person = await findPerson(orgId, personName, isEmail(email) ? email : null, company?.id ?? null);
          if (person) {
            res.matched++;
            await fillContact(orgId, person, { email: isEmail(email) ? email : null, phone: phone || null, employerId: company?.id ?? null });
          } else {
            person = await insertContact(orgId, userId, {
              kind: "person",
              name: personName,
              role: g.personRole,
              company: name,
              email: isEmail(email) ? email : null,
              phone: phone || null,
              category: "vendor",
              vendor_type: g.vendorType,
              employer_id: company?.id ?? null,
            });
            if (person) res.created++;
          }
          if (person) {
            fill(`${g.person}Email`, person.email);
            fill(`${g.person}Phone`, firstPhone(person));
            if (await linkToMatter(orgId, userId, matterId, person.id, g.personRole)) res.linked++;
          }
        }
        if (staff) await syncStaff(orgId, userId, matterId, staff, company, { firm: name, role: g.staffRole, category: "vendor", vendorType: g.vendorType }, res);
      } else if (g.kind === "company") {
        const name = val(g.key);
        if (!name) continue;
        res.people++;
        let company = await findCompany(orgId, name);
        if (company) res.matched++;
        else {
          company = await insertContact(orgId, userId, { kind: "company", name, category: "vendor", vendor_type: g.vendorType });
          if (company) res.created++;
        }
        if (company && (await linkToMatter(orgId, userId, matterId, company.id, g.role))) res.linked++;
      } else {
        // Our own client goes to Contacts as a Client (checked for conflicts); the other side as Other.
        const ours = g.prefix === ourParty;
        if (g.prefix === "client" && ourParty !== "client") continue;
        const role = ours && g.prefix !== "client" ? `${g.role} (our client)` : g.role;
        const all = val(`${g.prefix}Names`);
        const sideKey: PartySide | null = g.prefix === "buyer" || g.prefix === "seller" ? g.prefix : null;
        // Everyone on this side, each with the email/phone typed in their own box.
        // Several names written together in one box share it, so nobody gets it.
        const together = splitPartyNames(all).length > 1;
        const people = sideKey
          ? partyPeople(details, sideKey).map((p) => (p.prefix === sideKey && together ? { ...p, email: "", phone: "" } : p))
          : (partyKind(all) === "person" ? all.split(/,|;|\band\b|&/i) : [all])
              .map((x) => x.trim())
              .filter((x) => x.length > 1)
              .map((name) => ({ prefix: g.prefix, name, email: "", phone: "", address: val(`${g.prefix}Address`), relation: "" }));
        if (!people.length) continue;
        if (!sideKey && people.length === 1) {
          people[0].email = val(`${g.prefix}Email`);
          people[0].phone = val(`${g.prefix}Phone`);
        }
        res.people += people.length;
        const one = people.length === 1;
        const email = val(`${g.prefix}Email`).toLowerCase();
        const phone = val(`${g.prefix}Phone`);
        const address = val(`${g.prefix}Address`);
        // Who each person became (for "Relationship to Buyer 1").
        const cardOf = new Map<string, { contactId?: string; clientId?: string }>();
        // Our client: the matter's Client (at the top, next to Status) is set to the
        // matching client card, made from a matching contact card if needed.
        if (ours) {
          const done = await assignClient(orgId, matterId, all || people[0].name, { email: isEmail(email) ? email : null, phone: phone || null, address: address || null, kind: partyKind(all || people[0].name) });
          if (done) {
            if (done === "created") res.created++;
            else res.matched++;
            res.linked += done === "linked" || done === "created" ? 1 : 0;
            // One client: the client card is enough. Several (e.g. two buyers):
            // each also gets their own client card on the matter, below.
            if (one) continue;
          }
        }
        // Several of our clients (e.g. two buyers): each gets a full client card,
        // linked to the matter with their role (like the matter's Client).
        if (ours && !one) {
          for (const p of people.slice(0, MAX_PARTIES + 2)) {
            const kind = partyKind(p.name);
            const contact = kind === "person" ? await findPerson(orgId, p.name, isEmail(p.email.toLowerCase()) ? p.email.toLowerCase() : null, null) : null;
            const clientId = await clientCardForName(orgId, p.name, kind, contact && (contact as { category?: string | null }).category === "client" ? contact.id : null);
            if (!clientId) continue;
            res.matched++;
            cardOf.set(p.prefix + "|" + p.name, { clientId });
            await fillClient(orgId, clientId, { email: isEmail(p.email.toLowerCase()) ? p.email.toLowerCase() : null, phone: p.phone || null, address: p.address || null });
            const { data: on } = await db().from("matter_contacts").select("id").eq("org_id", orgId).eq("matter_id", matterId).eq("client_id", clientId).limit(1);
            if (!on?.length) {
              const r = await db().from("matter_contacts").insert({ org_id: orgId, matter_id: matterId, client_id: clientId, role, created_by: userId });
              if (!r.error) res.linked++;
            }
          }
          await linkRelations(orgId, userId, people, cardOf);
          continue;
        }
        for (const p of people.slice(0, MAX_PARTIES + 2)) {
          const kind = partyKind(p.name);
          const pEmail = isEmail(p.email.toLowerCase()) ? p.email.toLowerCase() : null;
          // Our client may already be a client record (Client Intake): use that, don't add a second card.
          if (ours && (await isClientRecord(orgId, p.name))) {
            res.matched++;
            continue;
          }
          let c = kind === "person" ? await findPerson(orgId, p.name, pEmail, null) : await findCompany(orgId, p.name);
          if (c) {
            res.matched++;
            await fillContact(orgId, c, { email: pEmail, phone: p.phone || null, address: p.address || null });
          } else {
            c = await insertContact(orgId, userId, {
              kind,
              name: p.name,
              role,
              email: pEmail,
              phone: p.phone || null,
              address: p.address || null,
              category: ours ? "client" : "other",
            });
            if (c) res.created++;
          }
          if (c) cardOf.set(p.prefix + "|" + p.name, { contactId: c.id });
          // Blanks in this person's own box, from their contact card.
          const ownBox = p.prefix !== g.prefix || !together;
          if (c && ownBox) {
            fill(`${p.prefix}Email`, c.email);
            fill(`${p.prefix}Phone`, firstPhone(c));
            if (p.prefix === g.prefix) fill(`${p.prefix}Address`, c.address ?? null);
          }
          if (c && (await linkToMatter(orgId, userId, matterId, c.id, role))) res.linked++;
        }
        await linkRelations(orgId, userId, people, cardOf);
      }
    } catch (e) {
      console.error(`Details → Contacts (${g.kind === "company" ? g.key : g.kind === "team" ? g.company : g.prefix}) failed:`, e);
    }
  }

  // Save what was filled from Contacts (only into fields that are still empty).
  if (Object.keys(fills).length) {
    const { data: again } = await db().from("matters").select("details").eq("id", matterId).eq("org_id", orgId).maybeSingle();
    const now = cleanDetails((again as { details?: unknown } | null)?.details);
    for (const [k, v] of Object.entries(fills)) {
      if (now[k]) continue;
      now[k] = v;
      res.filled++;
    }
    if (res.filled) await db().from("matters").update({ details: now }).eq("id", matterId).eq("org_id", orgId);
  }
  return res;
}

// The matter's client from its Details, when it has none yet (no AI; runs when the
// matter's Details are opened, so older matters get theirs too). True when set.
export async function ensureClient(orgId: string, matterId: string): Promise<boolean> {
  const { data: m } = await db().from("matters").select("*").eq("id", matterId).eq("org_id", orgId).maybeSingle();
  const matter = m as { client_id?: string | null; details?: unknown; matter_code?: string | null; category?: string | null } | null;
  if (!matter || matter.client_id || !("details" in matter)) return false;
  const details = cleanDetails(matter.details);
  const { side } = layoutFor({ matterCode: matter.matter_code, category: matter.category });
  const prefix = side ?? "client";
  const names = details[`${prefix}Names`]?.value?.trim();
  if (!names) return false;
  const email = details[`${prefix}Email`]?.value?.trim() ?? "";
  const done = await assignClient(orgId, matterId, names, {
    email: isEmail(email) ? email.toLowerCase() : null,
    phone: details[`${prefix}Phone`]?.value?.trim() || null,
    address: details[`${prefix}Address`]?.value?.trim() || null,
    kind: partyKind(names),
  });
  return done === "linked" || done === "created";
}
