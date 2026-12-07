import "server-only";
import { MailError, getAccessToken, hasGoogleScope } from "@/lib/mail/tokens";
import { getUserConnections } from "@/lib/data/oauth";
import type { MailProvider } from "@/lib/mail/types";

export type SyncedEvent = {
  id: string;
  provider: MailProvider;
  title: string;
  start: string; // ISO datetime, or YYYY-MM-DD for all-day
  end: string; // ISO datetime, or YYYY-MM-DD (exclusive) for all-day
  allDay: boolean;
  location: string | null;
  link: string | null;
  private?: boolean; // marked private / confidential in Outlook or Google
  ownerId?: string; // team view: whose calendar it's from
};

const MAX = 250;

async function getJson<T>(url: string, token: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, ...headers }, cache: "no-store" });
  if (res.status === 401) throw new MailError("reconnect", "Your calendar connection has expired. Reconnect to keep syncing.");
  if (res.status === 403) throw new MailError("missing_scope", "Calendar access wasn't granted. Reconnect and allow calendar access.");
  if (!res.ok) {
    console.error("Calendar API error", res.status);
    throw new MailError("provider_error", "The calendar service didn't respond as expected. Please try again.");
  }
  return res.json() as Promise<T>;
}

type GEvent = {
  id: string;
  status?: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  visibility?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
};

export async function googleEvents(token: string, from: string, to: string): Promise<SyncedEvent[]> {
  const params = new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: "true", orderBy: "startTime", maxResults: String(MAX) });
  const d = await getJson<{ items?: GEvent[] }>(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, token);
  return mapGoogle(d.items ?? []);
}

function mapGoogle(items: GEvent[]): SyncedEvent[] {
  return items
    .filter((e) => e.status !== "cancelled" && (e.start?.date || e.start?.dateTime))
    .map((e) => {
      const allDay = !!e.start?.date;
      return {
        id: `g:${e.id}`,
        provider: "google" as const,
        title: e.summary?.trim() || "(no title)",
        start: allDay ? e.start!.date! : e.start!.dateTime!,
        end: allDay ? e.end?.date ?? e.start!.date! : e.end?.dateTime ?? e.start!.dateTime!,
        allDay,
        location: e.location ?? null,
        link: e.htmlLink ?? null,
        private: e.visibility === "private" || e.visibility === "confidential",
      };
    });
}

type MEvent = {
  id: string;
  subject?: string;
  isAllDay?: boolean;
  isCancelled?: boolean;
  webLink?: string;
  sensitivity?: string;
  location?: { displayName?: string };
  start?: { dateTime?: string };
  end?: { dateTime?: string };
};

function mapOutlook(list: MEvent[]): SyncedEvent[] {
  return list
    .filter((e) => !e.isCancelled && e.start?.dateTime)
    .map((e) => {
      const allDay = !!e.isAllDay;
      const s = e.start!.dateTime!;
      const en = e.end?.dateTime ?? s;
      return {
        id: `m:${e.id}`,
        provider: "microsoft" as const,
        title: e.subject?.trim() || "(no title)",
        start: allDay ? s.slice(0, 10) : `${s.replace(/\.\d+$/, "")}Z`,
        end: allDay ? en.slice(0, 10) : `${en.replace(/\.\d+$/, "")}Z`,
        allDay,
        location: e.location?.displayName || null,
        link: e.webLink ?? null,
        private: e.sensitivity === "private" || e.sensitivity === "confidential",
      };
    });
}

const OUTLOOK_SELECT = "id,subject,isAllDay,isCancelled,webLink,location,start,end,sensitivity";

export async function outlookEvents(token: string, from: string, to: string): Promise<SyncedEvent[]> {
  const params = new URLSearchParams({
    startDateTime: from,
    endDateTime: to,
    $top: String(MAX),
    $orderby: "start/dateTime",
    $select: OUTLOOK_SELECT,
  });
  // Ask Graph for UTC so times convert correctly in the browser.
  const d = await getJson<{ value?: MEvent[] }>(`https://graph.microsoft.com/v1.0/me/calendarView?${params}`, token, {
    Prefer: 'outlook.timezone="UTC"',
  });
  return mapOutlook(d.value ?? []);
}

