"use client";

import { useEffect, useState } from "react";
import RecipientField, { type Recipient } from "@/components/mail/RecipientField";
import { X, Send, Info, ExternalLink, Loader2, CheckCircle2 } from "lucide-react";
import { subjectWithTag, composeLinks } from "@/lib/mail/matterTag";
import SignaturePreview from "@/components/mail/SignaturePreview";
import { uploadAnyDocument, UploadError } from "@/lib/pdf/upload";
import EmailAttachments, { ATTACH_LIMIT, type Attached } from "@/components/mail/EmailAttachments";
import AiWriteTools from "@/components/mail/AiWriteTools";
import { useDraft, draftKey } from "@/lib/drafts/useDraft";
import { DraftStatus, SaveDraftButton, RestoredNote } from "@/lib/drafts/DraftBits";

type Provider = "google" | "microsoft";

// Mail-to and web compose links carry the text in the address, which browsers
// and mail apps cut off past a few thousand characters.
const MAX_LINK_BODY = 5000;

// A forward's body: the person's note, then the forwarded email.
function splitForwarded(body: string) {
  const i = body.search(/\n*-{6,} Forwarded message -{6,}/);
  return i < 0 ? { note: body, rest: "" } : { note: body.slice(0, i), rest: body.slice(i) };
}

