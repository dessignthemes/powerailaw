import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeProfile, type ContactPerson } from "@/lib/clients/card";

// The "People we deal with" on the cards of a matter's companies, estates,
// trusts and firms (the matter's client and its linked contacts), so each
// matter shows them under that company: e.g. the executrix under the estate.

export type CardPeople = { kind: "client" | "contact"; id: string; name: string; role: string; matterClient: boolean; href: string; people: ContactPerson[] };

export async function matterCardPeople(orgId: string, matterId: string): Promise<CardPeople[]> {
  const db = createAdminClient();
  const { data: m } = await db.from("matters").select("client_id").eq("org_id", orgId).eq("id", matterId).maybeSingle();
  if (!m) return [];
  const clientId = (m as { client_id: string | null }).client_id;
  const { data: links } = await db.from("matter_contacts").select("contact_id, client_id, role").eq("org_id", orgId).eq("matter_id", matterId);
  const rows = (links ?? []) as { contact_id: string | null; client_id: string | null; role: string | null }[];
  const clientIds = [...new Set([clientId, ...rows.map((r) => r.client_id)].filter((x): x is string => !!x))];
  const contactIds = [...new Set(rows.map((r) => r.contact_id).filter((x): x is string => !!x))];
  const roleOf = (field: "client_id" | "contact_id", id: string) => rows.find((r) => r[field] === id)?.role ?? "";
  const out: CardPeople[] = [];
  const take = (kind: "client" | "contact", r: { id: string; name: string; profile?: unknown }) => {
    if (!r.profile) return;
    const people = normalizeProfile(r.profile).company.contactPeople.filter((p) => p.name.trim());
    if (!people.length) return;
    out.push({
      kind,
      id: r.id,
      name: r.name,
      role: kind === "client" ? (r.id === clientId ? "Client" : roleOf("client_id", r.id)) : roleOf("contact_id", r.id),
      matterClient: kind === "client" && r.id === clientId,
      href: kind === "client" ? `/dashboard/client-intake?card=${r.id}` : `/dashboard/records?contact=${r.id}`,
      people,
    });
  };
  if (clientIds.length) {
    const { data } = await db.from("clients").select("id, name, profile").eq("org_id", orgId).in("id", clientIds);
    for (const r of (data ?? []) as { id: string; name: string; profile?: unknown }[]) take("client", r);
  }
  if (contactIds.length) {
    const { data, error } = await db.from("contacts").select("id, name, profile").eq("org_id", orgId).in("id", contactIds);
    if (!error) for (const r of (data ?? []) as { id: string; name: string; profile?: unknown }[]) take("contact", r);
  }
  return out;
}
