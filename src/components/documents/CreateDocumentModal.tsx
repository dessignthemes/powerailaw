"use client";

import { useEffect, useMemo, useState } from "react";
import { X, Loader2, LayoutTemplate, FilePlus2, Sparkles, Search, ArrowLeft, CheckCircle2, FileText, Folder } from "lucide-react";
import type { Matter } from "@/components/NewMatterModal";
import type { DocTemplate } from "@/lib/docTemplates/format";
import { readJson, input, btn, chip } from "@/components/docTemplates/shared";
import UseForMatterModal from "@/components/docTemplates/UseForMatterModal";
import PreviewText from "@/components/docTemplates/PreviewText";
import { fitsType, matterTypeOf, type LibraryFolder, type LibraryItem } from "@/lib/library/types";
import { fileTypeLabel } from "@/lib/documents/fileTypes";
import { useDraft, draftKey, savedTime } from "@/lib/drafts/useDraft";
import { DraftStatus, SaveDraftButton } from "@/lib/drafts/DraftBits";

// "Create document" on a matter's Documents tab, linked to AI Templates:
//  • From the firm library: the firm's standard documents (copied into the matter)
//    and fill-in templates (the AI can fill them from the matter, then they're
//    saved as Word documents), showing the ones tagged for this matter's type.
//  • Blank: write it here; saved as a Word document.
//  • Write it with AI: say what you need; the AI drafts it from the matter's
//    facts (uses AI credits, only when you click Write draft). You check and edit it.
type Mode = "choose" | "template" | "blank" | "ai";

