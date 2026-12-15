"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mail, MessageSquare, ArrowDownLeft, ArrowUpRight, Loader2, RefreshCw, X, ExternalLink, Trash2, Paperclip, Forward, ChevronDown, ChevronRight, FileText, Download } from "lucide-react";
import PdfPreview from "@/components/pdf/PdfPreview";
import { versionDownloadUrl } from "@/lib/pdf/upload";
import { numberOf, type Matter } from "@/components/NewMatterModal";
import type { Client } from "@/components/NewClientModal";
import SecureMessages from "@/components/matters/SecureMessages";
import ComposeEmail, { forwardBody, fwdSubject } from "@/components/mail/ComposeEmail";
import { matterEmailSubject } from "@/lib/mail/matterSubject";
import type { MatterDetails } from "@/lib/matters/details";
import AiWriteTools from "@/components/mail/AiWriteTools";
import PhoneField, { phoneParts, digitsOf, type PhonePerson } from "@/components/mail/PhoneField";
import MatterDrafts from "@/components/matters/MatterDrafts";
import { useDraft, draftKey } from "@/lib/drafts/useDraft";
import { DraftStatus, SaveDraftButton, RestoredNote } from "@/lib/drafts/DraftBits";

type Msg = {
  id: string;
  messageId?: string | null; // the email's id in the mailbox (for forwarding from LawPower)
  channel: "email" | "sms";
  direction: "in" | "out";
  source: "tagged" | "number" | "thread" | "logged";
  provider: "google" | "microsoft" | null;
  mailboxEmail: string | null;
  mine: boolean;
  subject: string;
  fromName: string;
  fromEmail: string;
  to: string;
  cc: string;
  phone: string | null;
  sentAt: string;
  snippet: string;
  bodyText: string | null;
  webLink: string | null;
  hasAttachments: boolean;
  docs?: Doc[]; // the email's attachments saved in the matter's Documents
};
type Doc = { id: string; title: string; versionId: string; fileType: string | null };
type Conn = { provider: "google" | "microsoft"; email: string | null; status: string };

const SOURCE: Record<Msg["source"], string> = {
  tagged: "Filed from Inbox",
  number: "Matter number in subject",
  thread: "Same email thread",
  logged: "Logged",
};

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d?.error ?? "Something went wrong. Please try again.");
  return d as T;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

