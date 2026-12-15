"use client";

import { useEffect, useRef, useState } from "react";
import { X, Upload, Loader2, Trash2, Check, FileText, Download } from "lucide-react";
import type { DocTemplate } from "@/lib/docTemplates/format";

// AI Templates → Letterhead: the firm's letterhead (its own Word file, used
// exactly as it is, or a picture), and which templates (and new blank / AI-written documents) get it.

type Settings = { hasImage: boolean; url: string | null; type: "png" | "jpg" | "docx"; fileName: string; width: number; height: number; pages: "first" | "all"; templates: string[]; newDocs: boolean };

const readJson = async (r: Response) => {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error || "Something went wrong. Please try again.");
  return d;
};

export default function LetterheadModal({ templates, onClose }: { templates: DocTemplate[]; onClose: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    let live = true;
    fetch("/api/letterhead")
      .then(readJson)
      .then((d) => live && setS(d as Settings))
      .catch((e: Error) => live && setError(e.message));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      live = false;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  async function send(init: RequestInit) {
    setBusy(true);
    setError(null);
    try {
      setS((await fetch("/api/letterhead", init).then(readJson)) as Settings);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const patch = (body: Record<string, unknown>) => {
    // Shown straight away; saved behind.
    setS((x) => {
      if (!x) return x;
      const next = { ...x };
      if (body.pages === "first" || body.pages === "all") next.pages = body.pages;
      if (typeof body.newDocs === "boolean") next.newDocs = body.newDocs;
      if (typeof body.template === "string") next.templates = body.on ? [...next.templates, body.template] : next.templates.filter((t) => t !== body.template);
      return next;
    });
    void send({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  };
  function upload(f: File | undefined) {
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    void send({ method: "POST", body: form });
  }

  const textTemplates = templates.filter((t) => t.format !== "docx");
  const wordTemplates = templates.filter((t) => t.format === "docx");
  const box = (on: boolean) => <span className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 ${on ? "bg-ink border-ink text-white" : "border-[#CFCBC4] bg-white"}`}>{on && <Check size={11} />}</span>;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 py-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-3xl w-full max-w-[640px] max-h-full overflow-y-auto shadow-xl">
        <div className="flex items-start justify-between px-6 pt-5 pb-3">
          <div>
            <h2 className="text-[19px] font-semibold">Firm letterhead</h2>
            <p className="text-[13px] text-muted mt-0.5">Used on Word documents made from the templates you tick below. Text is Times New Roman 12.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-[#F3F2F0] flex items-center justify-center">
            <X size={16} />
          </button>
        </div>

        <div className="px-6 pb-6">
          {error && <div className="mb-3 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-3.5 py-2.5 text-[13px]">{error}</div>}
          {!s ? (
            <div className="text-[13px] text-muted flex items-center gap-2 py-6">
              <Loader2 size={14} className="animate-spin" /> Loading…
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-[#E9E7E4] bg-[#F7F6F4] p-4">
                {s.hasImage && s.type === "docx" ? (
                  <div className="flex items-center gap-3 bg-white rounded-lg border border-[#ECEAE6] px-4 py-3">
                    <FileText size={20} className="text-[#2B579A] flex-shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-medium truncate">{s.fileName || "Letterhead.docx"}</div>
                      <div className="text-[12px] text-muted">Word letterhead: its header, footer, margins and anything at the top of its page are used exactly as they are.</div>
                    </div>
                    {s.url && (
                      <a href={s.url} className="text-[12.5px] font-medium text-muted hover:text-ink flex items-center gap-1 flex-shrink-0">
                        <Download size={13} /> Download
                      </a>
                    )}
                  </div>
                ) : s.hasImage && s.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.url} alt="Firm letterhead" className="w-full max-h-[180px] object-contain bg-white rounded-lg border border-[#ECEAE6]" />
                ) : (
                  <div className="text-[13px] text-muted text-center py-6">
                    No letterhead yet. Best: upload your letterhead as a <b>Word file (.docx)</b>, a blank page with the letterhead in its header (and footer), so it comes out exactly as in Word. A PNG or JPG picture of it works too.
                  </div>
                )}
                <div className="flex items-center gap-2 mt-3">
                  <button onClick={() => file.current?.click()} disabled={busy} className="bg-white border border-[#E3E0DB] hover:bg-[#F3F2F0] px-3.5 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 disabled:opacity-60">
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} {s.hasImage ? "Replace letterhead" : "Upload letterhead"}
                  </button>
                  {s.hasImage && (
                    <button
                      onClick={() => window.confirm("Remove the letterhead?") && void send({ method: "DELETE" })}
                      disabled={busy}
                      className="px-3 py-1.5 rounded-full text-[13px] text-[#9F1D1D] hover:bg-[#FDECEC] flex items-center gap-1.5"
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  )}
                  <input ref={file} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg" className="hidden" onChange={(e) => (upload(e.target.files?.[0]), (e.target.value = ""))} />
                </div>
              </div>

              {s.type !== "docx" && (
              <div className="mt-5">
                <div className="text-[13.5px] font-semibold mb-2">Where it goes</div>
                <div className="flex gap-2">
                  {(
                    [
                      ["first", "First page only"],
                      ["all", "Every page"],
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} onClick={() => patch({ pages: k })} className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium border ${s.pages === k ? "bg-btn-hover border-[#D1CDC6]" : "bg-white border-[#E3E0DB] hover:bg-[#F3F2F0]"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              )}
              {s.hasImage && s.type === "docx" && (
                <p className="mt-4 text-[12.5px] text-muted">First page only or every page follows your Word file (in Word: Header → Different First Page).</p>
              )}

              <div className="mt-5">
                <div className="text-[13.5px] font-semibold mb-1">Documents that get the letterhead</div>
                <p className="text-[12.5px] text-muted mb-2">Applies to documents made from now on; ones already made aren&apos;t changed.</p>
                <button onClick={() => patch({ newDocs: !s.newDocs })} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[#F3F2F0] text-[13.5px] text-left">
                  {box(s.newDocs)} <span>New blank and AI-written documents (Create document)</span>
                </button>
                <div className="border-t border-[#EFEDEA] my-1.5" />
                {textTemplates.length === 0 && <div className="text-[12.5px] text-muted px-3 py-2">No templates of your own yet.</div>}
                {textTemplates.map((t) => {
                  const on = s.templates.includes(t.id);
                  return (
                    <button key={t.id} onClick={() => patch({ template: t.id, on: !on })} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[#F3F2F0] text-[13.5px] text-left">
                      {box(on)} <span className="truncate">{t.name}</span>
                      {t.category && <span className="text-[12px] text-muted ml-auto flex-shrink-0">{t.category}</span>}
                    </button>
                  );
                })}
                {wordTemplates.length > 0 && (
                  <div className="mt-2 text-[12.5px] text-muted px-3">
                    Made from your own Word file ({wordTemplates.map((t) => t.name).join(", ")}): these keep whatever letterhead and fonts that file has.
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