export type CalendarSource = {
  provider: MailProvider;
  email: string | null;
  status: "ok" | "reconnect" | "missing_scope" | "error";
  message?: string;
};

// Events from every calendar this user has connected, for [from, to).
export async function syncedEvents(userId: string, from: string, to: string) {
  const conns = await getUserConnections(userId);
  const sources: CalendarSource[] = [];
  const events: SyncedEvent[] = [];
  await Promise.all(
    conns.map(async (c) => {
      if (c.provider === "google" && !hasGoogleScope(c.scopes, "calendar")) {
        sources.push({ provider: c.provider, email: c.account_email, status: "missing_scope", message: "Google Calendar access wasn't granted." });
        return;
      }
      try {
        const { token } = await getAccessToken(userId, c.provider, "calendar");
        const list = c.provider === "google" ? await googleEvents(token, from, to) : await outlookEvents(token, from, to);
        events.push(...list);
        sources.push({ provider: c.provider, email: c.account_email, status: "ok" });
      } catch (e) {
        const code = e instanceof MailError ? e.code : "provider_error";
        sources.push({
          provider: c.provider,
          email: c.account_email,
          status: code === "reconnect" ? "reconnect" : code === "missing_scope" ? "missing_scope" : "error",
          message: e instanceof MailError ? e.message : "Couldn't load this calendar.",
        });
      }
    })
  );
  events.sort((a, b) => (a.start < b.start ? -1 : 1));
  return { events, sources };
}

// ── Team view: everyone's calendars, each person in their own colour ─────────
// A colleague's private events show only as "Private event" (time kept, no
// details). Colleagues' events are view-only; people change their own.

export type TeamMemberCal = { id: string; name: string; email: string; connected: boolean; me: boolean };

export async function teamEvents(orgId: string, meId: string, from: string, to: string) {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data } = await createAdminClient().from("profiles").select("id, email, full_name").eq("org_id", orgId).limit(50);
  const people = ((data ?? []) as { id: string; email: string; full_name?: string | null }[]).sort((a, b) =>
    a.id === meId ? -1 : b.id === meId ? 1 : (a.full_name || a.email).localeCompare(b.full_name || b.email)
  );
  const members: TeamMemberCal[] = [];
  const events: SyncedEvent[] = [];
  let mySources: CalendarSource[] = [];
  await Promise.all(
    people.map(async (p) => {
      const me = p.id === meId;
      const r = await syncedEvents(p.id, from, to).catch(() => ({ events: [] as SyncedEvent[], sources: [] as CalendarSource[] }));
      if (me) mySources = r.sources;
      members.push({ id: p.id, name: (p.full_name || p.email).slice(0, 80), email: p.email, connected: r.sources.some((x) => x.status === "ok"), me });
      for (const e of r.events) {
        events.push(
          me || !e.private
            ? { ...e, ownerId: p.id }
            : { ...e, ownerId: p.id, title: "Private event", location: null, link: null }
        );
      }
    })
  );
  members.sort((a, b) => (a.me ? -1 : b.me ? 1 : a.name.localeCompare(b.name)));
  events.sort((a, b) => (a.start < b.start ? -1 : 1));
  return { events, sources: mySources, members };
}

// A colleague's event details (read-only): only within the same firm, never private ones.
export async function colleagueEventDetail(orgId: string, ownerId: string, provider: MailProvider, rawId: string): Promise<EventDetail> {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data } = await createAdminClient().from("profiles").select("id").eq("id", ownerId).eq("org_id", orgId).maybeSingle();
  if (!data) throw new MailError("provider_error", "That calendar isn't in your firm.");
  const detail = await getEventDetail(ownerId, provider, rawId);
  if (detail.private) throw new MailError("provider_error", "This is a private event.");
  return detail;
}

