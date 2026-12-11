import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getCurrentOrgId, NoWorkspaceError } from "@/lib/data/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAccessToken } from "@/lib/mail/tokens";
import { getUserConnections } from "@/lib/data/oauth";

export const dynamic = "force-dynamic";

type Person = { name: string; email: string; role: string };
const isEmail = (e: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e);

// GET ?q=mar → up to 12 people with an email whose name or address has every word:
// the firm's staff, clients, LawPower contacts, and the person's own Outlook contacts.
// For the To / Cc / Bcc boxes of a new email.
export async function GET(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    const orgId = await getCurrentOrgId();
    const words = (new URL(request.url).searchParams.get("q") ?? "").toLowerCase().replace(/[%_,()'"*\\]/g, " ").split(/\s+/).filter((w) => w.length >= 2).slice(0, 4);
    if (!words.length) return NextResponse.json({ people: [] });
    const longest = [...words].sort((a, b) => b.length - a.length)[0];
    const db = createAdminClient();
    const like = `name.ilike.%${longest}%,email.ilike.%${longest}%`;

    const [staff, clients, contacts, outlook] = await Promise.all([
      db.from("profiles").select("full_name, email").eq("org_id", orgId).limit(200),
      db.from("clients").select("name, email").eq("org_id", orgId).not("email", "is", null).or(like).limit(100),
      db.from("contacts").select("name, email, company").eq("org_id", orgId).not("email", "is", null).or(like).limit(150),
      outlookContacts(user.id, longest).catch(() => [] as Person[]),
    ]);

    const out: Person[] = [];
    const seen = new Set<string>();
    const add = (name: string | null | undefined, email: string | null | undefined, role: string) => {
      for (const raw of (email ?? "").split(/[,;\s]+/)) {
        const e = raw.trim().toLowerCase();
        if (!isEmail(e) || seen.has(e)) continue;
        const n = (name ?? "").trim() || e;
        if (!words.every((w) => `${n} ${e}`.toLowerCase().includes(w))) continue;
        seen.add(e);
        out.push({ name: n, email: e, role });
      }
    };
    for (const p of (staff.data ?? []) as { full_name?: string | null; email?: string | null }[]) add(p.full_name, p.email, "Firm staff");
    for (const c of (clients.data ?? []) as { name: string; email: string | null }[]) add(c.name, c.email, "Client");
    for (const c of (contacts.data ?? []) as { name: string; email: string | null; company?: string | null }[]) add(c.name, c.email, c.company ? `Contact · ${c.company}` : "Contact");
    for (const p of outlook) add(p.name, p.email, p.role);
    const first = words[0];
    out.sort((a, b) => Number(!a.name.toLowerCase().startsWith(first)) - Number(!b.name.toLowerCase().startsWith(first)) || a.name.localeCompare(b.name));
    return NextResponse.json({ people: out.slice(0, 12) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof NoWorkspaceError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("GET /api/mail/people failed:", e);
    return NextResponse.json({ people: [] });
  }
}

// The signed-in person's own Outlook contacts whose name starts with the word
// (needs the Contacts permission; without it this just finds nothing).
async function outlookContacts(userId: string, word: string): Promise<Person[]> {
  const conns = await getUserConnections(userId);
  if (!conns.some((c) => c.provider === "microsoft")) return [];
  const { token } = await getAccessToken(userId, "microsoft");
  const w = word.replace(/'/g, "''");
  const filter = `startswith(displayName,'${w}') or startswith(givenName,'${w}') or startswith(surname,'${w}') or startswith(companyName,'${w}')`;
  const url = `https://graph.microsoft.com/v1.0/me/contacts?$filter=${encodeURIComponent(filter)}&$select=displayName,emailAddresses,companyName&$top=15`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!res.ok) return [];
  const d = (await res.json()) as { value?: { displayName?: string; companyName?: string; emailAddresses?: { address?: string; name?: string }[] }[] };
  const out: Person[] = [];
  for (const c of d.value ?? []) for (const e of c.emailAddresses ?? []) if (e.address) out.push({ name: c.displayName || e.name || e.address, email: e.address, role: c.companyName ? `Outlook · ${c.companyName}` : "Outlook contact" });
  return out;
}
