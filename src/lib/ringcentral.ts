import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { encrypt, decrypt } from "@/lib/integrations/store";

// RingCentral (migration 0073): each person signs in with RingCentral once;
// texts from a matter then go out from their RingCentral number, and are saved
// to the matter. Needs LawPower's RingCentral app keys in the server settings:
// RINGCENTRAL_CLIENT_ID and RINGCENTRAL_CLIENT_SECRET (RINGCENTRAL_SERVER
// optional, for RingCentral's test environment).

const db = () => createAdminClient();
export const rcServer = () => (process.env.RINGCENTRAL_SERVER || "https://platform.ringcentral.com").replace(/\/$/, "");
export const rcConfigured = () => !!(process.env.RINGCENTRAL_CLIENT_ID && process.env.RINGCENTRAL_CLIENT_SECRET);
const basic = () => `Basic ${Buffer.from(`${process.env.RINGCENTRAL_CLIENT_ID}:${process.env.RINGCENTRAL_CLIENT_SECRET}`).toString("base64")}`;

const EXPIRED = "Your RingCentral sign-in expired. Click Reconnect RingCentral below (it takes a few seconds), then send again.";

export class RingCentralError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Tokens = { access_token: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number };
async function tokenCall(body: Record<string, string>): Promise<Tokens> {
  const r = await fetch(`${rcServer()}/restapi/oauth/token`, {
    method: "POST",
    headers: { Authorization: basic(), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new RingCentralError(r.status === 400 ? 401 : 502, (d as { error_description?: string }).error_description ?? "RingCentral didn't accept the sign-in. Please connect again.");
  return d as Tokens;
}

export function authorizeUrl(redirectUri: string, state: string) {
  const q = new URLSearchParams({ response_type: "code", client_id: process.env.RINGCENTRAL_CLIENT_ID ?? "", redirect_uri: redirectUri, state });
  return `${rcServer()}/restapi/oauth/authorize?${q}`;
}

export async function api<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${rcServer()}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (d as { message?: string; errors?: { message?: string }[] }).errors?.[0]?.message ?? (d as { message?: string }).message;
    throw new RingCentralError(r.status === 401 ? 401 : 502, msg ? `RingCentral: ${msg}` : "RingCentral couldn't do that. Please try again.");
  }
  return d as T;
}

// After RingCentral's sign-in: keep the tokens and find the number texts go from.
export async function finishConnect(orgId: string, userId: string, code: string, redirectUri: string) {
  const t = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  let fromNumber: string | null = null;
  let accountName: string | null = null;
  try {
    const nums = await api<{ records?: { phoneNumber: string; features?: string[] }[] }>(t.access_token, "/restapi/v1.0/account/~/extension/~/phone-number?perPage=100");
    fromNumber = (nums.records ?? []).find((n) => (n.features ?? []).includes("SmsSender"))?.phoneNumber ?? null;
    const me = await api<{ name?: string; contact?: { email?: string } }>(t.access_token, "/restapi/v1.0/account/~/extension/~");
    accountName = me.contact?.email ?? me.name ?? null;
  } catch {
    // Saved anyway; the number is looked up again when texting.
  }
  const now = Date.now();
  const { error } = await db()
    .from("ringcentral_connections")
    .upsert({
      user_id: userId,
      org_id: orgId,
      access_token: encrypt(t.access_token),
      refresh_token: t.refresh_token ? encrypt(t.refresh_token) : null,
      expires_at: new Date(now + (t.expires_in ?? 3600) * 1000).toISOString(),
      refresh_expires_at: t.refresh_token_expires_in ? new Date(now + t.refresh_token_expires_in * 1000).toISOString() : null,
      from_number: fromNumber,
      account_name: accountName,
      connected_at: new Date(now).toISOString(),
    });
  if (error) throw new RingCentralError(503, "RingCentral needs a database update first (migration 0073).");
}

type Row = { user_id: string; access_token: string; refresh_token: string | null; expires_at: string | null; from_number: string | null; account_name: string | null };
async function connection(userId: string): Promise<Row | null> {
  const { data, error } = await db().from("ringcentral_connections").select("*").eq("user_id", userId).maybeSingle();
  return error ? null : (data as Row | null);
}

export async function rcStatus(userId: string) {
  const c = rcConfigured() ? await connection(userId) : null;
  // Signed in, but the sign-in has run out and can't be renewed: needs Connect again.
  const expired = !!c && !c.refresh_token && !!c.expires_at && Date.parse(c.expires_at) < Date.now();
  return {
    configured: rcConfigured(),
    connected: !!c,
    expired,
    // RingCentral gave no renewable sign-in: texting stops an hour after connecting
    // until refresh tokens are turned on for LawPower's RingCentral app.
    refreshable: !!c?.refresh_token,
    fromNumber: c?.from_number ?? null,
    account: c?.account_name ?? null,
  };
}

export async function disconnect(userId: string) {
  await db().from("ringcentral_connections").delete().eq("user_id", userId);
}

export async function accessToken(userId: string): Promise<{ token: string; row: Row }> {
  const row = await connection(userId);
  if (!row) throw new RingCentralError(409, "Connect RingCentral first (Settings → Integrations → RingCentral).");
  if (row.expires_at && Date.parse(row.expires_at) > Date.now() + 60_000) return { token: decrypt(row.access_token), row };
  if (!row.refresh_token) throw new RingCentralError(401, EXPIRED);
  let t: Tokens;
  try {
    t = await tokenCall({ grant_type: "refresh_token", refresh_token: decrypt(row.refresh_token) });
  } catch (e) {
    // The renewal itself ran out (RingCentral keeps it for about a week of no use): connect again.
    if (e instanceof RingCentralError && e.status === 401) {
      await db().from("ringcentral_connections").update({ refresh_token: null }).eq("user_id", userId);
      throw new RingCentralError(401, EXPIRED);
    }
    throw e;
  }
  await db()
    .from("ringcentral_connections")
    .update({
      access_token: encrypt(t.access_token),
      refresh_token: t.refresh_token ? encrypt(t.refresh_token) : row.refresh_token,
      expires_at: new Date(Date.now() + (t.expires_in ?? 3600) * 1000).toISOString(),
    })
    .eq("user_id", userId);
  return { token: t.access_token, row };
}

// "(732) 555-0100" → "+17325550100" (US numbers without a country code).
export function e164(phone: string): string | null {
  const t = phone.trim();
  const digits = t.replace(/\D/g, "");
  if (t.startsWith("+") && digits.length >= 8) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export type SmsNumber = { phoneNumber: string; label: string };
type RcNumber = { phoneNumber: string; features?: string[]; usageType?: string; label?: string; type?: string };
const USAGE: Record<string, string> = {
  DirectNumber: "Direct line",
  MainCompanyNumber: "Company main number",
  CompanyNumber: "Company number",
  AdditionalCompanyNumber: "Company number",
  CompanyFaxNumber: "Company fax",
  ForwardedNumber: "Forwarded number",
  ForwardedCompanyNumber: "Forwarded company number",
  ContactCenterNumber: "Contact center",
  BusinessMobileNumber: "Business mobile",
};
async function smsNumbersWith(token: string): Promise<SmsNumber[]> {
  const nums = await api<{ records?: RcNumber[] }>(token, "/restapi/v1.0/account/~/extension/~/phone-number?perPage=100");
  return (nums.records ?? [])
    .filter((n) => (n.features ?? []).includes("SmsSender"))
    .map((n) => ({ phoneNumber: n.phoneNumber, label: n.label || USAGE[n.usageType ?? ""] || "RingCentral number" }));
}

// The person's RingCentral numbers that can send texts (to pick which one a text goes from).
export async function listSmsNumbers(userId: string): Promise<{ numbers: SmsNumber[]; current: string | null }> {
  const { token, row } = await accessToken(userId);
  return { numbers: await smsNumbersWith(token), current: row.from_number };
}

// Send a text from one of the person's RingCentral numbers: the one picked (and
// remembered for next time), or the last one used.
export async function sendSms(userId: string, to: string, text: string, fromChoice?: string | null) {
  const num = e164(to);
  if (!num) throw new RingCentralError(400, "That phone number doesn't look right. Use a 10-digit US number, or +country code.");
  if (!text.trim()) throw new RingCentralError(400, "Type the message first.");
  const { token, row } = await accessToken(userId);
  let from = row.from_number;
  const picked = fromChoice ? e164(fromChoice) : null;
  if (picked && picked !== from) {
    const mine = await smsNumbersWith(token);
    if (!mine.some((n) => n.phoneNumber === picked)) throw new RingCentralError(400, "That number can't send texts for you in RingCentral. Pick another number.");
    from = picked;
    await db().from("ringcentral_connections").update({ from_number: from }).eq("user_id", userId);
  }
  if (!from) {
    from = (await smsNumbersWith(token))[0]?.phoneNumber ?? null;
    if (!from) throw new RingCentralError(409, "Your RingCentral user has no number that can send texts. Ask your RingCentral admin to turn on SMS for your number.");
    await db().from("ringcentral_connections").update({ from_number: from }).eq("user_id", userId);
  }
  const sent = await api<RcMessage>(token, "/restapi/v1.0/account/~/extension/~/sms", { method: "POST", body: JSON.stringify({ from: { phoneNumber: from }, to: [{ phoneNumber: num }], text: text.slice(0, 1000) }) });
  const delivery = await checkDelivery(token, sent);
  return { from, to: num, id: sent.id != null ? String(sent.id) : null, ...delivery };
}

// ---- Delivery check: RingCentral accepts a text first and only later knows whether it arrived.
type RcMessage = { id?: string | number; messageStatus?: string; errorCode?: string; deliveryErrorCode?: string; smsDeliveryTime?: string };

const FAILED = new Set(["DeliveryFailed", "SendingFailed"]);

// RingCentral's error codes → plain English. Unknown codes fall back to a general reason.
export function failureReason(code?: string | null): string {
  const c = (code ?? "").toUpperCase();
  if (/-430$|-432$|10DLC|TCR/.test(c))
    return "The text wasn't delivered: your RingCentral number isn't registered for business texting (10DLC) yet. Your RingCentral admin needs to finish the registration, then texts will go through.";
  if (/-431$/.test(c)) return "The text wasn't delivered: your RingCentral toll-free number isn't verified for texting yet. Ask your RingCentral admin to complete toll-free verification.";
  if (/-413$|OPT|STOP/.test(c)) return "The text wasn't delivered: this person has replied STOP to texts from your number. They need to text START back before you can text them.";
  if (/-411$|-412$|-400$/.test(c)) return "The text wasn't delivered: the phone number may be wrong, a landline, or unable to receive texts. Check the number and try again.";
  if (/-470$|-471$|SPAM|FILTER/.test(c)) return "The text wasn't delivered: the mobile carrier blocked it as possible spam. Try rewording it (avoid links and shortened URLs) or call the person.";
  return `The text wasn't delivered. RingCentral reported a delivery failure${code ? ` (code ${code})` : ""}. If this keeps happening, your number may not be registered for business texting (10DLC) yet.`;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Ask RingCentral's message store a few times (about 12 seconds in all) whether the text arrived.
async function checkDelivery(token: string, first: RcMessage): Promise<{ status: "delivered" | "sent" | "failed"; reason?: string }> {
  let m = first;
  const done = (x: RcMessage) => x.messageStatus === "Delivered" || FAILED.has(x.messageStatus ?? "");
  if (!done(m) && m.id != null) {
    for (const ms of [1500, 2000, 2500, 3000, 3000]) {
      await wait(ms);
      try {
        m = await api<RcMessage>(token, `/restapi/v1.0/account/~/extension/~/message-store/${encodeURIComponent(String(m.id))}`);
      } catch {
        break; // Couldn't ask: treat as sent, not confirmed.
      }
      if (done(m)) break;
    }
  }
  if (FAILED.has(m.messageStatus ?? "")) return { status: "failed", reason: failureReason(m.errorCode ?? m.deliveryErrorCode) };
  return { status: m.messageStatus === "Delivered" ? "delivered" : "sent" };
}