// The matter's Emails tab: every email and text on the matter, newest first.
export default function MatterEmails({ matter, client }: { matter: Matter; client: Client | null }) {
  const [list, setList] = useState<Msg[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [open, setOpen] = useState<Msg | null>(null);
  const [compose, setCompose] = useState<"email" | "sms" | null>(null);
  const [draftsVersion, setDraftsVersion] = useState(0); // reload the drafts list when a window closes
  const [forwarding, setForwarding] = useState<Msg | null>(null);
  const [conns, setConns] = useState<Conn[]>([]);
  const awaitingReturn = useRef(false);
  const base = `/api/matters/${matter.id}/messages`;
  // The deal's parties and address, for a new email's subject ("Buyer from Seller: address - number").
  const [subjectDetails, setSubjectDetails] = useState<MatterDetails | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/matters/${matter.id}/details`)
      .then((r) => (r.ok ? r.json() : { details: null }))
      .then((d) => live && setSubjectDetails((d.details ?? null) as MatterDetails | null))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [matter.id, compose]);

  const sync = useCallback(async () => {
    setSyncing(true);
    try {
      const d = await getJson<{ messages: Msg[]; sync: { added: number; checked: string[] } | null; syncError: string | null }>(`${base}?sync=1`);
      setList(d.messages);
      setError(null);
      setSyncNote(
        d.syncError ??
          (d.sync && d.sync.checked.length
            ? d.sync.added
              ? `${d.sync.added} new ${d.sync.added === 1 ? "email" : "emails"} found in ${d.sync.checked.join(", ")}.`
              : `Checked ${d.sync.checked.join(", ")}: nothing new.`
            : "Connect your mailbox in the Inbox to find this matter's emails automatically.")
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }, [base]);

  useEffect(() => {
    let live = true;
    // Saved messages first (fast), then the mailbox is checked for new ones.
    getJson<{ messages: Msg[] }>(base)
      .then((d) => live && setList(d.messages))
      .catch((e: Error) => live && (setError(e.message), setList([])))
      .finally(() => live && void sync());
    getJson<{ connections: Conn[] }>("/api/mail/status")
      .then((d) => live && setConns(d.connections ?? []))
      .catch(() => {});
    // Back from writing an email in Gmail/Outlook: look for it.
    const onFocus = () => {
      if (awaitingReturn.current) {
        awaitingReturn.current = false;
        setTimeout(() => void sync(), 4000);
      }
    };
    window.addEventListener("focus", onFocus);
    return () => {
      live = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [base, sync]);

  async function openMsg(m: Msg) {
    setOpen(m);
    if (m.channel === "email" && m.bodyText === null && m.mine) {
      try {
        const d = await getJson<{ message: Msg }>(`${base}/${m.id}`);
        setOpen(d.message);
        setList((l) => (l ?? []).map((x) => (x.id === m.id ? d.message : x)));
      } catch {
        /* keep the summary */
      }
    }
  }

  async function remove(m: Msg) {
    if (!confirm("Take this message off the matter? It stays in your mailbox.")) return;
    try {
      await getJson(`${base}/${m.id}`, { method: "DELETE" });
      setList((l) => (l ?? []).filter((x) => x.id !== m.id));
      setOpen(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <MatterDrafts matterId={matter.id} version={draftsVersion} onOpen={(kind) => kind === "email" ? setCompose("email") : kind === "text" ? setCompose("sms") : undefined} />
      <SecureMessages matter={matter} client={client} />
      {/* 2. Emails */}
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <div className="text-[15px] font-semibold mr-auto flex items-center gap-2">
          <Mail size={15} strokeWidth={1.75} className="text-muted" /> Emails{matter.matterNumber ? <span className="text-muted font-medium"> · {matter.matterNumber}</span> : null}
        </div>
        <button onClick={() => setCompose("email")} className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover px-3.5 py-2 rounded-full text-[13px] font-medium transition-colors">
          <Mail size={14} strokeWidth={1.75} /> New email
        </button>
        <button
          onClick={() => void sync()}
          disabled={syncing}
          title="Look in your mailbox for emails with this matter number"
          className="flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-3.5 py-2 rounded-full text-[13px] font-medium transition-colors"
        >
          {syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} strokeWidth={1.75} />} Check mailbox
        </button>
      </div>

      {error && <div className="rounded-xl bg-[#FDF1E7] text-[#8A4B14] px-4 py-3 text-[13px]">{error}</div>}
      {syncNote && !error && <div className="text-[12.5px] text-muted">{syncNote}</div>}

      <MessageList
        list={list ? list.filter((m) => m.channel !== "sms") : null}
        onOpen={(m) => void openMsg(m)}
        matterId={matter.id}
        onSaved={() => {
          getJson<{ messages: Msg[] }>(`/api/matters/${matter.id}/messages`)
            .then((d) => setList(d.messages))
            .catch(() => undefined);
        }}
        empty={
          <>
            <Mail size={20} strokeWidth={1.5} className="text-muted" />
            <div className="text-[13.5px] font-medium">No emails on this matter yet</div>
            <div className="text-[12.5px] text-muted max-w-[460px]">
              Use <b>New email</b> here (the matter number goes in the subject, so replies are filed automatically), or file any email to this matter from the Inbox.
            </div>
          </>
        }
      />

      {/* 3. Text messages */}
      <div className="flex flex-wrap items-center gap-2 mt-4">
        <div className="text-[15px] font-semibold mr-auto flex items-center gap-2">
          <MessageSquare size={15} strokeWidth={1.75} className="text-muted" /> Text messages
        </div>
        <button onClick={() => setCompose("sms")} className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover px-3.5 py-2 rounded-full text-[13px] font-medium transition-colors">
          <MessageSquare size={14} strokeWidth={1.75} /> Text message
        </button>
      </div>
      <MessageList
        list={list ? list.filter((m) => m.channel === "sms") : null}
        onOpen={(m) => void openMsg(m)}
        empty={
          <>
            <MessageSquare size={20} strokeWidth={1.5} className="text-muted" />
            <div className="text-[13.5px] font-medium">No texts on this matter yet</div>
            <div className="text-[12.5px] text-muted max-w-[460px]">Texts sent from here with RingCentral are saved automatically. Texts from your phone can be logged with Text message.</div>
          </>
        }
      />

      {open && (
        <MessageView
          m={open}
          onClose={() => setOpen(null)}
          onRemove={() => void remove(open)}
          onForward={() => {
            setForwarding(open);
            setOpen(null);
          }}
        />
      )}
      {(compose === "email" || forwarding) && (
        <ComposeEmail
          matterId={matter.id}
          title={forwarding ? "Forward email" : "New email"}
          initialTo={forwarding ? "" : client?.email ?? ""}
          initialSubject={forwarding ? fwdSubject(forwarding.subject || "(no subject)") : matterEmailSubject(matter, numberOf(matter), subjectDetails, client?.name ?? null)}
          initialBody={
            forwarding
              ? forwardBody({ from: forwarding.fromName, fromEmail: forwarding.fromEmail, to: forwarding.to, date: forwarding.sentAt, subject: forwarding.subject, text: forwarding.bodyText ?? forwarding.snippet })
              : ""
          }
          matterNumber={numberOf(matter)}
          providers={conns.map((c) => c.provider)}
          forwardOriginal={forwarding?.webLink && forwarding.mine && forwarding.provider ? { provider: forwarding.provider, url: forwarding.webLink } : null}
          forwardMessage={forwarding?.mine && forwarding.provider && forwarding.messageId ? { provider: forwarding.provider, id: forwarding.messageId } : null}
          footnote="The email opens in your own mailbox, ready to send. Once sent, it's saved to this matter."
          onClose={() => {
            setCompose(null);
            setForwarding(null);
            setDraftsVersion((v) => v + 1);
          }}
          onOpened={() => {
            awaitingReturn.current = true;
            setCompose(null);
            setForwarding(null);
            setSyncNote("Once you send the email, it appears here automatically (click Check mailbox if it doesn't show up in a minute).");
          }}
        />
      )}
      {compose === "sms" && (
        <TextComposer
          matter={matter}
          client={client}
          onClose={() => {
            setCompose(null);
            setDraftsVersion((v) => v + 1);
          }}
          onLogged={(messages) => {
            setList(messages);
            setCompose(null);
            setDraftsVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

function Modal({ title, extra, onClose, children }: { title: string; extra?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title} className="bg-cream rounded-3xl w-full max-w-[640px] max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 pt-5 pb-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="text-[15px] font-semibold">{title}</div>
            {extra}
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function MessageView({ m, onClose, onRemove, onForward }: { m: Msg; onClose: () => void; onRemove: () => void; onForward: () => void }) {
  return (
    <Modal title={m.channel === "sms" ? (m.direction === "out" ? "Text sent" : "Text received") : m.subject || "(no subject)"} onClose={onClose}>
      <div className="px-6 pb-5 flex flex-col gap-3">
        <div className="text-[12.5px] text-muted flex flex-col gap-0.5">
          {m.channel === "email" ? (
            <>
              <span>
                From: <span className="text-ink">{m.fromName}</span> {m.fromEmail && m.fromEmail !== m.fromName ? `<${m.fromEmail}>` : ""}
              </span>
              {m.to && <span>To: {m.to}</span>}
              {m.cc && <span>Cc: {m.cc}</span>}
            </>
          ) : (
            <span>{m.phone ?? ""}</span>
          )}
          <span>
            {when(m.sentAt)} · {SOURCE[m.source]}
          </span>
        </div>
        <div className="bg-white border border-line rounded-xl px-4 py-3 text-[13.5px] whitespace-pre-wrap max-h-[50vh] overflow-y-auto">
          {m.bodyText ?? (
            <span className="text-muted">
              {m.mine ? "Loading the full email…" : `Saved from ${m.mailboxEmail ?? "a colleague's mailbox"}. ${m.snippet}`}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {m.channel === "email" && (
            <button onClick={onForward} className="flex items-center gap-1.5 bg-chip hover:bg-btn px-3 py-1.5 rounded-full text-[12.5px] font-medium">
              <Forward size={12} /> Forward
            </button>
          )}
          {m.webLink && m.mine && (
            <a href={m.webLink} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 bg-chip hover:bg-btn px-3 py-1.5 rounded-full text-[12.5px] font-medium">
              <ExternalLink size={12} /> Open in {m.provider === "google" ? "Gmail" : "Outlook"}
            </a>
          )}
          <button onClick={onRemove} className="ml-auto flex items-center gap-1.5 text-[12.5px] text-muted hover:text-[#B42318]">
            <Trash2 size={13} /> Take off this matter
          </button>
        </div>
      </div>
    </Modal>
  );
}

// "+12018961949" → "(201) 896-1949"
const fmtPhone = (p: string) => {
  const d = p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p;
};

// matter null: picked in matterSlot first (Communications → New → Text message).
export function TextComposer({ matter, client, matterSlot, onClose, onLogged }: { matter: Matter | null; client: Client | null; matterSlot?: React.ReactNode; onClose: () => void; onLogged: (m: Msg[]) => void }) {
  const [direction, setDirection] = useState<"out" | "in">("out");
  const [phone, setPhone] = useState(client?.phone ?? "");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // RingCentral: texts go out from the person's RingCentral number.
  const [rc, setRc] = useState<{ configured: boolean; connected: boolean; expired?: boolean; fromNumber?: string | null; numbers?: { phoneNumber: string; label: string }[] } | null>(null);
  // Which RingCentral number the text goes from (the last one used, to start).
  const [fromNum, setFromNum] = useState("");
  useEffect(() => {
    fetch("/api/ringcentral?numbers=1")
      .then((r) => (r.ok ? r.json() : { configured: false, connected: false }))
      .then((d) => {
        setRc(d);
        setFromNum(d.fromNumber ?? d.numbers?.[0]?.phoneNumber ?? "");
      })
      .catch(() => setRc({ configured: false, connected: false }));
  }, []);
  // The matter's people with a phone number (client, buyers/sellers, attorneys, realtors…), to tick.
  const [people, setPeople] = useState<PhonePerson[] | null>(null);
  const matterId = matter?.id ?? null;
  useEffect(() => {
    if (!matterId) return;
    let live = true;
    fetch(`/api/matters/${matterId}/recipients`)
      .then((r) => (r.ok ? r.json() : { phones: [] }))
      .then((d) => live && setPeople((d.phones ?? []) as PhonePerson[]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [matterId]);
  const numbers = phoneParts(phone).filter((p) => digitsOf(p).length >= 10);
  const nameOf = (n: string) => people?.find((p) => digitsOf(p.phone) === digitsOf(n))?.name ?? n;
  // Saved as a draft as you type (one per matter).
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const startPhone = client?.phone ?? "";
  const draft = useDraft({
    key: draftKey("text", matterId),
    kind: "text",
    matterId,
    title: body.trim().slice(0, 80) || "(empty text)",
    data: { phone, body, direction },
    empty: !body.trim(),
    onLoad: (d, at) => {
      if (!d) return;
      setPhone(d.phone ?? "");
      setBody(d.body ?? "");
      setDirection(d.direction === "in" ? "in" : "out");
      setRestoredAt(at);
    },
  });

  // One text to each number ticked; each is checked for delivery and saved to the matter.
  async function sendRc() {
    if (!matter) return setError("Pick the matter this text is about first.");
    if (!numbers.length) return setError("Pick who to text, or type a number.");
    if (!body.trim()) return setError("Type the message first.");
    setBusy(true);
    setError(null);
    let last: Msg[] | null = null;
    const failed: string[] = [];
    const sent: string[] = [];
    for (const to of numbers) {
      try {
        const d = await getJson<{ messages: Msg[] | null }>("/api/ringcentral/sms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ matterId: matter.id, to, text: body, from: fromNum || null }),
        });
        last = d.messages ?? last;
        sent.push(to);
      } catch (e) {
        failed.push(`${nameOf(to)}: ${(e as Error).message}`);
      }
    }
    if (!failed.length) {
      await draft.discard();
      return onLogged(last ?? []);
    }
    // Some didn't go: keep the window open with only those numbers left in the box.
    setPhone(numbers.filter((n) => !sent.includes(n)).join(", "));
    setError(`${sent.length ? `Sent to ${sent.map(nameOf).join(", ")}. ` : ""}Not delivered: ${failed.join(" ")}`);
    setBusy(false);
  }
  async function log() {
    if (!matter) return setError("Pick the matter this text is about first.");
    if (!body.trim()) return setError("Type the message first.");
    if (direction === "in" && numbers.length > 1) return setError("A text you received comes from one number: leave just that one in the box.");
    setBusy(true);
    setError(null);
    try {
      let last: Msg[] = [];
      for (const n of numbers.length ? numbers : [phone]) {
        const d = await getJson<{ messages: Msg[] }>(`/api/matters/${matter.id}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channel: "sms", direction, phone: n, body }),
        });
        last = d.messages;
      }
      await draft.discard();
      onLogged(last);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  // Without RingCentral connected: copy the text and open RingCentral in a new tab.
  async function copyAndOpen() {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
    } catch {
      /* clipboard blocked: the text is still in the box */
    }
    window.open("https://app.ringcentral.com/", "_blank", "noopener");
  }

  return (
    <Modal title="Text message" extra={<DraftStatus status={draft.status} savedAt={draft.savedAt} setup={draft.setup} />} onClose={onClose}>
      <div className="px-6 pb-5 flex flex-col gap-3">
        {restoredAt && (
          <RestoredNote
            savedAt={restoredAt}
            onDiscard={() => {
              void draft.discard();
              setRestoredAt(null);
              setBody("");
              setPhone(startPhone);
              setDirection("out");
            }}
          />
        )}
        {matterSlot}
        <div className="inline-flex self-start bg-chip rounded-full p-1">
          {(["out", "in"] as const).map((d) => (
            <button key={d} onClick={() => setDirection(d)} className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium ${direction === d ? "bg-white " : "text-muted"}`}>
              {d === "out" ? "Send a text" : "Log a text I received"}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[12.5px] font-semibold text-muted">{direction === "in" ? "From" : "To"}</span>
          <PhoneField value={phone} onChange={setPhone} people={matter ? people : null} />
          {numbers.length > 1 && direction === "out" && <span className="text-[12px] text-muted">Each person gets their own text (not a group text).</span>}
          {!phone.trim() && client?.phone && !people?.length && (
            <button type="button" onClick={() => setPhone(client.phone ?? "")} className="self-start text-[12.5px] text-muted underline underline-offset-2 hover:text-ink">
              Use {client.name}&apos;s number ({client.phone})
            </button>
          )}
        </div>
        {direction === "out" && rc?.connected && (rc.numbers?.length ?? 0) > 1 && (
          <label className="flex flex-col gap-1">
            <span className="text-[12.5px] font-semibold text-muted">Text from</span>
            <select value={fromNum} onChange={(e) => setFromNum(e.target.value)} className="bg-white border border-line rounded-xl px-3 py-2.5 text-[14px] outline-none">
              {rc.numbers!.map((n) => (
                <option key={n.phoneNumber} value={n.phoneNumber}>
                  {fmtPhone(n.phoneNumber)} · {n.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-[12.5px] font-semibold text-muted">Message</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} className="bg-white border border-line rounded-xl px-3 py-2.5 text-[14px] outline-none resize-y" />
        </label>
        {direction === "out" && <AiWriteTools kind="sms" text={body} onChange={setBody} />}
        {error && <div className="text-[13px] text-[#B42318]">{error}</div>}
        {/* Sign-in ran out: one click signs in with RingCentral again and comes back here. */}
        {direction !== "in" && rc?.configured && (rc.expired || /expired|connect RingCentral/i.test(error ?? "")) && (
          <a
            href={`/api/ringcentral/connect?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}
            className="self-start flex items-center gap-1.5 bg-[#FFF4E5] text-[#8A4B14] border border-[#F6D4A6] px-4 py-2 rounded-full text-[13.5px] font-medium hover:bg-[#FFEBD2]"
          >
            Reconnect RingCentral
          </a>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {direction === "in" ? (
            <button onClick={() => void log()} disabled={busy} className="bg-btn hover:bg-btn-hover disabled:opacity-50 px-4 py-2 rounded-full text-[13.5px] font-medium">
              Save to matter
            </button>
          ) : rc?.connected ? (
            <button onClick={() => void sendRc()} disabled={busy || !numbers.length} className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover disabled:opacity-50 px-4 py-2 rounded-full text-[13.5px] font-medium">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <MessageSquare size={13} />} {busy ? "Sending, checking delivery…" : numbers.length > 1 ? `Send to ${numbers.length} people with RingCentral` : "Send with RingCentral"}
            </button>
          ) : rc?.configured ? (
            <a href="/api/ringcentral/connect" className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover px-4 py-2 rounded-full text-[13.5px] font-medium">
              Connect RingCentral to send
            </a>
          ) : (
            <>
              <button onClick={() => void copyAndOpen()} disabled={!body.trim()} className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover disabled:opacity-50 px-4 py-2 rounded-full text-[13.5px] font-medium">
                <MessageSquare size={13} /> {copied ? "Copied, RingCentral opened" : "Copy text & open RingCentral"}
              </button>
              <button onClick={() => void log()} disabled={busy} className="bg-chip hover:bg-btn disabled:opacity-50 px-4 py-2 rounded-full text-[13.5px] font-medium">
                Save to matter
              </button>
            </>
          )}
          {!draft.setup && <SaveDraftButton className="ml-auto flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-4 py-2 rounded-full text-[13px] font-medium" disabled={!body.trim()} onSave={async () => { const ok = await draft.saveNow(); if (ok) onClose(); return ok; }} />}
        </div>
        <div className="text-[12px] text-muted">
          {!matter
            ? "Pick the matter first: the text is saved to that matter's Emails & texts."
            : direction === "in"
            ? "Saves a text you received to this matter."
            : rc?.connected
              ? `Sent from ${fromNum ? fmtPhone(fromNum) : "your RingCentral number"}. LawPower checks it was delivered, then saves it to this matter. Replies come into this matter by themselves.`
              : rc?.configured
                ? "Sign in with RingCentral once, then texts go out from your RingCentral number and are saved here."
                : "RingCentral isn't connected to LawPower yet: copy the text, paste it in RingCentral (it opens in a new tab), then click Save to matter."}
        </div>
      </div>
    </Modal>
  );
}

// Emails like LEAP's correspondence list: each email on its own row (SENT to /
// RECEIVED from, subject, date), with its attachments listed underneath as the
// matter's documents (open or preview them from here).
function MessageList({ list, onOpen, empty, matterId, onSaved }: { list: Msg[] | null; onOpen: (m: Msg) => void; empty: React.ReactNode; matterId?: string; onSaved?: () => void }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Doc | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const toggle = (id: string) => setClosed((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)));
  async function openDoc(d: Doc) {
    if (d.fileType === "pdf" || /\.pdf$/i.test(d.title)) return setPreview(d);
    try {
      window.open(await versionDownloadUrl(d.versionId, true), "_blank", "noopener");
    } catch {
      setProblem("That document couldn't be opened. Try it from the Documents tab.");
    }
  }
  async function saveAll(m: Msg) {
    if (!matterId || !m.provider || !m.messageId) return;
    setSaving(m.id);
    setProblem(null);
    try {
      const d = await getJson<{ added: string[]; skipped: { name: string; why: string }[] }>(`/api/mail/messages/${encodeURIComponent(m.messageId)}/attachments/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: m.provider, matterId, all: true }),
      });
      if (d.skipped.length) setProblem(`Not saved: ${d.skipped.map((x) => `${x.name} (${x.why})`).join("; ")}.`);
      onSaved?.();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setSaving(null);
    }
  }
  return (
    <div className="rounded-2xl overflow-hidden border border-line">
      {problem && <div className="px-4 py-2.5 text-[12.5px] bg-[#FDF1E7] text-[#8A4B14] border-b border-line">{problem}</div>}
      {list === null ? (
        <div className="p-6 text-[13px] text-muted flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : list.length === 0 ? (
        <div className="p-8 flex flex-col items-center text-center gap-2">{empty}</div>
      ) : (
        list.map((m, i) => {
          const Icon = m.channel === "sms" ? MessageSquare : Mail;
          const Dir = m.direction === "out" ? ArrowUpRight : ArrowDownLeft;
          const email = m.channel !== "sms";
          const who = m.channel === "sms" ? m.phone ?? "Text" : m.direction === "out" ? m.to || "—" : m.fromName || m.fromEmail;
          const docs = m.docs ?? [];
          const isOpen = !closed.has(m.id);
          const unsaved = email && m.hasAttachments && !docs.length;
          return (
            <div key={m.id} className={i ? "border-t border-line" : ""}>
              <div className="flex items-start">
                {email && (docs.length > 0 || unsaved) ? (
                  <button onClick={() => toggle(m.id)} aria-label={isOpen ? "Hide attachments" : "Show attachments"} className="pl-2 pr-0 pt-3.5 text-muted hover:text-ink">
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                ) : (
                  email && <span className="w-[22px] flex-shrink-0" />
                )}
                <button onClick={() => onOpen(m)} className="flex-1 min-w-0 text-left flex items-start gap-3 px-3 py-3 hover:bg-card-alt transition-colors">
                  <span className="relative mt-0.5 flex-shrink-0">
                    <Icon size={16} strokeWidth={1.75} className="text-muted" />
                    <Dir size={11} strokeWidth={2.25} className={`absolute -right-1.5 -bottom-1 ${m.direction === "out" ? "text-[#3B82F6]" : "text-green-600"}`} />
                  </span>
                  <span className="min-w-0 flex-1">
                    {m.subject && <span className="block text-[13.5px] font-medium truncate">{m.subject}</span>}
                    <span className="flex items-center gap-2 mt-0.5">
                      {email && (
                        <span className={`text-[10.5px] font-bold tracking-wide rounded px-1.5 py-[1px] flex-shrink-0 ${m.direction === "out" ? "bg-[#2B6CB0] text-white" : "bg-[#2F7D4F] text-white"}`}>
                          {m.direction === "out" ? "SENT" : "RECEIVED"}
                        </span>
                      )}
                      <span className="text-[12.5px] text-muted truncate">{who}</span>
                      {m.hasAttachments && <Paperclip size={12} className="text-muted flex-shrink-0" />}
                      <span className="ml-auto text-[12px] text-muted flex-shrink-0">{when(m.sentAt)}</span>
                    </span>
                    {!email && <span className="block text-[12.5px] text-muted truncate">{m.snippet}</span>}
                  </span>
                  <span className="hidden sm:inline text-[11px] text-muted bg-card-alt rounded-md px-1.5 py-0.5 flex-shrink-0 mt-0.5">{SOURCE[m.source]}</span>
                </button>
              </div>
              {email && isOpen && docs.length > 0 && (
                <div className="pb-1.5">
                  {docs.map((d) => (
                    <div key={d.id} className="group flex items-center gap-2.5 pl-[58px] pr-4 py-1.5 hover:bg-card-alt">
                      <FileText size={14} strokeWidth={1.75} className="text-muted flex-shrink-0" />
                      <button onClick={() => void openDoc(d)} className="text-[13px] truncate text-left hover:underline underline-offset-2" title={`Open ${d.title}`}>
                        {d.title}
                      </button>
                      <span className="ml-auto flex items-center gap-1 opacity-0 group-hover:opacity-100">
                        <button
                          onClick={async () => {
                            try {
                              window.open(await versionDownloadUrl(d.versionId, true), "_blank", "noopener");
                            } catch {
                              setProblem("That document couldn't be downloaded.");
                            }
                          }}
                          title="Download"
                          aria-label={`Download ${d.title}`}
                          className="w-6 h-6 rounded-full hover:bg-chip flex items-center justify-center text-muted"
                        >
                          <Download size={12} />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {unsaved && isOpen && (
                <div className="flex items-center gap-2.5 pl-[58px] pr-4 pb-2.5 text-[12.5px] text-muted">
                  <Paperclip size={13} className="flex-shrink-0" />
                  <span>The attachments are only in the email so far.</span>
                  {m.mine && m.provider && m.messageId && matterId ? (
                    <button onClick={() => void saveAll(m)} disabled={saving === m.id} className="ml-1 flex items-center gap-1.5 bg-chip hover:bg-btn rounded-full px-2.5 py-0.5 text-[12px] font-medium text-ink disabled:opacity-50">
                      {saving === m.id && <Loader2 size={11} className="animate-spin" />} Save to Documents
                    </button>
                  ) : (
                    <span>(Only the person whose mailbox it&apos;s in can save them.)</span>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
      {preview && <PdfPreview documentId={preview.id} versionId={preview.versionId} title={preview.title} subtitle="Attachment saved in this matter's Documents" onClose={() => setPreview(null)} />}
    </div>
  );
}