export type Repeat = "daily" | "weekly" | "monthly" | "yearly";

export type NewEvent = {
  title: string;
  allDay: boolean;
  start: string; // ISO datetime (timed) or YYYY-MM-DD (all-day)
  end: string; // ISO datetime (timed) or YYYY-MM-DD, exclusive (all-day)
  location?: string | null;
  notes?: string | null;
  calendarId?: string | null; // which of the person's calendars (default: their main one)
  attendees?: { email: string; name?: string | null }[]; // invited by the calendar service
  reminderMinutes?: number | null; // null = no reminder
  repeat?: Repeat | null;
  // Wall-clock times in the person's time zone, used for repeating events so
  // "every Tuesday at 9:00" stays at 9:00 through daylight saving changes.
  local?: { start: string; end: string; timeZone: string } | null; // "YYYY-MM-DDTHH:mm"
};

// Outlook wants Windows time zone names; these cover the firm's likely zones.
const WINDOWS_TZ: Record<string, string> = {
  "America/New_York": "Eastern Standard Time",
  "America/Detroit": "Eastern Standard Time",
  "America/Chicago": "Central Standard Time",
  "America/Denver": "Mountain Standard Time",
  "America/Phoenix": "US Mountain Standard Time",
  "America/Los_Angeles": "Pacific Standard Time",
  "America/Anchorage": "Alaskan Standard Time",
  "Pacific/Honolulu": "Hawaiian Standard Time",
  "America/Puerto_Rico": "SA Western Standard Time",
  "Europe/London": "GMT Standard Time",
  "Europe/Warsaw": "Central European Standard Time",
  "Europe/Berlin": "W. Europe Standard Time",
  "Europe/Paris": "Romance Standard Time",
  UTC: "UTC",
};
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

// Outlook's repeat rule, from the first day ("YYYY-MM-DD").
function outlookRecurrence(repeat: Repeat, firstDay: string) {
  const [y, m, d] = firstDay.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const pattern =
    repeat === "daily"
      ? { type: "daily", interval: 1 }
      : repeat === "weekly"
        ? { type: "weekly", interval: 1, daysOfWeek: [WEEKDAYS[day]], firstDayOfWeek: "sunday" }
        : repeat === "monthly"
          ? { type: "absoluteMonthly", interval: 1, dayOfMonth: d }
          : { type: "absoluteYearly", interval: 1, dayOfMonth: d, month: m };
  return { pattern, range: { type: "noEnd", startDate: firstDay } };
}

async function postJson<T>(url: string, token: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (res.status === 401) throw new MailError("reconnect", "Your calendar connection has expired. Reconnect, then try again.");
  if (res.status === 403)
    throw new MailError("missing_scope", "LawPower isn't allowed to add events to this calendar. Reconnect and allow calendar access, then try again.");
  if (!res.ok) {
    console.error("Calendar create error", res.status);
    throw new MailError("provider_error", "The calendar service couldn't save the event. Please try again.");
  }
  return res.json() as Promise<T>;
}

