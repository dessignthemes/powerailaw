"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Search, X, Plus, FolderPlus, Folder, FolderOpen, FileText, LayoutTemplate, Loader2, MoreHorizontal, Download, Eye, Pencil, Trash2, Upload, Briefcase, Library } from "lucide-react";
import DocumentsLibrary from "@/components/documents/DocumentsLibrary";
import UseForMatterModal from "@/components/docTemplates/UseForMatterModal";
import ClickAway from "@/components/ClickAway";
import { MatterPicker } from "@/components/pdf/DocumentList";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import { frameOuter, frameInner, frameTitle, pageBtnB } from "@/lib/ui";
import { fileTypeLabel, ACCEPT_ATTR } from "@/lib/documents/fileTypes";
import { matterTypeOptions, type LibraryFolder, type LibraryItem } from "@/lib/library/types";
import { libraryJson, uploadToLibrary } from "@/lib/library/upload";
import type { DocTemplate } from "@/lib/docTemplates/format";

type Library = { folders: LibraryFolder[]; items: LibraryItem[] };
const NO_FOLDER = "none";
const kindLabel = (i: LibraryItem) => (i.kind === "template" ? (i.fileType === "docx" ? "Fill-in Word template" : "Fill-in template") : fileTypeLabel(i.fileType));

// Documents page: the firm's library of standard documents and templates (the
// ones used again and again), in folders and tagged by matter type. The
// documents on each matter are a switch away ("All matter documents").
export default function FirmLibrary() {
  const [view, setView] = useState<"library" | "all">("library");
  return (
    <div>
      <div className="inline-flex items-center gap-1 bg-[#F3F2F0] border border-[#E8E6E2] rounded-full p-1 mb-6">
        {(
          [
            ["library", "Firm library"],
            ["all", "All matter documents"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} onClick={() => setView(k)} className={`px-4 py-1.5 rounded-full text-[13px] font-medium transition-colors ${view === k ? "bg-white text-ink shadow-[0_0_0_1px_#E8E6E2]" : "text-muted hover:text-ink"}`}>
            {label}
          </button>
        ))}
      </div>
      {view === "all" ? <DocumentsLibrary /> : <LibraryView />}
    </div>
  );
}

