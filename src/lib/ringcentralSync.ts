import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessToken, api, rcConfigured, RingCentralError } from "@/lib/ringcentral";

// Two-way texts: brings texts from the person's RingCentral message store into
// LawPower. A text is put on the matter its phone number was last texted from
// (or received on), in both directions: replies coming in, and texts sent from
// the RingCentral app. The person who texted gets an alert for each reply.
// Runs every 10 minutes (cron) and whenever a matter's Communication tab opens.

const db = () => createAdminClient();
const last10 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-10);

type RcText = {
  id: string | number;
  direction?: "Inbound" | "Outbound";
  creationTime?: string;
  subject?: string;
  messageStatus?: string;
  from?: { phoneNumber?: string; name?: string };
  to?: { phoneNumber?: string; name?: string }[];
};

export async function syncTexts(userId: string, orgId: string): Promise<{ added: number; replies: number }> {
  if (!rcConfigured()) return { added: 0, replies: 0 };
  let token: string;
  try {
    ({ token } = await accessToken(userId));
  } catch (e) {
    if (e instanceof RingCentralError) return { added: 0, replies: 0 }; // not connected / needs reconnecting
    throw e;
  }
  const s = db();
  const { data: conn } = await s.from("ringcentral_connections").select("*").eq("user_id", userId).maybeSingle();
  const since = (conn as { sms_synced_at?: string | null } | null)?.sms_synced_at;
  // A little overlap so nothing at the edge is missed (repeats are skipped below).
  const dateFrom = new Date(since ? Date.parse(since) - 10 * 60_000 : Date.now() - 3 * 86400_000).toISOString();
  const started = new Date().toISOString();
  const list = await api<{ records?: RcText[] }>(
    token,
    `/restapi/v1.0/account/~/extension/~/message-store?${new URLSearchParams({ messageType: "SMS", dateFrom, perPage: "250" })}`
  );
  const texts = (list.records ?? []).filter((t) => t.subject && !/Failed$/.test(t.messageStatus ?? ""));
  if (!texts.length) {
    await s.from("ringcentral_connections").update({ sms_synced_at: started }).eq("user_id", userId).then(() => undefined, () => undefined);
    return { added: 0, replies: 0 };
  }

  // Which matter each phone number belongs to: where it was last texted (newest wins).
  const { data: known } = await s
    .from("matter_messages")
    .select("matter_id, phone, sent_at, message_id")
    .eq("org_id", orgId)
    .eq("channel", "sms")
    .not("phone", "is", null)
    .order("sent_at", { ascending: false })
    .limit(5000);
  const matterOf = new Map<string, string>();
  const seenIds = new Set<string>();
  for (const k of (known ?? []) as { matter_id: string; phone: string; message_id: string | null }[]) {
    const n = last10(k.phone);
    if (n.length === 10 && !matterOf.has(n)) matterOf.set(n, k.matter_id);
    if (k.message_id) seenIds.add(k.message_id);
  }

  let added = 0;
  let replies = 0;
  for (const t of texts.sort((a, b) => (a.creationTime ?? "").localeCompare(b.creationTime ?? ""))) {
    const mid = `rc:${t.id}`;
    if (seenIds.has(mid)) continue;
    const inbound = t.direction === "Inbound";
    const other = inbound ? t.from?.phoneNumber : t.to?.[0]?.phoneNumber;
    const matterId = matterOf.get(last10(other));
    if (!matterId) continue; // a number never texted from a matter: we can't tell which matter it's about
    const body = (t.subject ?? "").slice(0, 5000);
    const sentAt = t.creationTime ?? new Date().toISOString();
    // Sent from LawPower before texts kept their RingCentral id: the same text is already there.
    if (!inbound) {
      const { data: dup } = await s
        .from("matter_messages")
        .select("id")
        .eq("org_id", orgId)
        .eq("matter_id", matterId)
        .eq("channel", "sms")
        .eq("direction", "out")
        .eq("body_text", body)
        .gte("sent_at", new Date(Date.parse(sentAt) - 10 * 60_000).toISOString())
        .lte("sent_at", new Date(Date.parse(sentAt) + 10 * 60_000).toISOString())
        .limit(1);
      if (dup?.length) continue;
    }
    const { error } = await s.from("matter_messages").insert({
      org_id: orgId,
      matter_id: matterId,
      channel: "sms",
      direction: inbound ? "in" : "out",
      source: "thread",
      phone: other ?? null,
      subject: "",
      snippet: body.slice(0, 500),
      body_text: body,
      sent_at: sentAt,
      message_id: mid,
      mailbox_user_id: userId,
      created_by: userId,
    });
    if (error) {
      if (error.code === "23505") continue; // saved at the same moment by another sync
      throw error;
    }
    seenIds.add(mid);
    added++;
    if (inbound) {
      replies++;
      const { data: m } = await s.from("matters").select("title, matter_number").eq("id", matterId).maybeSingle();
      const mt = m as { title?: string; matter_number?: string | null } | null;
      const who = t.from?.name || other || "Someone";
      await s
        .from("notifications")
        .insert({
          org_id: orgId,
          user_id: userId,
          kind: "text_received",
          ref_id: matterId,
          title: `${[mt?.matter_number, mt?.title].filter(Boolean).join(" · ")}: “${body.slice(0, 120)}”`.slice(0, 300),
          actor_name: String(who).slice(0, 120),
        })
        .then(() => undefined, () => undefined); // the alert needs 0093; the text is saved either way
    }
  }
  await s.from("ringcentral_connections").update({ sms_synced_at: started }).eq("user_id", userId).then(() => undefined, () => undefined);
  return { added, replies };
}

// Everyone connected to RingCentral (the cron).
export async function syncAllTexts() {
  const { data } = await db().from("ringcentral_connections").select("user_id, org_id").limit(500);
  let added = 0;
  const failed: string[] = [];
  for (const c of (data ?? []) as { user_id: string; org_id: string }[]) {
    try {
      added += (await syncTexts(c.user_id, c.org_id)).added;
    } catch (e) {
      failed.push(c.user_id);
      console.error("Text sync failed:", (e as Error).message);
    }
  }
  return { people: (data ?? []).length, added, failed: failed.length };
}