// Creates the event in the person's own Outlook or Google calendar (their main
// one unless another is chosen). Attendees get an invitation from that calendar.
export async function createSyncedEvent(userId: string, provider: MailProvider, e: NewEvent): Promise<SyncedEvent> {
  const { token } = await getAccessToken(userId, provider, "calendar");
  const attendees = (e.attendees ?? []).filter((a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email)).slice(0, 50);
  const reminder = typeof e.reminderMinutes === "number" && e.reminderMinutes >= 0 ? Math.min(Math.round(e.reminderMinutes), 40320) : null;
  const local = e.repeat && !e.allDay && e.local && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(e.local.start) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(e.local.end) && e.local.end > e.local.start ? e.local : null;
  if (provider === "google") {
    const cal = encodeURIComponent(e.calendarId || "primary");
    const timed = (iso: string, wall?: string) => (local && wall ? { dateTime: `${wall}:00`, timeZone: local.timeZone } : { dateTime: iso, timeZone: "UTC" });
    const freq = { daily: "DAILY", weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY" } as const;
    const created = await postJson<GEvent>(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events${attendees.length ? "?sendUpdates=all" : ""}`, token, {
      summary: e.title,
      location: e.location || undefined,
      description: e.notes || undefined,
      start: e.allDay ? { date: e.start } : timed(e.start, local?.start),
      end: e.allDay ? { date: e.end } : timed(e.end, local?.end),
      ...(attendees.length ? { attendees: attendees.map((a) => ({ email: a.email, ...(a.name ? { displayName: a.name } : {}) })) } : {}),
      reminders: reminder === null ? { useDefault: false, overrides: [] } : { useDefault: false, overrides: [{ method: "popup", minutes: reminder }] },
      ...(e.repeat ? { recurrence: [`RRULE:FREQ=${freq[e.repeat]}`] } : {}),
    });
    return {
      id: `g:${created.id}`,
      provider,
      title: created.summary?.trim() || e.title,
      start: e.start,
      end: e.end,
      allDay: e.allDay,
      location: created.location ?? e.location ?? null,
      link: created.htmlLink ?? null,
    };
  }
  const iso = (v: string) => v.replace(/Z$/, "").replace(/\.\d+$/, "");
  const winTz = local ? WINDOWS_TZ[local.timeZone] : undefined;
  const useLocal = !!(local && winTz);
  const firstDay = e.allDay ? e.start : useLocal ? local!.start.slice(0, 10) : e.start.slice(0, 10);
  const url = e.calendarId ? `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(e.calendarId)}/events` : "https://graph.microsoft.com/v1.0/me/events";
  const created = await postJson<MEvent>(url, token, {
    subject: e.title,
    isAllDay: e.allDay,
    start: e.allDay ? { dateTime: `${e.start}T00:00:00`, timeZone: "UTC" } : useLocal ? { dateTime: `${local!.start}:00`, timeZone: winTz } : { dateTime: iso(e.start), timeZone: "UTC" },
    end: e.allDay ? { dateTime: `${e.end}T00:00:00`, timeZone: "UTC" } : useLocal ? { dateTime: `${local!.end}:00`, timeZone: winTz } : { dateTime: iso(e.end), timeZone: "UTC" },
    ...(e.location ? { location: { displayName: e.location } } : {}),
    ...(e.notes ? { body: { contentType: "text", content: e.notes } } : {}),
    ...(attendees.length ? { attendees: attendees.map((a) => ({ type: "required", emailAddress: { address: a.email, ...(a.name ? { name: a.name } : {}) } })) } : {}),
    isReminderOn: reminder !== null,
    ...(reminder !== null ? { reminderMinutesBeforeStart: reminder } : {}),
    ...(e.repeat ? { recurrence: outlookRecurrence(e.repeat, firstDay) } : {}),
  });
  return {
    id: `m:${created.id}`,
    provider,
    title: created.subject?.trim() || e.title,
    start: e.start,
    end: e.end,
    allDay: e.allDay,
    location: created.location?.displayName || e.location || null,
    link: created.webLink ?? null,
  };
}

// The calendars a person can add events to, main one first.
export type WritableCalendar = { provider: MailProvider; account: string | null; id: string; name: string; isDefault: boolean };

export async function writableCalendars(userId: string): Promise<WritableCalendar[]> {
  const conns = await getUserConnections(userId);
  const out: WritableCalendar[] = [];
  await Promise.all(
    conns.map(async (c) => {
      if (c.provider === "google" && !hasGoogleScope(c.scopes, "calendar")) return;
      try {
        const { token } = await getAccessToken(userId, c.provider, "calendar");
        if (c.provider === "google") {
          const d = await getJson<{ items?: { id: string; summary?: string; summaryOverride?: string; primary?: boolean; accessRole?: string }[] }>(
            "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=writer&maxResults=100",
            token
          );
          for (const x of d.items ?? []) out.push({ provider: "google", account: c.account_email, id: x.primary ? "primary" : x.id, name: x.summaryOverride || x.summary || "Calendar", isDefault: !!x.primary });
        } else {
          const d = await getJson<{ value?: { id: string; name?: string; isDefaultCalendar?: boolean; canEdit?: boolean }[] }>(
            "https://graph.microsoft.com/v1.0/me/calendars?$select=id,name,isDefaultCalendar,canEdit&$top=100",
            token
          );
          for (const x of d.value ?? []) if (x.canEdit !== false) out.push({ provider: "microsoft", account: c.account_email, id: x.id, name: x.name || "Calendar", isDefault: !!x.isDefaultCalendar });
        }
      } catch (e) {
        console.error("Listing calendars failed:", e instanceof MailError ? e.code : e);
      }
    })
  );
  // Outlook first (the firm's main calendar), each account's main calendar first.
  return out.sort((a, b) => (a.provider === b.provider ? Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name) : a.provider === "microsoft" ? -1 : 1));
}

// Places used before (last 6 months and the next 3), most used first, for the Location box.
export async function recentLocations(userId: string): Promise<string[]> {
  const from = new Date(Date.now() - 183 * 86400_000).toISOString();
  const to = new Date(Date.now() + 92 * 86400_000).toISOString();
  const conns = await getUserConnections(userId);
  const count = new Map<string, { n: number; last: string; text: string }>();
  await Promise.all(
    conns.map(async (c) => {
      if (c.provider === "google" && !hasGoogleScope(c.scopes, "calendar")) return;
      try {
        const { token } = await getAccessToken(userId, c.provider, "calendar");
        const list = c.provider === "google" ? await googleAll(token, from, to) : await outlookAll(token, from, to);
        for (const ev of list) {
          const text = (ev.location ?? "").replace(/\s+/g, " ").trim();
          if (!text || text.length > 200 || /^https?:\/\//i.test(text) && text.length > 120) continue;
          const key = text.toLowerCase();
          const cur = count.get(key);
          if (cur) {
            cur.n++;
            if (ev.start > cur.last) cur.last = ev.start;
          } else count.set(key, { n: 1, last: ev.start, text });
        }
      } catch (e) {
        console.error("Reading past locations failed:", e instanceof MailError ? e.code : e);
      }
    })
  );
  return [...count.values()].sort((a, b) => b.n - a.n || (a.last < b.last ? 1 : -1)).slice(0, 60).map((x) => x.text);
}

export type EventDetail = SyncedEvent & {
  notes: string | null; // plain text
  organizer: string | null;
  attendees: { name: string | null; email: string; response: string | null }[];
  joinUrl: string | null;
};

const EVENT_ID = /^[A-Za-z0-9=_+/-]{1,1024}$/;

function stripHtml(html: string) {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function calFetch(url: string, token: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, cache: "no-store" });
  if (res.status === 401) throw new MailError("reconnect", "Your calendar connection has expired. Reconnect, then try again.");
  if (res.status === 403) throw new MailError("missing_scope", "LawPower isn't allowed to do that on this calendar. Reconnect and allow calendar access.");
  if (res.status === 404 || res.status === 410) throw new MailError("provider_error", "This event no longer exists in the calendar.");
  if (!res.ok) {
    console.error("Calendar API error", res.status);
    throw new MailError("provider_error", "The calendar service didn't respond as expected. Please try again.");
  }
  return res;
}

// One event's full details from the person's own Outlook / Google calendar.
export async function getEventDetail(userId: string, provider: MailProvider, rawId: string): Promise<EventDetail> {
  if (!EVENT_ID.test(rawId)) throw new MailError("provider_error", "This event no longer exists in the calendar.");
  const { token } = await getAccessToken(userId, provider, "calendar");
  const id = encodeURIComponent(rawId);
  if (provider === "google") {
    const e = (await (await calFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${id}`, token)).json()) as GEvent & {
      description?: string;
      hangoutLink?: string;
      organizer?: { email?: string; displayName?: string };
      attendees?: { email: string; displayName?: string; responseStatus?: string }[];
      conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
    };
    const allDay = !!e.start?.date;
    return {
      id: `g:${e.id}`,
      provider,
      title: e.summary?.trim() || "(no title)",
      start: allDay ? e.start!.date! : e.start!.dateTime!,
      end: allDay ? e.end?.date ?? e.start!.date! : e.end?.dateTime ?? e.start!.dateTime!,
      allDay,
      location: e.location ?? null,
      link: e.htmlLink ?? null,
      notes: e.description ? stripHtml(e.description) : null,
      organizer: e.organizer?.displayName || e.organizer?.email || null,
      attendees: (e.attendees ?? []).map((a) => ({ name: a.displayName ?? null, email: a.email, response: a.responseStatus ?? null })),
      joinUrl: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null,
      private: e.visibility === "private" || e.visibility === "confidential",
    };
  }
  const e = (await (
    await calFetch(
      `https://graph.microsoft.com/v1.0/me/events/${id}?$select=id,subject,isAllDay,start,end,location,webLink,body,organizer,attendees,onlineMeeting,sensitivity`,
      token,
      { headers: { Prefer: 'outlook.timezone="UTC", outlook.body-content-type="text"' } }
    )
  ).json()) as MEvent & {
    body?: { content?: string };
    organizer?: { emailAddress?: { name?: string; address?: string } };
    attendees?: { emailAddress?: { name?: string; address?: string }; status?: { response?: string } }[];
    onlineMeeting?: { joinUrl?: string } | null;
  };
  const s = e.start?.dateTime ?? "";
  const en = e.end?.dateTime ?? s;
  const allDay = !!e.isAllDay;
  return {
    id: `m:${e.id}`,
    provider,
    title: e.subject?.trim() || "(no title)",
    start: allDay ? s.slice(0, 10) : `${s.replace(/\.\d+$/, "")}Z`,
    end: allDay ? en.slice(0, 10) : `${en.replace(/\.\d+$/, "")}Z`,
    allDay,
    location: e.location?.displayName || null,
    link: e.webLink ?? null,
    notes: e.body?.content?.trim() ? e.body.content.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : null,
    organizer: e.organizer?.emailAddress?.name || e.organizer?.emailAddress?.address || null,
    attendees: (e.attendees ?? [])
      .filter((a) => a.emailAddress?.address)
      .map((a) => ({ name: a.emailAddress?.name ?? null, email: a.emailAddress!.address!, response: a.status?.response ?? null })),
    joinUrl: e.onlineMeeting?.joinUrl ?? null,
    private: e.sensitivity === "private" || e.sensitivity === "confidential",
  };
}