function LibraryView() {
  const { matters } = useWorkspaceData();
  const [lib, setLib] = useState<Library | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [folder, setFolder] = useState<string>(""); // "" = all, NO_FOLDER = not in a folder
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState<File[] | null>(null);
  const [editing, setEditing] = useState<LibraryItem | null>(null);
  const [toMatter, setToMatter] = useState<LibraryItem | null>(null);
  const [using, setUsing] = useState<DocTemplate | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    fetch("/api/library")
      .then(libraryJson)
      .then((d: Library) => (setLib(d), setError(null)))
      .catch((e: Error) => (setError(e.message), setLib({ folders: [], items: [] })));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function call(url: string, method: string, body?: unknown) {
    const d = (await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(libraryJson)) as Library;
    setLib(d);
    return d;
  }
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const folders = useMemo(() => lib?.folders ?? [], [lib]);
  const items = useMemo(() => lib?.items ?? [], [lib]);
  const options = useMemo(() => matterTypeOptions(matters.map((m) => m.matterCode)), [matters]);
  const usedTypes = useMemo(() => options.filter((o) => items.some((i) => i.matterTypes.includes(o.code))), [options, items]);
  const folderName = (id: string | null) => folders.find((f) => f.id === id)?.name ?? "";
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items
      .filter((i) => !folder || (folder === NO_FOLDER ? !i.folderId || !folders.some((f) => f.id === i.folderId) : i.folderId === folder))
      .filter((i) => !type || i.matterTypes.includes(type) || !i.matterTypes.length)
      .filter((i) => words.every((w) => `${i.name} ${i.description} ${i.matterTypes.join(" ")} ${kindLabel(i)}`.toLowerCase().includes(w)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, folder, type, q, folders]);
  const countIn = (id: string) => items.filter((i) => i.folderId === id).length;
  const unfiled = items.filter((i) => !i.folderId || !folders.some((f) => f.id === i.folderId)).length;

  async function open(i: LibraryItem, download: boolean) {
    await run(`open-${i.id}`, async () => {
      const { url } = await fetch(`/api/library/items/file/${i.id}${download ? "?download=1" : ""}`).then(libraryJson);
      if (download) window.location.href = url;
      else window.open(url, "_blank", "noopener");
    });
  }
  async function openTemplate(i: LibraryItem) {
    await run(`use-${i.id}`, async () => {
      const { template } = await fetch(`/api/doc-templates/${i.id}`).then(libraryJson);
      setUsing(template as DocTemplate);
    });
  }
  function newFolder() {
    const name = prompt("Name of the new folder (e.g. Estate planning forms)");
    if (name?.trim()) void run("folder", () => call("/api/library", "POST", { action: "folder", name }));
  }

  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDrag(false);
        setAdding([...e.dataTransfer.files]);
      }}
    >
      <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
        <h1 className="text-[28px] font-semibold">
          Documents <span className="text-muted font-normal text-[18px]">/ {lib ? items.length : "…"}</span>
        </h1>
        <div className="flex items-center gap-2">
          <button onClick={newFolder} disabled={busy === "folder"} className={pageBtnB}>
            <FolderPlus size={14} /> New folder
          </button>
          <button onClick={() => fileInput.current?.click()} className={pageBtnB}>
            <Plus size={14} /> Add to library
          </button>
        </div>
      </div>
      <p className="text-[14.5px] text-muted mb-6">
        The firm&apos;s standard documents and templates: intake forms, retainers, letters and anything you use again and again. Tag them by matter type and
        they&apos;re ready inside each matter (Documents → Create document → From the firm library).
      </p>
      <input ref={fileInput} type="file" multiple accept={ACCEPT_ATTR} className="hidden" onChange={(e) => (e.target.files?.length && setAdding([...e.target.files]), (e.target.value = ""))} />

      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="relative w-[320px] max-w-full bg-[#F3F2F0] border border-[#E8E6E2] rounded-full p-1">
          <Search size={15} strokeWidth={1.75} className="absolute left-[18px] top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQ("")}
            placeholder="Search the library"
            aria-label="Search the library"
            className="w-full border border-[#E9E7E4] bg-white rounded-full pl-10 pr-9 py-1.5 text-[13.5px] outline-none focus:border-[#D1CDC6] placeholder:text-muted"
          />
          {q && (
            <button onClick={() => setQ("")} aria-label="Clear search" className="absolute right-4 top-1/2 -translate-y-1/2 text-muted hover:text-ink">
              <X size={14} />
            </button>
          )}
        </div>
        {usedTypes.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[12.5px] text-muted mr-1">Matter type</span>
            {[{ code: "", label: "All" }, ...usedTypes].map((o) => (
              <button key={o.code || "all"} onClick={() => setType(o.code)} title={o.code ? o.label : "Every matter type"} className={`px-3 py-1 rounded-full text-[12.5px] font-medium transition-colors ${type === o.code ? "bg-btn-hover text-ink" : "bg-chip hover:bg-btn"}`}>
                {o.code || "All"}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-700">
          <span>{error}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      )}
      {notice && (
        <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-[#EBEAE7] bg-[#F3F2F0] px-4 py-3 text-[13.5px]">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      )}

      <div className={`${frameOuter} ${drag ? "ring-2 ring-[#7C9CF2]" : ""}`}>
        <div className="px-3 pt-2.5 pb-2.5">
          <span className={frameTitle}>
            <Library size={14} strokeWidth={1.75} /> Firm library · {items.length}
          </span>
        </div>
        <div className={`${frameInner} grid md:grid-cols-[240px_1fr] min-h-[420px]`}>
          {/* Folders */}
          <aside className="border-r border-[#F1F0ED] p-3 flex flex-col gap-0.5">
            <FolderRow icon={<FolderOpen size={15} />} label="All documents" count={items.length} active={folder === ""} onClick={() => setFolder("")} />
            {folders.map((f) => (
              <FolderRow
                key={f.id}
                icon={<Folder size={15} />}
                label={f.name}
                count={countIn(f.id)}
                active={folder === f.id}
                onClick={() => setFolder(f.id)}
                onRename={() => {
                  const name = prompt("Folder name", f.name);
                  if (name?.trim() && name.trim() !== f.name) void run("folder", () => call(`/api/library/folders/${f.id}`, "PATCH", { name }));
                }}
                onDelete={() => {
                  if (!confirm(`Delete the folder "${f.name}"? The documents in it stay in the library (not in a folder).`)) return;
                  if (folder === f.id) setFolder("");
                  void run("folder", () => call(`/api/library/folders/${f.id}`, "DELETE"));
                }}
              />
            ))}
            {unfiled > 0 && <FolderRow icon={<Folder size={15} className="opacity-50" />} label="Not in a folder" count={unfiled} active={folder === NO_FOLDER} onClick={() => setFolder(NO_FOLDER)} />}
          </aside>

          {/* Documents */}
          <section className="p-3 min-w-0">
            {!lib ? (
              <div className="py-16 text-center text-[13.5px] text-muted flex items-center justify-center gap-2">
                <Loader2 size={14} className="animate-spin" /> Loading the library…
              </div>
            ) : shown.length === 0 ? (
              <div className="py-16 text-center">
                <div className="text-[14.5px] font-medium">{items.length ? "Nothing here matches." : "The library is empty."}</div>
                <p className="text-[13px] text-muted mt-1">
                  {items.length ? "Try another folder or matter type." : "Click Add to library, or drag your standard forms, retainers and letters here."}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {shown.map((i) => (
                  <div key={`${i.kind}-${i.id}`} className="flex items-center gap-3 rounded-xl border border-[#EBEAE7] bg-[#FCFCFC] hover:bg-[#F7F6F4] px-3.5 py-2.5">
                    <span className="w-8 h-8 rounded-lg bg-[#F3F2F0] flex items-center justify-center flex-shrink-0 text-muted">
                      {i.kind === "template" ? <LayoutTemplate size={15} /> : <FileText size={15} />}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[14px] font-medium truncate">{i.name}</span>
                        <span className={`text-[11px] px-1.5 py-0.5 rounded-md ${i.kind === "template" ? "bg-[#EEEBFD] text-[#5B4BC4]" : "bg-[#F1F0EE] text-muted"}`}>{kindLabel(i)}</span>
                        {i.matterTypes.length ? (
                          i.matterTypes.map((t) => (
                            <span key={t} className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-[#E8F0FB] text-[#2C5AA0]">
                              {t}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-muted">All matter types</span>
                        )}
                      </div>
                      <div className="text-[12px] text-muted truncate">{[!folder && folderName(i.folderId), i.description].filter(Boolean).join(" · ") || " "}</div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {i.kind === "file" ? (
                        <>
                          <button onClick={() => void open(i, false)} disabled={!!busy} className={smallBtn}>
                            <Eye size={13} /> Open
                          </button>
                          <button onClick={() => setToMatter(i)} className={smallBtn}>
                            <Briefcase size={13} /> Add to a matter
                          </button>
                        </>
                      ) : (
                        <button onClick={() => void openTemplate(i)} disabled={!!busy} className={smallBtn}>
                          {busy === `use-${i.id}` ? <Loader2 size={13} className="animate-spin" /> : <Briefcase size={13} />} Use for a matter
                        </button>
                      )}
                      <div className="relative">
                        <button onClick={() => setMenu(menu === i.id ? null : i.id)} aria-label="More" className="w-8 h-8 rounded-full hover:bg-chip flex items-center justify-center">
                          <MoreHorizontal size={15} />
                        </button>
                        {menu === i.id && (
                          <>
                            <ClickAway onClose={() => setMenu(null)} />
                            <div className="absolute right-0 top-[calc(100%+4px)] z-40 w-[220px] bg-white border border-line rounded-2xl p-1.5">
                              <MenuItem icon={<Pencil size={14} />} label="Folder & matter types" onClick={() => (setMenu(null), setEditing(i))} />
                              {i.kind === "file" ? (
                                <>
                                  <MenuItem icon={<Download size={14} />} label="Download" onClick={() => (setMenu(null), void open(i, true))} />
                                  <MenuItem
                                    icon={<Trash2 size={14} />}
                                    label="Remove from library"
                                    danger
                                    onClick={() => {
                                      setMenu(null);
                                      if (confirm(`Remove ${i.name} from the library? Copies already on matters stay.`)) void run(`del-${i.id}`, () => call(`/api/library/items/file/${i.id}`, "DELETE"));
                                    }}
                                  />
                                </>
                              ) : (
                                <Link href={`/dashboard/ai-templates?template=${i.id}`} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] hover:bg-[#F3F2F0]">
                                  <LayoutTemplate size={14} /> Edit in AI Templates
                                </Link>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {adding && (
        <AddModal
          files={adding}
          folders={folders}
          defaultFolder={folder && folder !== NO_FOLDER ? folder : ""}
          defaultTypes={type ? [type] : []}
          options={options}
          onClose={() => setAdding(null)}
          onDone={(d, n, problems) => {
            setLib(d);
            setAdding(null);
            setNotice(`${n} ${n === 1 ? "document was" : "documents were"} added to the library.`);
            if (problems.length) setError(`Not added: ${problems.join(" ")}`);
          }}
        />
      )}
      {editing && (
        <EditModal
          item={editing}
          folders={folders}
          options={options}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            await call(`/api/library/items/${editing.kind}/${editing.id}`, "PATCH", patch);
            setEditing(null);
          }}
        />
      )}
      {toMatter && (
        <ToMatterModal
          item={toMatter}
          matters={matters}
          onClose={() => setToMatter(null)}
          onDone={(title) => {
            setToMatter(null);
            setNotice(`${toMatter.name} was added to ${title}'s Documents.`);
          }}
        />
      )}
      {using && <UseForMatterModal template={{ id: using.id, name: using.name, body: using.body, fields: using.fields, format: using.format }} matters={matters} onClose={() => setUsing(null)} />}
    </div>
  );
}

const smallBtn = "flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-chip hover:bg-btn text-[12.5px] font-medium disabled:opacity-50 whitespace-nowrap";

function FolderRow({ icon, label, count, active, onClick, onRename, onDelete }: { icon: React.ReactNode; label: string; count: number; active: boolean; onClick: () => void; onRename?: () => void; onDelete?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`group relative flex items-center rounded-lg ${active ? "bg-[#F1F0EE]" : "hover:bg-[#F3F2F0]"}`}>
      <button onClick={onClick} className={`flex-1 min-w-0 flex items-center gap-2 px-2.5 py-2 text-left text-[13.5px] ${active ? "font-medium" : ""}`}>
        <span className="text-muted flex-shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
        <span className="ml-auto text-[12px] text-muted">{count}</span>
      </button>
      {onRename && (
        <>
          <button onClick={() => setOpen((o) => !o)} aria-label={`${label} options`} className="opacity-0 group-hover:opacity-100 w-7 h-7 mr-1 rounded-full hover:bg-white flex items-center justify-center">
            <MoreHorizontal size={14} />
          </button>
          {open && (
            <>
              <ClickAway onClose={() => setOpen(false)} />
              <div className="absolute left-full top-0 ml-1 z-40 w-[170px] bg-white border border-line rounded-2xl p-1.5">
                <MenuItem icon={<Pencil size={14} />} label="Rename" onClick={() => (setOpen(false), onRename())} />
                <MenuItem icon={<Trash2 size={14} />} label="Delete folder" danger onClick={() => (setOpen(false), onDelete?.())} />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] text-left ${danger ? "text-red-600 hover:bg-red-50" : "hover:bg-[#F3F2F0]"}`}>
      {icon} {label}
    </button>
  );
}

function Modal({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-[560px] max-h-[90vh] overflow-y-auto bg-white rounded-3xl p-6 shadow-[0_0_0_7px_#F3F2F0,0_0_0_8px_#E8E6E2]">
        <div className="flex items-start gap-3 mb-4">
          <div className="flex-1 min-w-0">
            <h2 className="text-[20px] font-semibold">{title}</h2>
            {sub && <p className="text-[13px] text-muted">{sub}</p>}
          </div>
          <button onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const field = "w-full bg-white border border-line rounded-lg px-3 py-2 text-[13.5px] outline-none focus:border-btn-ring";
const primary = "bg-btn hover:bg-btn-hover disabled:opacity-50 px-5 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-2";

function FolderSelect({ folders, value, onChange }: { folders: LibraryFolder[]; value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={field}>
      <option value="">Not in a folder</option>
      {folders.map((f) => (
        <option key={f.id} value={f.id}>
          {f.name}
        </option>
      ))}
    </select>
  );
}

// Which matter types a document is for (none = every matter type).
function TypePicker({ options, value, onChange }: { options: { code: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = value.includes(o.code);
          return (
            <button
              key={o.code}
              type="button"
              onClick={() => onChange(on ? value.filter((x) => x !== o.code) : [...value, o.code])}
              className={`px-2.5 py-1 rounded-full text-[12.5px] font-medium transition-colors ${on ? "bg-[#2C5AA0] text-white" : "bg-chip hover:bg-btn"}`}
            >
              {o.code} <span className={on ? "opacity-80" : "text-muted"}>· {o.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[12px] text-muted mt-1.5">{value.length ? `Shown in ${value.join(", ")} matters.` : "None picked: shown in every matter."}</p>
    </div>
  );
}

function AddModal({ files, folders, defaultFolder, defaultTypes, options, onClose, onDone }: {
  files: File[];
  folders: LibraryFolder[];
  defaultFolder: string;
  defaultTypes: string[];
  options: { code: string; label: string }[];
  onClose: () => void;
  onDone: (lib: Library, count: number, problems: string[]) => void;
}) {
  const [folderId, setFolderId] = useState(defaultFolder);
  const [types, setTypes] = useState<string[]>(defaultTypes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    let last: Library | null = null;
    let done = 0;
    const problems: string[] = [];
    for (const f of files) {
      try {
        last = await uploadToLibrary(f, { folderId: folderId || null, matterTypes: types });
        done++;
      } catch (e) {
        problems.push((e as Error).message);
      }
    }
    setBusy(false);
    if (last) onDone(last, done, problems);
    else setError(problems.join(" "));
  }
  return (
    <Modal title="Add to the firm library" sub="Standard documents you use again and again. They're copied into a matter when you use them." onClose={() => !busy && onClose()}>
      <div className="flex flex-col gap-1 mb-4 max-h-[160px] overflow-y-auto">
        {files.map((f, n) => (
          <div key={n} className="flex items-center gap-2 text-[13.5px]">
            <Upload size={13} className="text-muted" /> <span className="truncate">{f.name}</span>
          </div>
        ))}
      </div>
      <label className="block text-[12.5px] text-muted mb-1">Folder</label>
      <FolderSelect folders={folders} value={folderId} onChange={setFolderId} />
      <label className="block text-[12.5px] text-muted mt-4 mb-1.5">Matter types</label>
      <TypePicker options={options} value={types} onChange={setTypes} />
      {error && <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</div>}
      <div className="flex justify-end gap-2 mt-6">
        <button onClick={onClose} disabled={busy} className="bg-chip hover:bg-btn px-4 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50">
          Cancel
        </button>
        <button onClick={() => void save()} disabled={busy} className={primary}>
          {busy && <Loader2 size={14} className="animate-spin" />} {busy ? "Adding…" : files.length > 1 ? `Add ${files.length} documents` : "Add document"}
        </button>
      </div>
    </Modal>
  );
}

function EditModal({ item, folders, options, onClose, onSave }: {
  item: LibraryItem;
  folders: LibraryFolder[];
  options: { code: string; label: string }[];
  onClose: () => void;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const [name, setName] = useState(item.name);
  const [folderId, setFolderId] = useState(item.folderId ?? "");
  const [types, setTypes] = useState<string[]>(item.matterTypes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...(item.kind === "file" ? { name } : {}), folderId: folderId || null, matterTypes: types });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={item.name} sub={item.kind === "template" ? "Fill-in template from AI Templates" : "Library document"} onClose={() => !busy && onClose()}>
      {item.kind === "file" && (
        <>
          <label className="block text-[12.5px] text-muted mb-1">Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className={`${field} mb-4`} />
        </>
      )}
      <label className="block text-[12.5px] text-muted mb-1">Folder</label>
      <FolderSelect folders={folders} value={folderId} onChange={setFolderId} />
      <label className="block text-[12.5px] text-muted mt-4 mb-1.5">Matter types</label>
      <TypePicker options={options} value={types} onChange={setTypes} />
      {error && <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</div>}
      <div className="flex justify-end gap-2 mt-6">
        <button onClick={onClose} disabled={busy} className="bg-chip hover:bg-btn px-4 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50">
          Cancel
        </button>
        <button onClick={() => void save()} disabled={busy || (item.kind === "file" && !name.trim())} className={primary}>
          {busy && <Loader2 size={14} className="animate-spin" />} Save
        </button>
      </div>
    </Modal>
  );
}

function ToMatterModal({ item, matters, onClose, onDone }: { item: LibraryItem; matters: { id: string; title: string }[]; onClose: () => void; onDone: (matterTitle: string) => void }) {
  const [matterId, setMatterId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function add() {
    setBusy(true);
    setError(null);
    try {
      await fetch(`/api/library/items/file/${item.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "copy", matterId }) }).then(libraryJson);
      onDone(matters.find((m) => m.id === matterId)?.title ?? "the matter");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Add to a matter" sub={`A copy of ${item.name} goes into the matter's Documents. The library copy stays as it is.`} onClose={() => !busy && onClose()}>
      <MatterPicker matters={matters} value={matterId} onChange={setMatterId} />
      {error && <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</div>}
      <div className="flex justify-end gap-2 mt-6">
        <button onClick={onClose} disabled={busy} className="bg-chip hover:bg-btn px-4 py-2 rounded-full text-[13.5px] font-medium disabled:opacity-50">
          Cancel
        </button>
        <button onClick={() => void add()} disabled={busy || !matterId} className={primary}>
          {busy && <Loader2 size={14} className="animate-spin" />} Add to matter
        </button>
      </div>
    </Modal>
  );
}