// Write a new email or forward one. Sent straight from LawPower through the
// person's own Outlook / Gmail (free, from their address, in their Sent folder)
// when they've allowed "Send email"; otherwise it opens in Outlook / Gmail.
export default function ComposeEmail({
  title = "New email",
  initialTo = "",
  initialCc = "",
  initialSubject = "",
  initialBody = "",
  matterNumber,
  matterId,
  providers,
  forwardOriginal,
  forwardMessage,
  replyMessage,
  footnote,
  matterSlot,
  onClose,
  onOpened,
  onSent,
}: {
  title?: string;
  initialTo?: string;
  initialCc?: string; // e.g. Reply all: everyone else who was on the email
  initialSubject?: string;
  initialBody?: string;
  matterNumber?: string | null; // added to the subject, so replies are filed to the matter
  matterId?: string | null; // the people on this matter (and the firm's staff) to pick To / Cc / Bcc from
  providers: Provider[]; // connected mailboxes (empty: offer both)
  forwardOriginal?: { provider: Provider; url: string } | null; // open the original to forward it with attachments
  forwardMessage?: { provider: Provider; id: string } | null; // forward it from LawPower (attachments included)
  replyMessage?: { provider: Provider; id: string } | null; // reply in the same conversation (the mailbox quotes the original)
  footnote?: string;
  matterSlot?: React.ReactNode; // e.g. a matter picker (Communications → New → Email), shown above To
  onClose: () => void;
  onOpened?: () => void;
  onSent?: () => void;
}) {
  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState(initialCc);
  const [bcc, setBcc] = useState("");
  // People to pick from: on this matter, and the firm's staff.
  const [people, setPeople] = useState<{ matter: Recipient[]; staff: Recipient[] } | null>(null);
  useEffect(() => {
    if (!matterId) return;
    let live = true;
    fetch(`/api/matters/${matterId}/recipients`)
      .then((r) => (r.ok ? r.json() : { matter: [], staff: [] }))
      .then((d) => live && setPeople({ matter: d.matter ?? [], staff: d.staff ?? [] }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [matterId]);
  // Mailboxes that can send from LawPower.
  const [senders, setSenders] = useState<{ provider: Provider; email: string | null }[] | null>(null);
  const [from, setFrom] = useState<Provider | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  // The email asked for something: a follow-up reminder was set for the next business day.
  const [followUp, setFollowUp] = useState<{ id: string; remindOn: string } | null>(null);
  const [followUpOff, setFollowUpOff] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/mail/status")
      .then((r) => (r.ok ? r.json() : { connections: [] }))
      .then((d: { connections?: { provider: Provider; email: string | null; canSend?: boolean }[] }) => {
        if (!live) return;
        const list = (d.connections ?? []).filter((c) => c.canSend).map((c) => ({ provider: c.provider, email: c.email }));
        setSenders(list);
        const wanted = replyMessage?.provider ?? forwardMessage?.provider;
        setFrom(list.find((c) => c.provider === wanted)?.provider ?? list[0]?.provider ?? null);
      })
      .catch(() => live && setSenders([]));
    return () => {
      live = false;
    };
  }, [forwardMessage?.provider, replyMessage?.provider]);
  // The person's signature (Settings → Mail automation), ticked by default when it's switched on.
  const [signature, setSignature] = useState<string>("");
  const [withSig, setWithSig] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/me/signature")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { on?: boolean; html?: string } | null) => {
        if (!live || !d?.html?.trim()) return;
        setSignature(d.html);
        setWithSig(d.on !== false);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  // Documents from the matter going with the email (attached, or a portal link when too big).
  const [attached, setAttached] = useState<Attached[]>([]);
  const [asLink, setAsLink] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState(0);
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  // Saved as a draft as you type (one per matter, or per email replied to / forwarded).
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const draft = useDraft({
    key: draftKey("email", matterId, replyMessage ? `re-${replyMessage.id}` : forwardMessage ? `fw-${forwardMessage.id}` : initialBody.trim() ? `${title}-${initialSubject}-${initialBody.slice(0, 300)}` : "new"),
    kind: "email",
    matterId,
    title: subject.trim() || "(no subject)",
    data: { to, cc, bcc, subject, body, attached, asLink },
    empty: to === initialTo && cc === initialCc && !bcc && subject === initialSubject && body === initialBody && !attached.length,
    onLoad: (d, at) => {
      if (!d) return;
      setTo(d.to ?? "");
      setCc(d.cc ?? "");
      setBcc(d.bcc ?? "");
      setSubject(d.subject ?? "");
      setBody(d.body ?? "");
      setAttached(Array.isArray(d.attached) ? d.attached : []);
      setAsLink(!!d.asLink);
      setRestoredAt(at);
    },
  });
  // Files dragged in or chosen from the computer: saved to the matter's Documents, then attached.
  async function uploadFiles(files: File[]) {
    if (!matterId || !files.length) return;
    setUploading(true);
    setUploadError(null);
    try {
      for (const f of files) {
        const doc = (await uploadAnyDocument(matterId, f)) as { id: string; title: string; versions?: { sizeBytes?: number }[] };
        const a: Attached = { id: doc.id, title: doc.title, size: doc.versions?.[0]?.sizeBytes ?? f.size };
        setAttached((list) => (list.some((x) => x.id === a.id) ? list : [...list, a]));
      }
      setUploaded((n) => n + 1);
    } catch (e) {
      setUploadError(e instanceof UploadError ? e.message : "The file couldn't be added. Please try again.");
    } finally {
      setUploading(false);
    }
  }
  const portalLink = asLink || attached.reduce((n, a) => n + a.size, 0) > ATTACH_LIMIT;
  const canSendHere = !!senders?.length;
  const nativeForward = !!forwardMessage && from === forwardMessage.provider;
  const nativeReply = !!replyMessage && from === replyMessage.provider;

  async function send() {
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch("/api/mail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: from, to, cc, bcc, subject: finalSubject, body, signature: withSig && !!signature, ...(attached.length && matterId ? { matterId, documentIds: attached.map((a) => a.id), asPortalLink: portalLink } : {}), forwardMessageId: nativeForward ? forwardMessage!.id : undefined, replyMessageId: nativeReply ? replyMessage!.id : undefined }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "The email couldn't be sent. Please try again.");
      setSent(d.from ?? "your mailbox");
      void draft.discard();
      if (d.followUp?.id) setFollowUp(d.followUp);
      onSent?.();
      setTimeout(() => onOpened?.(), d.followUp?.id ? 4500 : 1400);
    } catch (e) {
      setSendError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  const finalSubject = matterNumber ? subjectWithTag(subject, matterNumber) : subject.trim();
  // Opening in Outlook / Gmail with a link: no signature added (the mail app adds its own).
  const linkBody = body;
  const trimmed = linkBody.length > MAX_LINK_BODY ? `${linkBody.slice(0, MAX_LINK_BODY)}\n\n[… shortened]` : linkBody;
  const links = composeLinks(to, finalSubject, trimmed, { cc, bcc });
  const list: Provider[] = providers.length ? [...new Set(providers)] : ["google", "microsoft"];
  const label = (p: Provider) => (p === "google" ? "Gmail" : "Outlook");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // "Write it in Outlook / Gmail" with a connected mailbox: the whole email (recipients,
  // text, attachments) is saved as a draft in that mailbox and opened there.
  const [opening, setOpening] = useState<Provider | null>(null);
  async function openInMailbox(p: Provider) {
    const w = window.open("", "_blank"); // opened now, so the browser doesn't block it
    setOpening(p);
    setSendError(null);
    try {
      const res = await fetch("/api/mail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft: true, provider: p, to, cc, bcc, subject: finalSubject, body, signature: withSig && !!signature, ...(attached.length && matterId ? { matterId, documentIds: attached.map((a) => a.id), asPortalLink: portalLink } : {}), forwardMessageId: nativeForward ? forwardMessage!.id : undefined, replyMessageId: nativeReply ? replyMessage!.id : undefined }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.webLink) throw new Error(d?.error ?? `The email couldn't be put in ${p === "google" ? "Gmail" : "Outlook"}. Please try again.`);
      if (w) w.location.href = d.webLink;
      else window.open(d.webLink, "_blank", "noopener");
      void draft.discard(); // it's a draft in the mailbox now
      onOpened?.();
    } catch (e) {
      w?.close();
      setSendError((e as Error).message);
    } finally {
      setOpening(null);
    }
  }

  const go = (href: string, newTab: boolean) => {
    if (newTab) window.open(href, "_blank", "noopener");
    else window.location.assign(href);
    onOpened?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => matterId && e.preventDefault()}
        onDrop={(e) => {
          if (!matterId) return;
          e.preventDefault();
          if (e.dataTransfer.files.length) void uploadFiles(Array.from(e.dataTransfer.files));
        }}
        role="dialog"
        aria-label={title}
        className="bg-cream rounded-3xl w-full max-w-[640px] max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between px-6 pt-5 pb-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="text-[15px] font-semibold">{title}</div>
            <DraftStatus status={draft.status} savedAt={draft.savedAt} setup={draft.setup} />
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        <div className="px-6 pb-5 flex flex-col gap-3">
          {restoredAt && (
            <RestoredNote
              savedAt={restoredAt}
              onDiscard={() => {
                void draft.discard();
                setRestoredAt(null);
                setTo(initialTo);
                setCc(initialCc);
                setBcc("");
                setSubject(initialSubject);
                setBody(initialBody);
                setAttached([]);
                setAsLink(false);
              }}
            />
          )}
          {matterSlot}
          {/* To, Cc and Bcc, each with the matter's people (and the firm's staff) to pick from. */}
          <div className="flex flex-col gap-2">
            <RecipientField label="To" value={to} onChange={setTo} people={people} placeholder={people ? "Pick from the list, or type an address" : "name@example.com (several: separate with commas)"} />
            <RecipientField label="Cc" value={cc} onChange={setCc} people={people} placeholder={people ? "Pick from the list, or type an address" : "name@example.com"} />
            <RecipientField label="Bcc" value={bcc} onChange={setBcc} people={people} placeholder={people ? "Pick from the list, or type an address" : "name@example.com"} />
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[12.5px] font-semibold text-muted">Subject</span>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} className="bg-white border border-line rounded-xl px-3 py-2.5 text-[14px] outline-none" />
            {matterNumber && (
              <span className="text-[12px] text-muted">
                Sent as: <b className="text-ink">{finalSubject || `[${matterNumber}]`}</b>. Keep the matter number in the subject and every reply is filed to the matter automatically.
              </span>
            )}
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12.5px] font-semibold text-muted">Message</span>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={9} className="bg-white border border-line rounded-xl px-3 py-2.5 text-[14px] outline-none resize-y" />
            {linkBody.length > MAX_LINK_BODY && !canSendHere && (
              <span className="text-[12px] text-[#8A4B14]">Long message: only the first part is carried over. Paste the rest in your mail app if needed.</span>
            )}
          </label>
          {/* The AI only rewrites the person's own note, never a forwarded email below it. */}
          <AiWriteTools
            kind="email"
            text={splitForwarded(body).note}
            onChange={(note) => setBody(note + splitForwarded(body).rest)}
          />
          {matterId && (
            <EmailAttachments matterId={matterId} value={attached} onChange={setAttached} asLink={asLink} onAsLink={setAsLink} onUpload={(f) => void uploadFiles(f)} uploading={uploading} uploadError={uploadError} uploaded={uploaded} />
          )}
          {attached.length > 0 && !canSendHere && senders && (
            <div className="text-[12px] text-[#8A4B14]">Attachments can&apos;t go along when the email opens in Outlook or Gmail from a link. Reconnect your mailbox with “Send email” allowed (below) so they do.</div>
          )}
          {signature && (
            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-2 text-[12.5px] font-semibold text-muted cursor-pointer w-fit">
                <input type="checkbox" checked={withSig} onChange={(e) => setWithSig(e.target.checked)} className="w-3.5 h-3.5 accent-[#5E6E8C]" />
                Add my signature
              </label>
              {withSig && (
                <div className="bg-white border border-line rounded-xl px-3 py-2.5 max-h-[220px] overflow-y-auto">
                  <SignaturePreview html={signature} />
                </div>
              )}
            </div>
          )}
          {nativeForward && (
            <div className="flex gap-2 text-[12.5px] bg-[#E7F6EE] text-[#155C3A] rounded-xl px-3 py-2">
              <Info size={14} className="flex-shrink-0 mt-0.5" />
              <span>The original email and its attachments go along with your message.</span>
            </div>
          )}
          {forwardOriginal && !nativeForward && (
            <div className="flex gap-2 text-[12.5px] bg-[#EEF3FB] rounded-xl px-3 py-2">
              <Info size={14} className="flex-shrink-0 mt-0.5 text-muted" />
              <span>
                Attachments aren&apos;t carried over here. To forward them too,{" "}
                <button onClick={() => go(forwardOriginal.url, true)} className="font-medium underline underline-offset-2 inline-flex items-center gap-1">
                  open the email in {label(forwardOriginal.provider)} <ExternalLink size={11} />
                </button>{" "}
                and click Forward there.
              </span>
            </div>
          )}
          {sent ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 rounded-xl bg-[#E7F6EE] text-[#155C3A] px-4 py-3 text-[13.5px]">
                <CheckCircle2 size={16} /> Sent from {sent}. It&apos;s in your Sent folder.
              </div>
              {followUp && (
                <div className="flex items-center gap-2 flex-wrap rounded-xl bg-[#F3F2F0] px-4 py-2.5 text-[13px]">
                  {followUpOff ? (
                    <span className="text-muted">No follow-up reminder for this email.</span>
                  ) : (
                    <>
                      <span>
                        You asked for something, so you&apos;ll be reminded to follow up on{" "}
                        <b>{new Date(`${followUp.remindOn}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}</b> (unless they reply first).
                      </span>
                      <button
                        onClick={() => {
                          setFollowUpOff(true);
                          void fetch("/api/mail/followups", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: followUp.id, action: "dismiss" }) });
                        }}
                        className="underline underline-offset-2 text-muted hover:text-ink"
                      >
                        Don&apos;t remind me
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ) : canSendHere ? (
            <>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {senders!.length > 1 && (
                  <select value={from ?? ""} onChange={(e) => setFrom(e.target.value as Provider)} aria-label="Send from" className="bg-white border border-line rounded-full px-3 py-2 text-[13px] outline-none">
                    {senders!.map((c) => (
                      <option key={c.provider} value={c.provider}>
                        From {c.email ?? label(c.provider)}
                      </option>
                    ))}
                  </select>
                )}
                <button onClick={() => void send()} disabled={sending || uploading || !to.trim() || !finalSubject} className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover disabled:opacity-50 px-5 py-2 rounded-full text-[13.5px] font-semibold">
                  {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} {sending ? "Sending…" : "Send"}
                </button>
                <span className="text-[12px] text-muted">or</span>
                {list.map((p) => (
                  <button
                    key={p}
                    onClick={() => (senders!.some((c) => c.provider === p) ? void openInMailbox(p) : go(links[p], true))}
                    disabled={!!opening}
                    title={senders!.some((c) => c.provider === p) ? `Opens in ${label(p)} as a draft, with the recipients, text and attachments` : undefined}
                    className="text-[12.5px] underline underline-offset-2 text-muted hover:text-ink disabled:opacity-60 inline-flex items-center gap-1"
                  >
                    {opening === p && <Loader2 size={11} className="animate-spin" />}
                    {opening === p ? `opening in ${label(p)}…` : `write it in ${label(p)}`}
                  </button>
                ))}
                {!draft.setup && <SaveDraftButton className="ml-auto flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-4 py-2 rounded-full text-[13px] font-medium" onSave={async () => { const ok = await draft.saveNow(); if (ok) onClose(); return ok; }} />}
              </div>
              {sendError && <div className="rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-4 py-2.5 text-[13px]">{sendError}</div>}
              <div className="text-[12px] text-muted">
                Sends from {senders!.find((c) => c.provider === from)?.email ?? "your mailbox"} through {label(from ?? "microsoft")}, free. It appears in your Sent folder.{footnote && footnote.includes("matter") ? " Once sent, it's saved to this matter." : ""}
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {list.map((p) => (
                  <button key={p} onClick={() => go(links[p], true)} className="flex items-center gap-1.5 bg-btn hover:bg-btn-hover px-4 py-2 rounded-full text-[13.5px] font-medium">
                    <Send size={13} /> Write in {label(p)}
                  </button>
                ))}
                <button onClick={() => go(links.app, false)} className="flex items-center gap-1.5 bg-chip hover:bg-btn px-4 py-2 rounded-full text-[13.5px] font-medium">
                  Open in mail app
                </button>
                {!draft.setup && <SaveDraftButton onSave={async () => { const ok = await draft.saveNow(); if (ok) onClose(); return ok; }} />}
              </div>
              <div className="text-[12px] text-muted">{footnote ?? "The email opens in your own mailbox, ready to send."}</div>
              {senders && (
                <div className="flex gap-2 text-[12.5px] bg-[#EEF3FB] rounded-xl px-3 py-2">
                  <Info size={14} className="flex-shrink-0 mt-0.5 text-muted" />
                  <span>
                    Want to send straight from LawPower, free, from your own address?{" "}
                    <a href={`/connect?provider=${list.includes("microsoft") ? "microsoft" : "google"}&next=${encodeURIComponent(typeof window !== "undefined" ? window.location.pathname : "/dashboard/inbox")}`} className="font-medium underline underline-offset-2">
                      Reconnect {list.includes("microsoft") ? "Outlook" : "Gmail"} once
                    </a>{" "}
                    and keep <b>Send email</b> ticked.
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// "---------- Forwarded message ----------" block for a forward.
export function forwardBody(m: { from: string; fromEmail: string; to?: string; date: string; subject: string; text: string }) {
  const from = m.fromEmail && m.fromEmail !== m.from ? `${m.from} <${m.fromEmail}>` : m.from || m.fromEmail;
  const date = new Date(m.date).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  return `\n\n---------- Forwarded message ----------\nFrom: ${from}\nDate: ${date}\nSubject: ${m.subject}${m.to ? `\nTo: ${m.to}` : ""}\n\n${m.text.trim()}`;
}

export const fwdSubject = (s: string) => (/^(fwd?|fw):/i.test(s.trim()) ? s.trim() : `Fwd: ${s.trim()}`);
