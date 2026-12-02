import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentOrgId } from "@/lib/data/org";
import { ContactInputError } from "@/lib/data/contacts";
import { normPerson, normCompany, samePersonLoose } from "@/lib/contacts/names";

// A client kept as a plain contact card (Cards import, or made from a matter's
// documents) opens as a full client card in Client Intake, like every other
// client: the matching client card if there is one, else one made from the
// contact. The contact's matters move to the client card; the contact card is
// then removed, unless other contacts are linked to it (spouse, employees…).

type Row = {
  id: string;
  kind: string;
  name: string;
  email: string | null;
  phone: string | null;
  mobile?: string | null;
  work_phone?: string | null;
  home_phone?: string | null;
  address: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  notes: string | null;
};

const db = () => createAdminClient();

export async function clientCardForContact(contactId: string): Promise<{ clientId: string; made: boolean }> {
  return clientCardFromContact(await getCurrentOrgId(), contactId);
}

export async function clientCardFromContact(orgId: string, contactId: string): Promise<{ clientId: string; made: boolean }> {
  const { data } = await db().from("contacts").select("*").eq("org_id", orgId).eq("id", contactId).maybeSingle();
  const c = data as Row | null;
  if (!c) throw new ContactInputError("That contact wasn't found. Reload the page.");
  const person = c.kind === "person";
  const phone = c.mobile || c.phone || c.work_phone || c.home_phone || null;
  const address = [c.address, [c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter((x) => x && x.trim()).join(", ") || null;

  // 1. A client card for the same person already? The one it belongs to, else the same
  // email, else the same name (only when it's the only one).
  let clientId: string | null = null;
  const own = (c as Row & { client_id?: string | null }).client_id;
  if (own) {
    const { data: mine } = await db().from("clients").select("id").eq("org_id", orgId).eq("id", own).maybeSingle();
    if (mine) clientId = own;
  }
  if (!clientId && c.email) {
    const { data: byEmail } = await db().from("clients").select("id").eq("org_id", orgId).ilike("email", c.email).limit(2);
    if ((byEmail ?? []).length === 1) clientId = (byEmail as { id: string }[])[0].id;
  }
  if (!clientId) {
    const key = person ? normPerson(c.name) : normCompany(c.name);
    const word = key.split(" ").sort((a, b) => b.length - a.length)[0];
    if (word && word.length > 1) {
      const { data: cands } = await db().from("clients").select("id, name").eq("org_id", orgId).ilike("name", `%${word}%`).limit(200);
      const same = ((cands ?? []) as { id: string; name: string }[]).filter((x) => (person ? samePersonLoose(normPerson(x.name), key) : normCompany(x.name) === key));
      if (same.length === 1) clientId = same[0].id;
    }
  }

  let made = false;
  if (clientId) {
    // Fill the client card's blanks from the contact (never overwrite).
    const { data: cl } = await db().from("clients").select("email, phone, address").eq("id", clientId).maybeSingle();
    const cur = (cl ?? {}) as { email?: string | null; phone?: string | null; address?: string | null };
    const patch: Record<string, string> = {};
    if (!cur.email && c.email) patch.email = c.email;
    if (!cur.phone && phone) patch.phone = phone;
    if (!cur.address && address) patch.address = address;
    if (Object.keys(patch).length) await db().from("clients").update(patch).eq("id", clientId).eq("org_id", orgId);
  } else {
    // 2. A new client card with the contact's details (the card fills in first/last name, title… from them).
    const { data: row, error } = await db()
      .from("clients")
      .insert({
        id: crypto.randomUUID(),
        org_id: orgId,
        name: c.name,
        description: (c.notes ?? "").slice(0, 2000),
        status: "Active",
        type: person ? "Individual" : "Legal entity",
        email: c.email,
        phone,
        address,
      })
      .select("id")
      .single();
    if (error || !row) throw error ?? new Error("client card not made");
    clientId = (row as { id: string }).id;
    made = true;
  }

  // 3. The contact's matters (Buyer, Seller…) now point at the client card.
  const { data: links } = await db().from("matter_contacts").select("id, matter_id").eq("org_id", orgId).eq("contact_id", contactId);
  for (const l of (links ?? []) as { id: string; matter_id: string }[]) {
    const { error } = await db().from("matter_contacts").update({ contact_id: null, client_id: clientId }).eq("id", l.id);
    // The client card is on that matter already: the contact's line is no longer needed.
    if (error) await db().from("matter_contacts").delete().eq("id", l.id);
  }

  // 4. The contact card goes, unless other contacts are linked to it.
  const [{ count: linked }, { count: staff }] = await Promise.all([
    db().from("contact_links").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("contact_id", contactId),
    db().from("contacts").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("employer_id", contactId),
  ]);
  if (!linked && !staff) await db().from("contacts").delete().eq("org_id", orgId).eq("id", contactId);
  else await db().from("contacts").update({ client_id: clientId }).eq("org_id", orgId).eq("id", contactId);
  return { clientId, made };
}

// Our client named on a matter (one of several buyers…): their client card —
// the one with this name, else one made from their contact card, else a new one.
export async function clientCardForName(orgId: string, name: string, kind: string, contactId: string | null): Promise<string | null> {
  const person = kind === "person";
  const key = person ? normPerson(name) : normCompany(name);
  const word = key.split(" ").sort((a, b) => b.length - a.length)[0];
  if (!word || word.length < 2) return null;
  // A co-buyer / co-seller already in Contacts but not marked as a client (e.g. made
  // from the documents as a plain person): they're our client, so their contact card
  // becomes (or joins) their client card. Vendors and government contacts are left alone.
  if (!contactId) {
    const { data: same } = await db().from("contacts").select("id, name, kind, category").eq("org_id", orgId).ilike("name", `%${word}%`).limit(200);
    const hits = ((same ?? []) as { id: string; name: string; kind: string; category: string | null }[]).filter(
      (x) => (person ? x.kind === "person" && samePersonLoose(normPerson(x.name), key) : x.kind !== "person" && normCompany(x.name) === key) && !["vendor", "government"].includes(x.category ?? "")
    );
    if (hits.length === 1) {
      const { clientId } = await clientCardFromContact(orgId, hits[0].id);
      // Kept as a contact too (linked to others): it now shows as a client, opening the client card.
      await db().from("contacts").update({ category: "client" }).eq("org_id", orgId).eq("id", hits[0].id);
      return clientId;
    }
  }
  const { data: cands } = await db().from("clients").select("id, name").eq("org_id", orgId).ilike("name", `%${word}%`).limit(200);
  const same = ((cands ?? []) as { id: string; name: string }[]).filter((x) => (person ? samePersonLoose(normPerson(x.name), key) : normCompany(x.name) === key));
  if (same.length === 1) return same[0].id;
  if (same.length > 1) return same.find((x) => normPerson(x.name) === key)?.id ?? same[0].id;
  if (contactId) return (await clientCardFromContact(orgId, contactId)).clientId;
  const { data: row } = await db()
    .from("clients")
    .insert({ id: crypto.randomUUID(), org_id: orgId, name: name.trim().slice(0, 200), description: "Added from the matter's details.", status: "Active", type: person ? "Individual" : "Legal entity" })
    .select("id")
    .single();
  return (row as { id: string } | null)?.id ?? null;
}
