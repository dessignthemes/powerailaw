import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentOrgId } from "@/lib/data/org";
import { getSessionUser } from "@/lib/auth";
import { ContactInputError } from "@/lib/data/contacts";
import { INVERSE, isLinkType, type LinkType } from "@/lib/contacts/linkTypes";
import { normPerson } from "@/lib/contacts/names";

// Links between contacts (spouse, parent/child…), stored both ways (migration 0077).

export type ContactLink = { relatedId: string; name: string; kind: string; email: string | null; phone: string | null; type: LinkType; note: string };
// Someone who may be this person's spouse: on the same matter in the same role
// (e.g. both buyers) with the same family name or address. Shown to confirm.
export type LinkSuggestion = { relatedId: string; name: string; reason: string };

const db = () => createAdminClient();
const missingTable = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /contact_links/.test(e.message ?? ""));

async function inOrg(orgId: string, ids: string[]) {
  const { data } = await db().from("contacts").select("id").eq("org_id", orgId).in("id", ids);
  return (data ?? []).length === new Set(ids).size;
}

// Family names, hyphenated ones split: "Remi Pivetz-Barret" → pivetz, barret.
function familyNames(name: string): string[] {
  const words = normPerson(name).split(" ").filter(Boolean);
  if (words.length < 2) return [];
  const raw = name.split(/[,&]/)[0].trim().split(/\s+/).pop() ?? "";
  return [...new Set([words[words.length - 1], ...raw.toLowerCase().split("-").map((x) => x.replace(/[^a-z]/g, ""))])].filter((x) => x.length > 1);
}

export async function listLinks(contactId: string): Promise<{ links: ContactLink[]; suggestions: LinkSuggestion[]; setupRequired: boolean }> {
  const orgId = await getCurrentOrgId();
  const { data, error } = await db().from("contact_links").select("related_id, type, note").eq("org_id", orgId).eq("contact_id", contactId);
  if (error) {
    if (missingTable(error)) return { links: [], suggestions: [], setupRequired: true };
    throw error;
  }
  const rows = ((data ?? []) as { related_id: string; type: LinkType; note: string }[]).filter((r) => r.related_id !== contactId);
  const ids = rows.map((r) => r.related_id);
  const { data: people } = ids.length
    ? await db().from("contacts").select("id, name, kind, email, phone").eq("org_id", orgId).in("id", ids)
    : { data: [] as { id: string; name: string; kind: string; email: string | null; phone: string | null }[] };
  const byId = new Map(((people ?? []) as { id: string; name: string; kind: string; email: string | null; phone: string | null }[]).map((p) => [p.id, p]));
  const links = rows
    .map((r) => {
      const p = byId.get(r.related_id);
      return p ? { relatedId: p.id, name: p.name, kind: p.kind, email: p.email, phone: p.phone, type: r.type, note: r.note ?? "" } : null;
    })
    .filter((x): x is ContactLink => !!x)
    .sort((a, b) => a.name.localeCompare(b.name));

  // Possible spouses: co-buyers / co-sellers (same matter, same role) sharing a family name or address.
  const suggestions: LinkSuggestion[] = [];
  const { data: me } = await db().from("contacts").select("id, name, kind, address").eq("id", contactId).eq("org_id", orgId).maybeSingle();
  const self = me as { id: string; name: string; kind: string; address: string | null } | null;
  if (self?.kind === "person") {
    const { data: mine } = await db().from("matter_contacts").select("matter_id, role").eq("contact_id", contactId).limit(50);
    const roleKey = (r: string | null) => (r ?? "").replace(/\s*\(our client\)\s*/i, "").trim().toLowerCase();
    const myRows = (mine ?? []) as { matter_id: string; role: string | null }[];
    const partyRoles = new Set(["buyer", "seller", "client", "other party"]);
    const wanted = myRows.filter((r) => partyRoles.has(roleKey(r.role)));
    if (wanted.length) {
      const { data: others } = await db()
        .from("matter_contacts")
        .select("matter_id, role, contact_id")
        .in(
          "matter_id",
          wanted.map((r) => r.matter_id)
        )
        .neq("contact_id", contactId)
        .limit(200);
      const candidates = ((others ?? []) as { matter_id: string; role: string | null; contact_id: string | null }[]).filter(
        (o) => o.contact_id && wanted.some((w) => w.matter_id === o.matter_id && roleKey(w.role) === roleKey(o.role)) && !ids.includes(o.contact_id)
      );
      const cids = [...new Set(candidates.map((c) => c.contact_id!))];
      if (cids.length) {
        const { data: cs } = await db().from("contacts").select("id, name, kind, address").eq("org_id", orgId).in("id", cids);
        const mineFam = familyNames(self.name);
        const addr = (a: string | null) => (a ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
        for (const c of (cs ?? []) as { id: string; name: string; kind: string; address: string | null }[]) {
          if (c.kind !== "person") continue;
          const sameName = familyNames(c.name).some((f) => mineFam.includes(f));
          const sameAddr = !!addr(self.address) && addr(self.address) === addr(c.address);
          if (sameName || sameAddr) suggestions.push({ relatedId: c.id, name: c.name, reason: sameName ? "same family name, on a matter together" : "same address, on a matter together" });
        }
      }
    }
  }
  return { links, suggestions, setupRequired: false };
}

export async function addLink(contactId: string, input: { relatedId?: unknown; type?: unknown; note?: unknown }) {
  const orgId = await getCurrentOrgId();
  const user = await getSessionUser();
  const relatedId = typeof input.relatedId === "string" ? input.relatedId : "";
  if (!relatedId || relatedId === contactId) throw new ContactInputError("Pick someone else to link to.");
  if (!isLinkType(input.type)) throw new ContactInputError("Pick how they're related.");
  if (!(await inOrg(orgId, [contactId, relatedId]))) throw new ContactInputError("That contact wasn't found.");
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 200) : "";
  const type = input.type;
  // One link per pair: replace whatever was there, both ways.
  await db().from("contact_links").delete().eq("org_id", orgId).or(`and(contact_id.eq.${contactId},related_id.eq.${relatedId}),and(contact_id.eq.${relatedId},related_id.eq.${contactId})`);
  const { error } = await db()
    .from("contact_links")
    .insert([
      { org_id: orgId, contact_id: contactId, related_id: relatedId, type, note, created_by: user?.id ?? null },
      { org_id: orgId, contact_id: relatedId, related_id: contactId, type: INVERSE[type], note, created_by: user?.id ?? null },
    ]);
  if (error) {
    if (missingTable(error)) throw new ContactInputError("Linking contacts needs a one-time database update (migration 0077). Please ask whoever manages LawPower to run it.");
    throw error;
  }
}

export async function removeLink(contactId: string, relatedId: string) {
  const orgId = await getCurrentOrgId();
  const { error } = await db().from("contact_links").delete().eq("org_id", orgId).or(`and(contact_id.eq.${contactId},related_id.eq.${relatedId}),and(contact_id.eq.${relatedId},related_id.eq.${contactId})`);
  if (error && !missingTable(error)) throw error;
}
