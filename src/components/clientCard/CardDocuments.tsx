"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileText, Loader2, Upload } from "lucide-react";
import { uploadAnyDocument, versionDownloadUrl, UploadError } from "@/lib/pdf/upload";
import type { Doc } from "@/components/pdf/DocumentList";
import { smallSelect, readJson } from "@/components/clientCard/cardUi";

// A client card's Documents section: the documents on the client's matters, and
// which of them are shared on the client portal.

export function SaveFirst({ what }: { what: string }) {
  return <div className="py-14 text-center text-[14px] text-muted">Save this card first to see its {what}.</div>;
}

export type MatterLite = { id: string; title: string; status: string; category?: string | null; counterparty?: string | null };

export default function DocumentsView({ clientId, matters }: { clientId: string | null; matters: MatterLite[] }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [matterId, setMatterId] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ids = matters.map((m) => m.id).join(",");
  const [shared, setShared] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!clientId) return;
    let live = true;
    fetch(`/api/client-portal/${clientId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => live && setShared(d ? new Set<string>(d.sharedDocumentIds) : null))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [clientId]);
  async function toggleShare(docId: string) {
    const on = !shared?.has(docId);
    setShared((s) => {
      const n = new Set(s ?? []);
      if (on) n.add(docId);
      else n.delete(docId);
      return n;
    });
    const res = await fetch(`/api/client-portal/documents/${docId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shared: on }) });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d?.error ?? "Couldn’t change sharing.");
      setShared((s) => {
        const n = new Set(s ?? []);
        if (on) n.delete(docId);
        else n.add(docId);
        return n;
      });
    }
  }
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    fetch("/api/documents")
      .then(readJson)
      .then((d) => !cancelled && setDocs((d.documents as Doc[]).filter((x) => ids.split(",").includes(x.matterId))))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [clientId, ids]);
  if (!clientId) return <SaveFirst what="documents" />;
  const target = matterId || matters[0]?.id || "";
  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const doc = (await uploadAnyDocument(target, file)) as Doc;
      setDocs((d) => [doc, ...(d ?? [])]);
    } catch (e) {
      setError(e instanceof UploadError ? e.message : "The upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="text-[13px] font-semibold uppercase tracking-wide text-muted">Documents</div>
        {matters.length > 0 && (
          <div className="flex items-center gap-2">
            {matters.length > 1 && (
              <select value={target} onChange={(e) => setMatterId(e.target.value)} className={smallSelect} aria-label="Matter for the upload">
                {matters.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              </select>
            )}
            <input ref={fileRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
            <button onClick={() => fileRef.current?.click()} disabled={busy} className="bg-chip hover:bg-btn px-3.5 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 disabled:opacity-50">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} Import document
            </button>
          </div>
        )}
      </div>
      {error && <div className="mb-3 text-[13px] text-red-700">{error}</div>}
      {matters.length === 0 ? (
        <div className="py-12 text-center text-[14px] text-muted">
          Documents are stored on a matter. <Link href="/dashboard/matters" className="underline underline-offset-2">Create a matter</Link> for this client to add documents.
        </div>
      ) : docs === null ? (
        <div className="py-12 text-center text-[14px] text-muted">Loading…</div>
      ) : docs.length === 0 ? (
        <div className="py-12 text-center text-[14px] text-muted">No documents yet.</div>
      ) : (
        <div className="border border-line rounded-xl overflow-hidden">
          <div className="grid grid-cols-[1fr_170px_100px_120px] gap-3 px-4 py-2 text-[12px] font-medium text-muted border-b border-line bg-card-alt/50">
            <span>Document name</span><span>Matter</span><span>Added</span><span>Client can see</span>
          </div>
          {docs.map((d) => {
            const on = !!shared?.has(d.id);
            return (
              <div key={d.id} className="grid grid-cols-[1fr_170px_100px_120px] gap-3 px-4 py-2.5 items-center text-[13.5px] border-b border-line last:border-0 hover:bg-chip/40">
                <button
                  onClick={async () => { const v = d.versions[0]; if (v) window.open(await versionDownloadUrl(v.id), "_blank", "noopener"); }}
                  className="flex items-center gap-2 truncate text-left"
                >
                  <FileText size={15} className="text-muted flex-shrink-0" /> <span className="truncate">{d.title}</span>
                </button>
                <span className="truncate text-muted">{matters.find((m) => m.id === d.matterId)?.title}</span>
                <span className="text-muted">{new Date(d.createdAt).toLocaleDateString()}</span>
                <button
                  role="switch"
                  aria-checked={on}
                  aria-label={`Show ${d.title} in the client portal`}
                  disabled={shared === null}
                  onClick={() => toggleShare(d.id)}
                  title={shared === null ? "Run the client portal database update first" : on ? "Shared in the client portal" : "Not shared"}
                  className="flex items-center gap-2 text-[12.5px] text-muted disabled:opacity-40"
                >
                  <span className={`relative w-8 h-[18px] rounded-full transition-colors ${on ? "bg-[#2F9E5A]" : "bg-btn-ring"}`}>
                    <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all ${on ? "left-[16px]" : "left-[2px]"}`} />
                  </span>
                  {on ? "Shared" : "Hidden"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