// Deletes the event from the person's own Outlook / Google calendar. For an
// Outlook meeting it also says who was invited, so the "Canceled:" copies left in
// colleagues' Outlook calendars can be cleared (removeCanceledCopies).
export async function deleteSyncedEvent(userId: string, provider: MailProvider, rawId: string): Promise<{ uid: string; invited: string[] } | null> {
  if (!EVENT_ID.test(rawId)) throw new MailError("provider_error", "This event no longer exists in the calendar.");
  const { token } = await getAccessToken(userId, provider, "calendar");
  const id = encodeURIComponent(rawId);
  const url =
    provider === "google" ? `https://www.googleapis.com/calendar/v3/calendars/primary/events/${id}` : `https://graph.microsoft.com/v1.0/me/events/${id}`;
  let meeting: { uid: string; invited: string[] } | null = null;
  if (provider === "microsoft") {
    try {
      const e = (await (await calFetch(`${url}?$select=iCalUId,attendees,organizer`, token)).json()) as {
        iCalUId?: string;
        attendees?: { emailAddress?: { address?: string } }[];
        organizer?: { emailAddress?: { address?: string } };
      };
      const invited = [...(e.attendees ?? []).map((a) => a.emailAddress?.address), e.organizer?.emailAddress?.address]
        .filter((x): x is string => !!x)
        .map((x) => x.toLowerCase());
      if (e.iCalUId && invited.length) meeting = { uid: e.iCalUId, invited: [...new Set(invited)] };
    } catch {
      /* deleting still goes ahead */
    }
  }
  await calFetch(url, token, { method: "DELETE" });
  return meeting;
}