export default function CreateDocumentModal({ matter, matters, onClose, onCreated }: { matter: Matter; matters: Matter[]; onClose: () => void; onCreated: () => void }) {
  const [mode, setMode] = useState<Mode>("choose");
  const [templates, setTemplates] = useState<DocTemplate[] | null>(null);
  const [q, setQ] = useState("");
  const [using, setUsing] = useState<DocTemplate | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [instruction, setInstruction] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<"draft" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  // A blank or AI-written document is saved as a draft as you type (one per matter).
  type DocDraft = { mode: Mode; title: string; body: string; instruction: string; notes: string };
  const [waiting, setWaiting] = useState<{ data: DocDraft; at: string } | null>(null); // a draft to continue
  const writing = mode === "blank" || mode === "ai";
  const draftMode: Mode = mode === "ai" || (mode !== "blank" && !!instruction.trim()) ? "ai" : "blank"; // the writing screen the draft belongs to
  const docDraft = useDraft<DocDraft>({
    key: draftKey("document", matter.id),
    kind: "document",
    matterId: matter.id,
    title: title.trim() || (mode === "ai" ? "AI-written document" : "Untitled document"),
    data: { mode: draftMode, title, body, instruction, notes },
    empty: !title.trim() && !body.trim() && !instruction.trim(),
    paused: !writing,
    onLoad: (d, at) => {
      if (d && at && (d.mode === "blank" || d.mode === "ai")) setWaiting({ data: d, at });
    },
  });
  function continueDraft() {
    if (!waiting) return;
    setTitle(waiting.data.title ?? "");
    setBody(waiting.data.body ?? "");
    setInstruction(waiting.data.instruction ?? "");
    setNotes(waiting.data.notes ?? "");
    setMode(waiting.data.mode);
    setWaiting(null);
  }
  // The firm library (Documents page): folders, files and which templates are tagged for which matter types.
  const [library, setLibrary] = useState<{ folders: LibraryFolder[]; items: LibraryItem[] } | null>(null);
  const [everyType, setEveryType] = useState(false);
  const type = matterTypeOf(matter);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && !using && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, using, onClose]);

  // The templates and the library load side by side; each keeps its own answer
  // (one finishing first must not throw the other away). Each gives up after 20s.
  const wantLists = mode === "template";
  const haveTemplates = templates !== null;
  const haveLibrary = library !== null;
  useEffect(() => {
    if (!wantLists || haveTemplates) return;
    let live = true;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20_000);
    fetch("/api/doc-templates", { signal: ctl.signal })
      .then(readJson)
      .then((d) => live && setTemplates([...((d.templates ?? []) as DocTemplate[]), ...((d.samples ?? []) as DocTemplate[])]))
      .catch((e: Error) => live && (setError(e.name === "AbortError" ? "The firm's templates took too long to load. Close this and try again." : e.message), setTemplates([])))
      .finally(() => clearTimeout(timer));
    return () => {
      live = false;
    };
  }, [wantLists, haveTemplates]);
  useEffect(() => {
    if (!wantLists || haveLibrary) return;
    let live = true;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20_000);
    // Before migration 0081 there's no library: the templates are listed on their own.
    fetch("/api/library", { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : { folders: [], items: [] }))
      .then((d) => live && setLibrary({ folders: d.folders ?? [], items: d.items ?? [] }))
      .catch(() => live && setLibrary({ folders: [], items: [] }))
      .finally(() => clearTimeout(timer));
    return () => {
      live = false;
    };
  }, [wantLists, haveLibrary]);

  const words = useMemo(() => q.trim().toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const list = useMemo(() => (templates ?? []).filter((t) => words.every((w) => `${t.name} ${t.category} ${t.description}`.toLowerCase().includes(w))), [templates, words]);
  // Library documents for this matter type (or every type), grouped by folder; built-in samples last.
  const groups = useMemo(() => {
    if (!library) return [];
    const items = library.items.filter((i) => (everyType || fitsType(i, type)) && words.every((w) => `${i.name} ${i.description} ${i.matterTypes.join(" ")}`.toLowerCase().includes(w)));
    const byFolder = [...library.folders.map((f) => ({ id: f.id as string | null, name: f.name })), { id: null, name: "Not in a folder" }];
    return byFolder
      .map((f) => ({ ...f, items: items.filter((i) => (f.id ? i.folderId === f.id : !i.folderId || !library.folders.some((x) => x.id === i.folderId))).sort((a, b) => a.name.localeCompare(b.name)) }))
      .filter((g) => g.items.length);
  }, [library, everyType, type, words]);
  const samples = useMemo(() => list.filter((t) => t.sample), [list]);
  const hiddenByType = library ? library.items.filter((i) => !fitsType(i, type)).length : 0;

  // A library file: a copy goes into this matter's Documents.
  async function copyFile(i: LibraryItem) {
    setBusy("save");
    setError(null);
    try {
      await fetch(`/api/library/items/file/${i.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "copy", matterId: matter.id }) }).then(readJson);
      setSaved(i.name);
      onCreated();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  function pickItem(i: LibraryItem) {
    if (i.kind === "file") return void copyFile(i);
    const t = (templates ?? []).find((x) => x.id === i.id);
    if (t) setUsing(t);
    else setError("That template wasn't found. Reload the page.");
  }

  async function draft() {
    setBusy("draft");
    setError(null);
    try {
      const d = await fetch("/api/doc-templates/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "draft", instruction, matterId: matter.id }) }).then(readJson);
      setTitle(d.title ?? "Draft");
      setBody(d.body ?? "");
      setNotes(d.notes ?? "");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function save() {
    setBusy("save");
    setError(null);
    try {
      const d = await fetch("/api/doc-templates/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, values: {}, title: title.trim() || "Untitled", matterId: matter.id, templateName: mode === "ai" ? "Written with AI" : "Blank document", kind: "new" }),
      }).then(readJson);
      setSaved(d.fileName ?? title);
      void docDraft.discard();
      onCreated();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (using) {
    return (
      <UseForMatterModal
        template={{ id: using.id, name: using.name, body: using.body, fields: using.fields, format: using.format }}
        matters={matters}
        initialMatterId={matter.id}
        onCreated={onCreated}
        onClose={() => setUsing(null)}
      />
    );
  }

  const option = (m: Mode, icon: React.ReactNode, label: string, sub: string) => (
    <button onClick={() => setMode(m)} className="w-full flex items-start gap-3 text-left rounded-2xl border border-[#E8E6E2] bg-[#FCFCFC] hover:bg-[#F3F2F0] px-4 py-3.5 transition-colors">
      <span className="w-9 h-9 rounded-xl bg-[#F3F2F0] flex items-center justify-center flex-shrink-0">{icon}</span>
      <span>
        <span className="block text-[14.5px] font-semibold">{label}</span>
        <span className="block text-[12.5px] text-muted">{sub}</span>
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="w-full max-w-[720px] xl:max-w-[860px] max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white rounded-3xl p-6">
        <div className="flex items-start gap-3 mb-4">
          {mode !== "choose" && !saved && (
            <button onClick={() => (setMode("choose"), setError(null))} aria-label="Back" className="w-8 h-8 rounded-full hover:bg-[#F3F2F0] flex items-center justify-center text-muted mt-0.5">
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="flex-1 min-w-0">
            <h2 className="text-[20px] font-semibold">
              {mode === "choose" ? "Create document" : mode === "template" ? "From the firm library" : mode === "blank" ? "Blank document" : "Write it with AI"}
            </h2>
            <p className="text-[13px] text-muted truncate">
              For {matter.matterNumber ? `${matter.matterNumber} · ` : ""}
              {matter.title}. Saved as a Word document in this matter&apos;s Documents.
            </p>
            {writing && !saved && <DraftStatus status={docDraft.status} savedAt={docDraft.savedAt} setup={docDraft.setup} />}
          </div>
          <button onClick={onClose} aria-label="Close" disabled={!!busy}>
            <X size={16} />
          </button>
        </div>

        {saved ? (
          <div className="flex flex-col items-center text-center py-8 gap-3">
            <CheckCircle2 size={28} className="text-[#2F9E5A]" />
            <div className="text-[15px] font-semibold">{saved} was added to this matter&apos;s Documents.</div>
            <button onClick={onClose} className={btn}>
              Done
            </button>
          </div>
        ) : mode === "choose" ? (
          <div className="flex flex-col gap-2.5">
            {waiting && (
              <div className="rounded-2xl border border-[#D7E3F7] bg-[#EEF3FB] px-4 py-3 flex items-center gap-3 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="text-[13.5px] font-semibold truncate">Your draft: {waiting.data.title.trim() || (waiting.data.mode === "ai" ? "AI-written document" : "Untitled document")}</div>
                  <div className="text-[12px] text-muted">Saved {savedTime(waiting.at)}. Starting a new blank or AI document replaces it.</div>
                </div>
                <button onClick={continueDraft} className={btn}>
                  Continue draft
                </button>
                <button
                  onClick={() => {
                    void docDraft.discard();
                    setWaiting(null);
                  }}
                  className="text-[12.5px] text-muted underline underline-offset-2 hover:text-ink"
                >
                  Discard
                </button>
              </div>
            )}
            {option("template", <LayoutTemplate size={17} />, "From the firm library", `The firm's standard documents and templates${type ? ` for ${type} matters` : ""}. Fill-in templates can be filled from this matter by AI.`)}
            {option("blank", <FilePlus2 size={17} />, "Blank document", "Start with an empty page and write it yourself.")}
            {option("ai", <Sparkles size={17} />, "Write it with AI", "Say what you need; the AI drafts it from this matter's details, dates and parties.")}
          </div>
        ) : mode === "template" ? (
          <div>
            <div className="flex items-center gap-2 bg-[#F3F2F0] rounded-full px-3.5 py-2 mb-3">
              <Search size={14} className="text-muted" />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the library" aria-label="Search the library" className="flex-1 bg-transparent outline-none text-[13.5px]" />
            </div>
            {!templates || !library ? (
              <div className="py-10 text-center text-[13.5px] text-muted flex items-center justify-center gap-2">
                <Loader2 size={14} className="animate-spin" /> Loading the library…
              </div>
            ) : (
              <>
                {type && (
                  <label className="flex items-center gap-2 text-[12.5px] text-muted mb-2 cursor-pointer select-none">
                    <input type="checkbox" checked={everyType} onChange={(e) => setEveryType(e.target.checked)} />
                    Show documents for every matter type{!everyType && hiddenByType ? ` (${hiddenByType} more)` : ""}
                  </label>
                )}
                {groups.length === 0 && samples.length === 0 ? (
                  <div className="py-10 text-center text-[13.5px] text-muted">
                    Nothing in the library{type && !everyType ? ` for ${type} matters` : ""} yet. Add your standard documents on the Documents page.
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 max-h-[50vh] overflow-y-auto">
                    {groups.map((g) => (
                      <div key={g.id ?? "none"}>
                        <div className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted mb-1.5">
                          <Folder size={12} /> {g.name}
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {g.items.map((i) => (
                            <button key={`${i.kind}-${i.id}`} onClick={() => pickItem(i)} disabled={!!busy} className="text-left rounded-xl border border-[#EBEAE7] bg-[#FCFCFC] hover:bg-[#F1F0EE] px-4 py-2.5 flex items-center gap-3 disabled:opacity-60">
                              {i.kind === "template" ? <LayoutTemplate size={15} className="text-[#5B4BC4] flex-shrink-0" /> : <FileText size={15} className="text-muted flex-shrink-0" />}
                              <span className="min-w-0 flex-1">
                                <span className="block text-[14px] font-medium truncate">{i.name}</span>
                                <span className="block text-[12px] text-muted truncate">
                                  {[i.kind === "template" ? "Fill-in template: the AI can fill it from this matter" : `${fileTypeLabel(i.fileType)}: a copy goes into this matter`, i.matterTypes.join(", ")].filter(Boolean).join(" · ")}
                                </span>
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {samples.length > 0 && (
                      <div>
                        <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted mb-1.5">Built-in examples</div>
                        <div className="flex flex-col gap-1.5">
                          {samples.map((t) => (
                            <button key={t.id} onClick={() => setUsing(t)} className="text-left rounded-xl border border-[#EBEAE7] bg-[#FCFCFC] hover:bg-[#F1F0EE] px-4 py-2.5">
                              <span className="block text-[14px] font-medium">{t.name}</span>
                              <span className="block text-[12px] text-muted truncate">{[t.category, t.description].filter(Boolean).join(" · ")}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {busy === "save" && (
                  <div className="mt-3 text-[13px] text-muted flex items-center gap-2">
                    <Loader2 size={13} className="animate-spin" /> Adding to this matter…
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {mode === "ai" && (
              <div>
                <label className="text-[12.5px] text-muted">What should it be?</label>
                <textarea
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  rows={3}
                  placeholder="e.g. A letter to the seller's attorney asking for the survey and the certificate of occupancy by Friday"
                  className={`${input} w-full mt-1 resize-y`}
                />
                <button onClick={() => void draft()} disabled={!instruction.trim() || !!busy} className={`${chip} mt-2`}>
                  {busy === "draft" ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  {busy === "draft" ? "Writing…" : body ? "Write again" : "Write draft"}
                </button>
              </div>
            )}
            {(mode === "blank" || body) && (
              <>
                <div>
                  <label className="text-[12.5px] text-muted">File name</label>
                  <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Letter to seller's attorney" className={`${input} w-full mt-1`} />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-[12.5px] text-muted">Text</label>
                    {body && (
                      <button onClick={() => setShowPreview((v) => !v)} className="text-[12.5px] text-muted underline underline-offset-2">
                        {showPreview ? "Edit text" : "Preview"}
                      </button>
                    )}
                  </div>
                  {showPreview ? (
                    <div className="mt-1 border border-line rounded-lg p-4 max-h-[45vh] overflow-y-auto">
                      <PreviewText text={body} />
                    </div>
                  ) : (
                    <textarea
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      rows={14}
                      placeholder={"Write the document here.\n\nTips: a line starting with \"# \" is a centered title, \"## \" a heading, **bold** for bold, a blank line between paragraphs."}
                      className={`${input} w-full mt-1 resize-y font-[inherit] leading-relaxed`}
                    />
                  )}
                </div>
                {notes && <div className="rounded-xl bg-[#FFF4E5] text-[#8A4B14] px-3 py-2 text-[12.5px]">To check: {notes}</div>}
                {/* Always visible at the bottom of the window, however long the text. */}
                <div className="sticky bottom-0 -mx-6 -mb-6 px-6 py-3 bg-white border-t border-line flex flex-wrap justify-end gap-2 z-10">
                  {!docDraft.setup && (
                    <SaveDraftButton
                      className="flex items-center gap-1.5 bg-chip hover:bg-btn disabled:opacity-50 px-4 py-2 rounded-full text-[13.5px] font-medium"
                      disabled={(!title.trim() && !body.trim() && !instruction.trim()) || !!busy}
                      onSave={async () => {
                        const ok = await docDraft.saveNow();
                        if (ok) onClose();
                        return ok;
                      }}
                    />
                  )}
                  <button onClick={() => void save()} disabled={!body.trim() || !!busy} className={btn}>
                    {busy === "save" ? <Loader2 size={14} className="animate-spin" /> : null}
                    {busy === "save" ? "Saving…" : "Save to Documents"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {error && <div className="mt-3 rounded-xl bg-[#FDECEC] text-[#9F1D1D] px-3 py-2 text-[13px]">{error}</div>}
      </div>
    </div>
  );
}
