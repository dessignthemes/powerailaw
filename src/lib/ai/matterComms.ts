import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Everything said about a matter outside its documents, for the AI that works out
// the key dates and details: the matter's emails and texts, phone logs, the
// Notes tab and the private notes. Oldest first; the newest win when the total
// is too long to send.

export type CommItem = { id: string; title: string; date: string; text: string };

const db = () => createAdminClient();
const clean = (s: string | null | undefined, max: number) => (s ?? "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
// The quoted earlier messages under a reply ("On Tue, … wrote:", "From: …") are cut,
// since those emails are usually on the matter themselves.
const newPart = (body: string) => {
  const cut = body.search(/\n(On .{5,120} wrote:|-{2,} ?Original Message|From: .+\n(Sent|Date): )/i);
  return cut > 200 ? body.slice(0, cut) : body;
};
const day = (iso: string) => iso.slice(0, 10);

export async function matterCommunications(orgId: string, matterId: string, budget = 60_000): Promise<CommItem[]> {
  const s = db();
  const [msgs, notes, calls, matter] = await Promise.all([
    s.from("matter_messages").select("*").eq("org_id", orgId).eq("matter_id", matterId).order("sent_at", { ascending: false }).limit(300),
    s.from("matter_notes").select("body, created_at, created_by").eq("org_id", orgId).eq("matter_id", matterId).order("created_at", { ascending: false }).limit(200),
    s.from("communications").select("*").eq("org_id", orgId).eq("matter_id", matterId).order("occurred_at", { ascending: false }).limit(200),
    s.from("matters").select("*").eq("org_id", orgId).eq("id", matterId).maybeSingle(),
  ]);
  const items: (CommItem & { at: string })[] = [];

  for (const m of (msgs.data ?? []) as { id: string; channel: string; direction: string; subject: string; from_name: string; from_email: string; to_text: string; phone: string | null; sent_at: string; snippet: string; body_text: string | null }[]) {
    if (m.channel === "sms") {
      const text = clean(m.body_text ?? m.snippet, 2000);
      if (!text) continue;
      items.push({ id: m.id, at: m.sent_at, date: day(m.sent_at), title: `Text ${m.direction === "out" ? "sent to" : "received from"} ${m.phone ?? "unknown"}`, text });
    } else {
      const body = clean(newPart(m.body_text ?? m.snippet), 6000);
      if (!body) continue;
      const who = m.direction === "out" ? `sent to ${m.to_text || "?"}` : `from ${m.from_name || m.from_email}`;
      items.push({ id: m.id, at: m.sent_at, date: day(m.sent_at), title: `Email ${who}: ${m.subject || "(no subject)"}`.slice(0, 200), text: body });
    }
  }
  if (!notes.error) {
    const ids = [...new Set(((notes.data ?? []) as { created_by: string | null }[]).map((n) => n.created_by).filter(Boolean))] as string[];
    const { data: ps } = ids.length ? await s.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
    const names = new Map(((ps ?? []) as { id: string; full_name: string | null; email: string }[]).map((p) => [p.id, p.full_name || p.email]));
    for (const n of (notes.data ?? []) as { body: string; created_at: string; created_by: string | null }[]) {
      const text = clean(n.body, 4000);
      if (text) items.push({ id: `note-${n.created_at}`, at: n.created_at, date: day(n.created_at), title: `Note by ${(n.created_by && names.get(n.created_by)) || "staff"}`, text });
    }
  }
  if (!calls.error) {
    for (const c of (calls.data ?? []) as { id: string; kind: string; direction: string; contact_name: string; subject: string; body: string; occurred_at: string }[]) {
      const text = clean([c.subject, c.body].filter(Boolean).join(": "), 3000);
      if (!text) continue;
      const what = c.kind === "call" ? (c.direction === "out" ? "Phone call to" : "Phone call from") : "Message with";
      items.push({ id: c.id, at: c.occurred_at, date: day(c.occurred_at), title: `${what} ${c.contact_name || "someone"}`.slice(0, 200), text });
    }
  }
  const priv = clean((matter.data as { private_notes?: string | null } | null)?.private_notes, 6000);
  if (priv) {
    const at = (matter.data as { updated_at?: string } | null)?.updated_at ?? new Date().toISOString();
    items.push({ id: "private-notes", at, date: day(at), title: "Private notes on the matter", text: priv });
  }

  // Newest first until the budget is used, then handed over oldest first.
  items.sort((a, b) => b.at.localeCompare(a.at));
  const out: CommItem[] = [];
  let left = budget;
  for (const i of items) {
    if (left <= 500) break;
    const text = i.text.slice(0, left);
    left -= text.length + i.title.length + 60;
    out.push({ id: i.id, title: i.title, date: i.date, text });
  }
  return out.reverse();
}

// A short fingerprint of the communications, so a reading knows they changed.
export function commsFingerprint(items: CommItem[]) {
  return items.length ? `c${items.length}:${items[items.length - 1].date}` : "";
}