// When a meeting is deleted, Outlook sends a cancellation and leaves a
// "Canceled: …" entry in each invited person's calendar until they remove it.
// For colleagues in the firm who connected their Outlook calendar to LawPower,
// that leftover entry is removed for them. (Runs after the delete answers.)
export async function removeCanceledCopies(orgId: string, actingUserId: string, meeting: { uid: string; invited: string[] }) {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const s = createAdminClient();
  const { data: members } = await s.from("profiles").select("id").eq("org_id", orgId).neq("id", actingUserId).limit(200);
  const ids = ((members ?? []) as { id: string }[]).map((m) => m.id);
  if (!ids.length) return;
  const { data: conns } = await s.from("oauth_connections").select("connected_by, account_email").eq("provider", "microsoft").in("connected_by", ids);
  const who = ((conns ?? []) as { connected_by: string; account_email: string | null }[]).filter((c) => c.account_email && meeting.invited.includes(c.account_email.toLowerCase()));
  if (!who.length) return;
  const uid = meeting.uid.replace(/'/g, "''");
  // The cancellation takes a moment to reach their calendar: look a few times.
  for (const wait of [4000, 12000, 25000]) {
    await new Promise((r) => setTimeout(r, wait));
    let left = 0;
    for (const c of who) {
      try {
        const { token } = await getAccessToken(c.connected_by, "microsoft", "calendar");
        const found = (await (await calFetch(`https://graph.microsoft.com/v1.0/me/events?$filter=${encodeURIComponent(`iCalUId eq '${uid}'`)}&$select=id,isCancelled`, token)).json()) as {
          value?: { id: string; isCancelled?: boolean }[];
        };
        for (const e of found.value ?? []) {
          if (!e.isCancelled) {
            left++; // the cancellation hasn't arrived yet
            continue;
          }
          await calFetch(`https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(e.id)}`, token, { method: "DELETE" }).catch(() => undefined);
        }
      } catch {
        /* not connected for calendars, or needs reconnecting: they remove it themselves */
      }
    }
    if (!left) return;
  }
}

export type EventChanges = {
  title: string;
  allDay: boolean;
  start: string; // ISO (timed) or YYYY-MM-DD (all-day)
  end: string; // ISO (timed) or YYYY-MM-DD exclusive (all-day)
  location: string | null;
  notes?: string | null; // only sent when changed, so formatted notes aren't flattened
};

// Saves changes to an event in the person's own Outlook / Google calendar.
export async function updateSyncedEvent(userId: string, provider: MailProvider, rawId: string, c: EventChanges): Promise<EventDetail> {
  if (!EVENT_ID.test(rawId)) throw new MailError("provider_error", "This event no longer exists in the calendar.");
  const { token } = await getAccessToken(userId, provider, "calendar");
  const id = encodeURIComponent(rawId);
  const json = { "Content-Type": "application/json" };
  if (provider === "google") {
    await calFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${id}`, token, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({
        summary: c.title,
        location: c.location ?? "",
        ...(c.notes !== undefined ? { description: c.notes ?? "" } : {}),
        start: c.allDay ? { date: c.start, dateTime: null } : { dateTime: c.start, timeZone: "UTC", date: null },
        end: c.allDay ? { date: c.end, dateTime: null } : { dateTime: c.end, timeZone: "UTC", date: null },
      }),
    });
  } else {
    const iso = (v: string) => v.replace(/Z$/, "").replace(/\.\d+$/, "");
    await calFetch(`https://graph.microsoft.com/v1.0/me/events/${id}`, token, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({
        subject: c.title,
        isAllDay: c.allDay,
        start: { dateTime: c.allDay ? `${c.start}T00:00:00` : iso(c.start), timeZone: "UTC" },
        end: { dateTime: c.allDay ? `${c.end}T00:00:00` : iso(c.end), timeZone: "UTC" },
        location: { displayName: c.location ?? "" },
        ...(c.notes !== undefined ? { body: { contentType: "text", content: c.notes ?? "" } } : {}),
      }),
    });
  }
  return getEventDetail(userId, provider, rawId);
}

// ── Search: find events by words in the title or location ────────────────────
// Looks 6 months back and 12 months ahead, in your calendar or a colleague's
// (same firm only). A colleague's private events are never searched, so their
// titles can't be found by guessing words.

const SEARCH_BACK_DAYS = 183;
const SEARCH_AHEAD_DAYS = 366;
const SEARCH_LIMIT = 100;

function searchWords(q: string) {
  return q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
}

function matchesWords(e: SyncedEvent, words: string[]) {
  const text = `${e.title} ${e.location ?? ""}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

// Google's own search matches whole words only ("clos" wouldn't find
// "Closing"), so read the window (up to 2,500 events) and match here, like Outlook.
async function googleAll(token: string, from: string, to: string): Promise<SyncedEvent[]> {
  const out: SyncedEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 5; page++) {
    const params = new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: "true", maxResults: "500" });
    if (pageToken) params.set("pageToken", pageToken);
    const d = await getJson<{ items?: GEvent[]; nextPageToken?: string }>(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, token);
    out.push(...mapGoogle(d.items ?? []));
    pageToken = d.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

// Outlook has no reliable word search for calendar events either: read the
// window page by page (up to 2,000 events) and match here.
async function outlookAll(token: string, from: string, to: string): Promise<SyncedEvent[]> {
  const params = new URLSearchParams({ startDateTime: from, endDateTime: to, $top: "500", $select: OUTLOOK_SELECT });
  let url: string | undefined = `https://graph.microsoft.com/v1.0/me/calendarView?${params}`;
  const out: SyncedEvent[] = [];
  for (let page = 0; url && page < 4; page++) {
    const d: { value?: MEvent[]; "@odata.nextLink"?: string } = await getJson(url, token, { Prefer: 'outlook.timezone="UTC"' });
    out.push(...mapOutlook(d.value ?? []));
    url = d["@odata.nextLink"];
  }
  return out;
}

export async function searchTeamEvents(orgId: string, meId: string, query: string, ownerId: string | null) {
  const words = searchWords(query);
  if (!words.length) return { events: [] as SyncedEvent[], skipped: [] as string[], more: false };
  const { createAdminClient } = await import("@/lib/supabase/admin");
  let req = createAdminClient().from("profiles").select("id, email, full_name").eq("org_id", orgId).limit(50);
  if (ownerId) req = req.eq("id", ownerId); // only someone in the same firm
  const { data } = await req;
  const people = (data ?? []) as { id: string; email: string; full_name?: string | null }[];
  const now = Date.now();
  const from = new Date(now - SEARCH_BACK_DAYS * 86400_000).toISOString();
  const to = new Date(now + SEARCH_AHEAD_DAYS * 86400_000).toISOString();
  const events: SyncedEvent[] = [];
  const skipped: string[] = [];
  await Promise.all(
    people.map(async (p) => {
      const me = p.id === meId;
      const conns = await getUserConnections(p.id).catch(() => []);
      for (const c of conns) {
        if (c.provider === "google" && !hasGoogleScope(c.scopes, "calendar")) continue;
        try {
          const { token } = await getAccessToken(p.id, c.provider, "calendar");
          const list = c.provider === "google" ? await googleAll(token, from, to) : await outlookAll(token, from, to);
          for (const e of list) {
            if (!me && e.private) continue;
            if (matchesWords(e, words)) events.push({ ...e, ownerId: p.id });
          }
        } catch {
          skipped.push((p.full_name || p.email).slice(0, 80));
        }
      }
    })
  );
  events.sort((a, b) => (a.start < b.start ? -1 : 1));
  return { events: events.slice(0, SEARCH_LIMIT), skipped: [...new Set(skipped)], more: events.length > SEARCH_LIMIT };
}
