"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileText,
  FileSpreadsheet,
  FileImage,
  Mail,
  Presentation,
  FileOutput,
  Download,
  Upload,
  Trash2,
  Loader2,
  PenLine,
  Search,
  X,
  ShieldCheck,
  Eye,
  ChevronDown,
  ChevronRight,
  FileUp,
  Check,
  FileSignature,
  Copy,
  Plus,
  Folder,
  FolderPlus,
  FolderInput,
  Pencil,
  FilePlus2,
  Sparkles,
} from "lucide-react";
import CreateDocumentModal from "@/components/documents/CreateDocumentModal";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import { initialsFor } from "@/lib/initials";
import SelectBox from "@/components/SelectBox";
import { pageBtnB, frameOuter, frameInner, frameTitle } from "@/lib/ui";
import { MatterPicker, formatWhen, formatSize, type Doc, type DocVersion } from "@/components/pdf/DocumentList";
import {
  uploadFileAsVersion,
  convertWordVersionToPdf,
  versionDownloadUrl,
  UploadError,
} from "@/lib/pdf/upload";
import { ACCEPT_ATTR, ACCEPTED_SUMMARY, fileTypeLabel, type FileType } from "@/lib/documents/fileTypes";
import SendForSignature from "@/components/esign/SendForSignature";
import SecureMessages from "@/components/matters/SecureMessages";
import PdfPreview from "@/components/pdf/PdfPreview";
import { DOCS_CHANGED_EVENT, notifyDocsChanged, enqueueUploads } from "@/lib/uploads/backgroundUploads";
import { STATUS_LABEL, type SignRequest } from "@/lib/esign/types";

// Lets the matter page know its documents changed (its key dates are re-read).
export { DOCS_CHANGED_EVENT };

const typeOf = (v: DocVersion | undefined): FileType => v?.fileType ?? "pdf";

function TypeIcon({ type, size = 17 }: { type: FileType; size?: number }) {
  const p = { size, strokeWidth: 1.75, className: "text-muted flex-shrink-0" };
  if (type === "xls" || type === "xlsx" || type === "csv") return <FileSpreadsheet {...p} />;
  if (type === "ppt" || type === "pptx") return <Presentation {...p} />;
  if (type === "png" || type === "jpg") return <FileImage {...p} />;
  if (type === "eml" || type === "msg") return <Mail {...p} />;
  return <FileText {...p} />;
}

function TypeBadge({ type }: { type: FileType }) {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-line/60 text-[11.5px] font-medium text-ink flex-shrink-0">
      {fileTypeLabel(type)}
    </span>
  );
}

// Row buttons: the same look as the page buttons (light blue, 1px border, darker on hover), a little smaller.
const beigeBtn =
  "bg-chip hover:bg-btn border border-btn text-ink px-3 py-1.5 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap";
const blackBtn = beigeBtn;

// openAdd: open the Add documents window right away (e.g. from "Go to Documents").
export default function DocumentsLibrary({ matterId: fixedMatterId, openAdd = false }: { matterId?: string; openAdd?: boolean }) {
  const router = useRouter();
  const { matters, mattersLoaded, clients, teamMembers } = useWorkspaceData();
  // Staff column: initials of the person who saved the latest version (full name on hover).
  const nameOf = (email: string | null | undefined) => (email ? teamMembers.find((m) => m.email.toLowerCase() === email.toLowerCase())?.fullName || email : null);
  const [sortBy, setSortBy] = useState<{ key: "modified" | "created" | "name" | "staff"; desc: boolean }>({ key: "modified", desc: true });
  const createdOf = (d: { createdAt: string; versions: { createdAt: string }[] }) => d.versions[d.versions.length - 1]?.createdAt ?? d.createdAt;
  // Modified = the file's own "Date modified" (as in File Explorer) when it was
  // uploaded from a computer, otherwise when it was saved here.
  const modifiedOf = (d: { updatedAt: string; versions: { createdAt: string; fileModifiedAt?: string | null }[] }) =>
    d.versions[0]?.fileModifiedAt ?? d.versions[0]?.createdAt ?? d.updatedAt;
  const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  // E-signature requests for this workspace, grouped by document.
  const [signing, setSigning] = useState<{ doc: Doc; version: DocVersion } | null>(null);
  // Read-only preview of one PDF version.
  const [preview, setPreview] = useState<{ doc: Doc; versionId: string; versionNumber: number } | null>(null);
  // Send securely: through the client portal, to the client of the document's matter.
  const [secureFor, setSecureFor] = useState<Doc | null>(null);
  const clientOfDoc = (d: Doc) => {
    const m = matters.find((x) => x.id === d.matterId);
    return m?.clientId ? clients.find((c) => c.id === m.clientId) ?? null : null;
  };
  const [signReqs, setSignReqs] = useState<SignRequest[]>([]);
  const [signTick, setSignTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/esign")
      .then((r) => (r.ok ? r.json() : { requests: [] }))
      .then((d) => !cancelled && setSignReqs(d.requests ?? []))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [signTick]);
  // Coming back to the page (e.g. after the client signed): show the latest status.
  useEffect(() => {
    const again = () => document.visibilityState === "visible" && setSignTick((n) => n + 1);
    document.addEventListener("visibilitychange", again);
    const t = setInterval(again, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", again);
      clearInterval(t);
    };
  }, []);
  const reqsFor = (docId: string) => signReqs.filter((r) => r.documentId === docId);
  function signerFor(d: Doc) {
    const m = matters.find((x) => x.id === d.matterId);
    const c = clients.find((x) => x.id === m?.clientId);
    return { name: c?.name ?? "", email: c?.email ?? "" };
  }
  async function signAction(r: SignRequest, action: "renew" | "cancel") {
    try {
      const res = await fetch(`/api/esign/${r.id}`, { method: action === "renew" ? "POST" : "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "That didn't work.");
      if (action === "renew") {
        await navigator.clipboard.writeText(d.link).catch(() => {});
        setNotice(`A new signing link for ${r.signerName} was copied. The previous link no longer works.`);
      } else setNotice(`The signature request to ${r.signerName} was cancelled.`);
      setSignTick((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const [matterFilter, setMatterFilter] = useState("");
  const matterId = fixedMatterId ?? matterFilter;

  const [docs, setDocs] = useState<Doc[]>([]);
  // Renaming a document: typed by hand, or suggested by the AI from its first page (then Save).
  const [renaming, setRenaming] = useState<{ id: string; value: string; busy: "save" | "ai" | null; error: string | null } | null>(null);
  async function saveName(d: Doc) {
    if (!renaming || !renaming.value.trim()) return;
    if (renaming.value.trim() === d.title) return setRenaming(null);
    setRenaming({ ...renaming, busy: "save", error: null });
    try {
      const res = await fetch(`/api/documents/${d.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: renaming.value }) });
      const body = (await res.json().catch(() => ({}))) as { title?: string; error?: string };
      if (!res.ok || !body.title) throw new Error(body.error ?? "The name couldn't be saved. Please try again.");
      setDocs((list) => list.map((x) => (x.id === d.id ? { ...x, title: body.title! } : x)));
      setRenaming(null);
    } catch (e) {
      setRenaming((r) => (r ? { ...r, busy: null, error: (e as Error).message } : r));
    }
  }
  async function aiName(d: Doc, start = false) {
    const ext = d.title.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? "";
    setRenaming((r) => ({ id: d.id, value: start || !r || r.id !== d.id ? d.title : r.value, busy: "ai", error: null }));
    try {
      const res = await fetch(`/api/documents/${d.id}/ai-name`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { name?: string; error?: string };
      if (!res.ok || !body.name) throw new Error(body.error ?? "The AI couldn't suggest a name. Please try again.");
      setRenaming({ id: d.id, value: `${body.name}${ext}`, busy: null, error: null });
    } catch (e) {
      setRenaming((r) => (r ? { ...r, busy: null, error: (e as Error).message } : r));
    }
  }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [adding, setAdding] = useState(openAdd);
  const [busy, setBusy] = useState<string | null>(null); // doc id with an action running
  const [creating, setCreating] = useState(false); // Create document window
  // Folders (and subfolders) on a matter's Documents tab.
  type DocFolder = { id: string; parentId: string | null; name: string };
  const [folders, setFolders] = useState<DocFolder[]>([]);
  const [foldersSetup, setFoldersSetup] = useState(false);
  const [folderAt, setFolderAt] = useState<string | null>(null); // the open folder (null = top level)
  const [folderTick, setFolderTick] = useState(0);
  const [dragDoc, setDragDoc] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null); // folder id, or "root"
  const [moveOpen, setMoveOpen] = useState<string | null>(null); // doc id with the Move menu open
  useEffect(() => {
    if (!fixedMatterId) return;
    let live = true;
    fetch(`/api/documents/folders?matter=${fixedMatterId}`)
      .then((r) => (r.ok ? r.json() : { folders: [] }))
      .then((d) => {
        if (!live) return;
        setFolders((d.folders ?? []) as DocFolder[]);
        setFoldersSetup(!!d.setupRequired);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fixedMatterId, folderTick]);
  const folderPath = (id: string | null): DocFolder[] => {
    const out: DocFolder[] = [];
    for (let cur = id ? folders.find((f) => f.id === id) : undefined; cur; cur = cur.parentId ? folders.find((f) => f.id === cur!.parentId) : undefined) out.unshift(cur);
    return out;
  };
  const inFolder = (id: string | null) => {
    const ids = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of folders) {
        if (f.parentId === null || !ids.has(f.parentId) || ids.has(f.id)) continue;
        ids.add(f.id);
        grew = true;
      }
    }
    return docs.filter((d) => ids.has(d.folderId ?? null)).length;
  };
  async function folderCall(url: string, method: string, body?: unknown) {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d?.error ?? "That didn't work. Please try again.");
    return d;
  }
  async function newFolder() {
    const name = window.prompt(folderAt ? `New folder inside “${folders.find((f) => f.id === folderAt)?.name}”` : "New folder name");
    if (!name?.trim() || !fixedMatterId) return;
    try {
      await folderCall("/api/documents/folders", "POST", { matterId: fixedMatterId, parentId: folderAt, name });
      setFolderTick((t) => t + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function renameFolder(f: DocFolder) {
    const name = window.prompt("Rename folder", f.name);
    if (!name?.trim() || name.trim() === f.name) return;
    try {
      await folderCall(`/api/documents/folders/${f.id}`, "PATCH", { name });
      setFolderTick((t) => t + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function removeFolder(f: DocFolder) {
    if (!window.confirm(`Delete the folder “${f.name}”? Nothing inside is deleted: its documents and subfolders move up one level.`)) return;
    try {
      await folderCall(`/api/documents/folders/${f.id}`, "DELETE");
      setFolderTick((t) => t + 1);
      void reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function moveDocTo(docId: string, folderId: string | null) {
    setDocs((list) => list.map((d) => (d.id === docId ? { ...d, folderId } : d)));
    setMoveOpen(null);
    try {
      await folderCall(`/api/documents/${docId}/folder`, "PATCH", { folderId });
    } catch (e) {
      setError((e as Error).message);
      void reload();
    }
  }
  async function moveFolderTo(id: string, parentId: string | null) {
    try {
      await folderCall(`/api/documents/folders/${id}`, "PATCH", { parentId });
      setFolderTick((t) => t + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  // Drop targets: a folder row, or a step in the folder path above the list.
  const dropProps = (target: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragDoc) return;
      e.preventDefault();
      setDropOn(target ?? "root");
    },
    onDragLeave: () => setDropOn((cur) => (cur === (target ?? "root") ? null : cur)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = dragDoc;
      setDragDoc(null);
      setDropOn(null);
      if (!id) return;
      if (id.startsWith("folder:")) {
        const fid = id.slice(7);
        if (fid !== target) void moveFolderTo(fid, target);
      } else void moveDocTo(id, target);
    },
  });
  const [converting, setConverting] = useState<{ doc: Doc; version: DocVersion } | null>(null);
  const versionInput = useRef<HTMLInputElement>(null);
  const versionTarget = useRef<Doc | null>(null);

  const fetchDocs = useCallback(async (first?: number): Promise<Doc[]> => {
    const p = new URLSearchParams();
    if (matterId) p.set("matterId", matterId);
    if (first) p.set("first", String(first));
    const qs = p.toString() ? `?${p}` : "";
    const res = await fetch(`/api/documents${qs}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error ?? "Couldn't load documents.");
    return data.documents ?? [];
  }, [matterId]);

  const reload = useCallback(
    () =>
      fetchDocs()
        .then((d) => {
          setDocs(d);
          setError(null);
        })
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoading(false)),
    [fetchDocs]
  );

  // The 20 most recent first (shown straight away), then all of them in the background.
  const [allIn, setAllIn] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let full = false;
    fetchDocs(20)
      .then((d) => {
        if (cancelled || full) return;
        setDocs(d);
        setLoading(false);
      })
      .catch(() => {});
    fetchDocs()
      .then((d) => {
        if (cancelled) return;
        full = true;
        setDocs(d);
        setError(null);
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setAllIn(true);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchDocs]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const sorted = [...docs].sort((a, b) => {
      const k = sortBy.key;
      const r =
        k === "name"
          ? a.title.localeCompare(b.title)
          : k === "staff"
            ? (nameOf(a.versions[0]?.createdByEmail) ?? "").localeCompare(nameOf(b.versions[0]?.createdByEmail) ?? "")
            : (k === "created" ? createdOf(a) : modifiedOf(a)).localeCompare(k === "created" ? createdOf(b) : modifiedOf(b));
      return sortBy.desc ? -r : r;
    });
    if (!q) return fixedMatterId && folders.length ? sorted.filter((d) => (d.folderId ?? null) === folderAt) : sorted;
    const words = q.split(/\s+/);
    return sorted.filter((d) => {
      const hay = [
        d.title,
        d.matterTitle ?? "",
        ...d.versions.flatMap((v) => [fileTypeLabel(v.fileType), v.fileType, v.createdByEmail ?? "", v.note]),
      ]
        .join(" ")
        .toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, q, sortBy, teamMembers, fixedMatterId, folders.length, folderAt]);

  async function download(v: DocVersion) {
    try {
      window.open(await versionDownloadUrl(v.id, true), "_blank", "noopener");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove(d: Doc) {
    const n = d.versions.length;
    const ok = confirm(
      `Delete "${d.title}"?\n\nThis permanently deletes the file${n > 1 ? ` and all ${n} versions` : ""} for everyone in your workspace. It can't be undone.`
    );
    if (!ok) return;
    setBusy(d.id);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${d.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? "Couldn't delete the document.");
      setDocs((list) => list.filter((x) => x.id !== d.id));
      if (expanded === d.id) setExpanded(null);
      notifyDocsChanged(d.matterId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function onVersionFile(file: File | undefined) {
    const d = versionTarget.current;
    if (versionInput.current) versionInput.current.value = "";
    if (!file || !d) return;
    setBusy(d.id);
    setError(null);
    try {
      const updated: Doc = await uploadFileAsVersion(d.id, file, d.versions[0]?.id ?? null);
      setDocs((list) => list.map((x) => (x.id === d.id ? updated : x)));
      setExpanded(d.id);
      notifyDocsChanged(d.matterId);
      setNotice(`Saved "${file.name}" as version ${updated.versions[0]?.versionNumber}. Earlier versions are kept.`);
    } catch (e) {
      setError(e instanceof UploadError ? e.message : "The upload failed. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function convert(doc: Doc, version: DocVersion) {
    const { document, skippedImages } = await convertWordVersionToPdf(doc.id, doc.title, version);
    const pdf = (document as Doc).versions[0];
    if (skippedImages > 0) {
      setNotice(`Converted. ${skippedImages} ${skippedImages === 1 ? "image" : "images"} in an unsupported format couldn't be included.`);
    }
    setDocs((list) => list.map((x) => (x.id === doc.id ? (document as Doc) : x)));
    router.push(`/dashboard/power-pdf/${doc.id}?version=${pdf.id}`);
  }

  // Documents added in the background show up as each one finishes.
  useEffect(() => {
    const onDocs = (e: Event) => {
      const id = (e as CustomEvent<{ matterId: string }>).detail?.matterId;
      if (!fixedMatterId || id === fixedMatterId) reload();
    };
    window.addEventListener(DOCS_CHANGED_EVENT, onDocs);
    return () => window.removeEventListener(DOCS_CHANGED_EVENT, onDocs);
  }, [fixedMatterId, reload]);

  const addButton = (
    <button onClick={() => setAdding(true)} className={pageBtnB}>
      <Plus size={14} /> Add document
    </button>
  );

  return (
    <div>
      {!fixedMatterId ? (
        <>
          <div className="flex items-center justify-between mb-1">
            <h1 className="text-[28px] font-semibold">
              Documents <span className="text-muted font-normal text-[18px]">/ {loading || !allIn ? "…" : docs.length}</span>
            </h1>
            {addButton}
          </div>
          <p className="text-[14.5px] text-muted mb-6">
            Every document in your firm. Open PDFs in Power PDF, and convert Word files to PDF when you need to edit or sign them.
          </p>
        </>
      ) : null}

      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="relative w-[320px] max-w-full flex-shrink-0 bg-[#F3F2F0] border border-[#E8E6E2] rounded-full p-1 ">
          <Search size={15} strokeWidth={1.75} className="absolute left-[18px] top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
            placeholder="Search by name, matter, type or person"
            aria-label="Search documents"
            className="w-full border border-[#E9E7E4] bg-white rounded-full pl-10 pr-9 py-1.5 text-[13.5px] outline-none focus:border-[#D1CDC6] placeholder:text-muted "
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-4 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          )}
        </div>
        {!fixedMatterId && (
          <MatterPicker
            matters={matters}
            value={matterFilter}
            onChange={(id) => {
              if (id === matterFilter) return;
              setLoading(true);
              setMatterFilter(id);
            }}
          />
        )}
        {fixedMatterId && (
          <div className="ml-auto flex items-center gap-2">
            <button onClick={() => void newFolder()} className={pageBtnB} title={foldersSetup ? "Folders need a quick database update (migration 0071)" : undefined}>
              <FolderPlus size={14} /> New folder
            </button>
            <button onClick={() => setCreating(true)} className={pageBtnB} title="From a template, blank, or written by AI (AI Templates)">
              <FilePlus2 size={14} /> Create document
            </button>
            {addButton}
          </div>
        )}
      </div>

      {error && (
        <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-700">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700 flex-shrink-0" aria-label="Dismiss">
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>
      )}
      {notice && (
        <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-[#EBEAE7] bg-[#F3F2F0] px-4 py-3 text-[13.5px]">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-muted hover:text-ink flex-shrink-0" aria-label="Dismiss">
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>
      )}

      <input
        ref={versionInput}
        type="file"
        accept={ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => onVersionFile(e.target.files?.[0])}
      />

      <div className={frameOuter}>
        <div className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-2.5">
          {fixedMatterId && !q && (folders.length > 0 || folderAt) ? (
            // The folder path: click a step to go back up (documents can be dropped on it too).
            <span className="flex items-center gap-1 flex-wrap min-w-0 text-[13px]">
              <button
                onClick={() => setFolderAt(null)}
                {...dropProps(null)}
                className={`${frameTitle} hover:text-ink rounded-md px-1 -mx-1 ${dropOn === "root" ? "bg-[#E8F6EE] text-ink" : ""}`}
              >
                <FileText size={15} strokeWidth={1.75} />
                Documents
              </button>
              {folderPath(folderAt).map((f, i, arr) => (
                <span key={f.id} className="flex items-center gap-1">
                  <ChevronRight size={13} className="text-muted" />
                  <button
                    onClick={() => setFolderAt(f.id)}
                    {...dropProps(f.id)}
                    className={`rounded-md px-1.5 py-0.5 ${i === arr.length - 1 ? "font-semibold text-ink" : "text-muted hover:text-ink"} ${dropOn === f.id ? "bg-[#E8F6EE]" : ""}`}
                  >
                    {f.name}
                  </button>
                </span>
              ))}
              {!loading && allIn && <span className="text-muted ml-1">· {shown.length}</span>}
              {!loading && !allIn && <Loader2 size={12} className="animate-spin text-muted ml-1.5 inline" aria-label="Loading the rest" />}
            </span>
          ) : (
            <span className={frameTitle}>
              <FileText size={15} strokeWidth={1.75} />
              Documents{loading || !allIn ? "" : ` · ${shown.length}`}
              {!loading && !allIn && <Loader2 size={12} className="animate-spin text-muted ml-1.5 inline" aria-label="Loading the rest" />}
            </span>
          )}
        </div>
        {loading ? (
          <div className={`${frameInner} py-14 text-center text-[14px] text-muted`}>Loading documents…</div>
        ) : docs.length === 0 && folders.length === 0 ? (
          <div className={`${frameInner} py-14 text-center flex flex-col items-center`}>
            <FileText size={22} strokeWidth={1.5} className="text-muted mx-auto mb-3" />
            <div className="text-[14.5px] font-medium">No documents {matterId ? "on this matter " : ""}yet</div>
            <div className="text-[13px] text-muted mt-1 mb-5">{ACCEPTED_SUMMARY}.</div>
            {addButton}
          </div>
        ) : q && shown.length === 0 ? (
          <div className={`${frameInner} py-14 text-center`}>
            <div className="text-[14.5px] font-medium">No documents match “{query.trim()}”</div>
            <button onClick={() => setQuery("")} className={`${beigeBtn} mx-auto mt-4`}>
              Clear search
            </button>
          </div>
        ) : (
          <div className={`${frameInner} p-2 flex flex-col gap-1.5`}>
            {/* Column headings (click to sort) */}
            <div className="flex items-center gap-3 px-4 pt-1 pb-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted">
              <span className="w-4" />
              <span className="w-4" />
              {(
                [
                  ["name", "Name", "flex-1 min-w-[220px] text-left"],
                  ["staff", "Staff", "w-12 text-center ml-auto"],
                  ["created", "Added", "w-[104px] text-left"],
                  ["modified", "Modified", "w-[104px] text-left"],
                ] as const
              ).map(([k, label, cls]) => (
                <button
                  key={k}
                  onClick={() => setSortBy((s) => ({ key: k, desc: s.key === k ? !s.desc : k !== "name" && k !== "staff" }))}
                  className={`${cls} hover:text-ink flex items-center gap-1 ${k === "staff" ? "justify-center" : ""}`}
                  title={`Sort by ${label.toLowerCase()}`}
                >
                  {label}
                  {sortBy.key === k && <span aria-hidden>{sortBy.desc ? "↓" : "↑"}</span>}
                </button>
              ))}
              <span className="w-8" />
            </div>
            {/* Folders inside the open folder. */}
            {fixedMatterId &&
              !q &&
              folders
                .filter((f) => f.parentId === folderAt)
                .map((f) => (
                  <div
                    key={f.id}
                    draggable
                    onDragStart={() => setDragDoc(`folder:${f.id}`)}
                    onDragEnd={() => (setDragDoc(null), setDropOn(null))}
                    {...dropProps(f.id)}
                    className={`group/folder flex items-center gap-3 px-4 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                      dropOn === f.id ? "bg-[#E8F6EE] border-[#B9D6B2]" : "bg-[#FCFCFC] border-[#EBEAE7] hover:bg-[#F1F0EE]"
                    }`}
                    onClick={() => setFolderAt(f.id)}
                  >
                    <span className="w-4" />
                    <Folder size={17} strokeWidth={1.75} className="text-[#B08B3E] flex-shrink-0" />
                    <span className="text-[14px] font-medium truncate">{f.name}</span>
                    <span className="text-[12px] text-muted">
                      {inFolder(f.id)} {inFolder(f.id) === 1 ? "document" : "documents"}
                      {(() => {
                        const n = folders.filter((x) => x.parentId === f.id).length;
                        return n ? ` · ${n} ${n === 1 ? "folder" : "folders"}` : "";
                      })()}
                    </span>
                    <span className="ml-auto flex items-center gap-1 opacity-0 group-hover/folder:opacity-100 focus-within:opacity-100">
                      <button onClick={(e) => (e.stopPropagation(), void renameFolder(f))} className="w-7 h-7 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-white" title="Rename" aria-label={`Rename ${f.name}`}>
                        <Pencil size={13} />
                      </button>
                      <button onClick={(e) => (e.stopPropagation(), void removeFolder(f))} className="w-7 h-7 rounded-full flex items-center justify-center text-muted hover:text-[#B42318] hover:bg-white" title="Delete folder (keeps what's inside)" aria-label={`Delete ${f.name}`}>
                        <Trash2 size={13} />
                      </button>
                    </span>
                  </div>
                ))}
            {fixedMatterId && !q && shown.length === 0 && !folders.some((f) => f.parentId === folderAt) && (
              <div className="py-10 text-center text-[13.5px] text-muted">
                This folder is empty. Drag documents here, or use Add document to add files straight into it.
              </div>
            )}
            {shown.map((d) => {
              const latest = d.versions[0];
              const type = typeOf(latest);
              const open = expanded === d.id;
              const working = busy === d.id;
              return (
                <div
                  key={d.id}
                  draggable={!!fixedMatterId && folders.length > 0}
                  onDragStart={() => setDragDoc(d.id)}
                  onDragEnd={() => (setDragDoc(null), setDropOn(null))}
                  className={`rounded-xl border transition-colors ${open ? "bg-[#F1F0EE] border-[#E6E4E0]" : "bg-[#FCFCFC] border-[#EBEAE7] hover:bg-[#F1F0EE]"} ${dragDoc === d.id ? "opacity-60" : ""}`}
                >
                  <div className="flex items-center gap-3 px-4 py-3 flex-wrap">
                    <button
                      onClick={() => setExpanded(open ? null : d.id)}
                      className="text-muted hover:text-ink"
                      aria-label={open ? "Hide versions" : "Show versions"}
                    >
                      {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>
                    <TypeIcon type={type} />
                    <div className="flex-1 min-w-[220px]">
                      <div className="flex items-center gap-2 min-w-0">
                        {renaming?.id === d.id ? (
                          <span className="flex items-center gap-1.5 flex-1 min-w-0">
                            <input
                              autoFocus
                              value={renaming.value}
                              onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void saveName(d);
                                if (e.key === "Escape") setRenaming(null);
                              }}
                              disabled={!!renaming.busy}
                              aria-label="Document name"
                              className="flex-1 min-w-[180px] max-w-[520px] bg-white border border-[#C4C0B8] rounded-lg px-2.5 py-1 text-[14px] outline-none"
                            />
                            <button onClick={() => void aiName(d)} disabled={!!renaming.busy} title="Let the AI suggest a name from the first page" className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F3F2F0] hover:bg-[#E7E5E1] text-[12.5px] font-medium disabled:opacity-60 flex-shrink-0">
                              {renaming.busy === "ai" ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} AI name
                            </button>
                            <button onClick={() => void saveName(d)} disabled={!!renaming.busy || !renaming.value.trim()} className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-ink text-white text-[12.5px] font-medium disabled:opacity-60 flex-shrink-0">
                              {renaming.busy === "save" ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save
                            </button>
                            <button onClick={() => setRenaming(null)} disabled={!!renaming.busy} aria-label="Close" className="w-6 h-6 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-[#E7E5E1] flex-shrink-0">
                              <X size={13} />
                            </button>
                          </span>
                        ) : (
                          <>
                            <span className="text-[14.5px] font-medium truncate">{d.title}</span>
                            <button onClick={() => setRenaming({ id: d.id, value: d.title, busy: null, error: null })} title="Rename" aria-label={`Rename ${d.title}`} className="w-6 h-6 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-[#E7E5E1] flex-shrink-0">
                              <Pencil size={12} />
                            </button>
                            <button onClick={() => void aiName(d, true)} title="AI name: suggest a name from the first page (uses AI credits)" aria-label={`AI name for ${d.title}`} className="w-6 h-6 rounded-full flex items-center justify-center text-[#7C6CF2] hover:bg-[#EEEBFD] flex-shrink-0">
                              <Sparkles size={12} />
                            </button>
                          </>
                        )}
                        <TypeBadge type={type} />
                        {(() => {
                          const r = reqsFor(d.id).find((x) => x.status !== "cancelled");
                          if (!r) return null;
                          const cls = r.status === "signed" ? "bg-[#CAF0D9]" : r.status === "declined" ? "bg-[#F9B2B3]" : "bg-[#F9E1C0]";
                          const label = STATUS_LABEL[r.status];
                          return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium flex-shrink-0 ${cls}`}><FileSignature size={11} /> {label}</span>;
                        })()}
                      </div>
                      {renaming?.id === d.id && renaming.error && <div className="text-[12.5px] text-[#B42318]">{renaming.error}</div>}
                      {renaming?.id === d.id && renaming.busy === "ai" && <div className="text-[12.5px] text-muted">Reading the first page…</div>}
                      <div className="text-[12.5px] text-muted">
                        {!fixedMatterId && <>{d.matterTitle ?? "Matter"}, </>}
                        {fixedMatterId && q && d.folderId && <>in {folderPath(d.folderId).map((x) => x.name).join(" / ")}, </>}
                        version {latest?.versionNumber ?? 1} of {d.versions.length}, saved {latest ? formatWhen(latest.createdAt) : ""}
                        {latest?.createdByEmail ? ` by ${nameOf(latest.createdByEmail)}` : ""}
                      </div>
                    </div>
                    {latest && (type === "pdf" || type === "docx") && (
                      <button onClick={() => setPreview({ doc: d, versionId: latest.id, versionNumber: latest.versionNumber })} className={beigeBtn}>
                        <Eye size={13} strokeWidth={2} /> Preview
                      </button>
                    )}
                    {latest && type === "pdf" && (
                      <Link href={`/dashboard/power-pdf/${d.id}?version=${latest.id}`} className={blackBtn}>
                        <PenLine size={13} strokeWidth={2} /> Open in Power PDF
                      </Link>
                    )}
                    {latest && type === "pdf" && (
                      <button onClick={() => setSigning({ doc: d, version: latest })} className={beigeBtn}>
                        <FileSignature size={13} strokeWidth={2} /> Send for signature
                      </button>
                    )}
                    {latest && clientOfDoc(d) && (
                      <button onClick={() => setSecureFor(d)} className={beigeBtn} title="Send to the client through the secure client portal">
                        <ShieldCheck size={13} strokeWidth={2} /> Send securely
                      </button>
                    )}
                    {latest && type === "docx" && (
                      <button onClick={() => setConverting({ doc: d, version: latest })} disabled={working} className={blackBtn}>
                        <FileOutput size={13} strokeWidth={2} /> Convert to PDF
                      </button>
                    )}
                    {latest && (
                      <button onClick={() => download(latest)} className={beigeBtn}>
                        <Download size={13} strokeWidth={2} /> Download
                      </button>
                    )}
                    {fixedMatterId && folders.length > 0 && (
                      <span className="relative">
                        <button onClick={() => setMoveOpen(moveOpen === d.id ? null : d.id)} className={beigeBtn} title="Move to a folder">
                          <FolderInput size={13} strokeWidth={2} /> Move
                        </button>
                        {moveOpen === d.id && (
                          <>
                            <div className="fixed inset-0 z-30" onClick={() => setMoveOpen(null)} />
                            <div className="absolute right-0 top-full mt-1 z-40 min-w-[220px] max-h-[300px] overflow-y-auto bg-white rounded-xl border border-[#E8E6E2] p-1.5">
                              <button onClick={() => void moveDocTo(d.id, null)} className="w-full text-left px-3 py-1.5 rounded-lg text-[13px] hover:bg-[#F3F2F0] flex items-center justify-between gap-2">
                                Documents (top level) {(d.folderId ?? null) === null && <Check size={13} />}
                              </button>
                              {[...folders]
                                .map((f) => ({ f, path: folderPath(f.id).map((x) => x.name).join(" / ") }))
                                .sort((a, b) => a.path.localeCompare(b.path))
                                .map(({ f, path }) => (
                                  <button key={f.id} onClick={() => void moveDocTo(d.id, f.id)} className="w-full text-left px-3 py-1.5 rounded-lg text-[13px] hover:bg-[#F3F2F0] flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-1.5 truncate">
                                      <Folder size={13} className="text-[#B08B3E] flex-shrink-0" /> {path}
                                    </span>
                                    {d.folderId === f.id && <Check size={13} />}
                                  </button>
                                ))}
                            </div>
                          </>
                        )}
                      </span>
                    )}
                    {(() => {
                      const by = latest?.createdByEmail ?? null;
                      const first = d.versions[d.versions.length - 1]?.createdByEmail ?? null;
                      const who = nameOf(by);
                      const tip = [who ? `Last saved by ${who}` : "", first && first !== by ? `added by ${nameOf(first)}` : ""].filter(Boolean).join(" · ");
                      return (
                        <>
                          <span className="w-12 flex justify-center" title={tip || undefined}>
                            {by ? (
                              <span className="w-8 h-8 rounded-full bg-white border border-[#E8E6E2] text-[11px] font-semibold text-muted flex items-center justify-center">{initialsFor(who, by)}</span>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </span>
                          <span className="w-[104px] text-[12.5px] whitespace-nowrap" title={`Added to LawPower ${new Date(createdOf(d)).toLocaleString()}`}>
                            {shortDay(createdOf(d))}
                          </span>
                          <span
                            className="w-[104px] text-[12.5px] whitespace-nowrap"
                            title={
                              d.versions[0]?.fileModifiedAt
                                ? `File last modified ${new Date(modifiedOf(d)).toLocaleString()} (on the computer it was uploaded from)`
                                : `Saved in LawPower ${new Date(modifiedOf(d)).toLocaleString()}`
                            }
                          >
                            {shortDay(modifiedOf(d))}
                          </span>
                        </>
                      );
                    })()}
                    <button
                      onClick={() => remove(d)}
                      disabled={working}
                      title="Delete document"
                      aria-label={`Delete ${d.title}`}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-red-600 hover:bg-white transition-colors disabled:opacity-50"
                    >
                      {working ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={15} strokeWidth={1.75} />}
                    </button>
                  </div>
                  {latest && type === "doc" && (
                    <div className="px-4 -mt-1 pb-3 pl-[64px] text-[12.5px] text-muted">
                      Older Word format (.doc). To edit it in Power PDF, open it in Word, save it as .docx or PDF, and upload that as a new
                      version.
                    </div>
                  )}
                  {open && reqsFor(d.id).length > 0 && (
                    <div className="px-4 pb-2 pl-[64px]">
                      <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted mb-1.5">Signature requests</div>
                      <div className="border border-[#E9E7E4] rounded-xl divide-y divide-[#EBEAE7] bg-white mb-2">
                        {reqsFor(d.id).map((r) => (
                          <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 flex-wrap text-[13px]">
                            <span className="font-medium">{r.signerName}</span>
                            <span className="text-muted">{r.signerEmail}</span>
                            <span className="text-muted flex-1 min-w-[200px]">
                              {STATUS_LABEL[r.status]}
                              {r.status === "signed" && r.signedAt ? ` ${formatWhen(r.signedAt)}` : r.status === "declined" && r.declineReason ? `: ${r.declineReason}` : ` · sent ${formatWhen(r.createdAt)}`}
                            </span>
                            {(r.status === "sent" || r.status === "viewed") && (
                              <>
                                <button onClick={() => signAction(r, "renew")} className="text-[12.5px] font-medium text-muted hover:text-ink flex items-center gap-1" title="Create and copy a fresh link">
                                  <Copy size={12} /> New link
                                </button>
                                <button onClick={() => signAction(r, "cancel")} className="text-[12.5px] font-medium text-muted hover:text-red-700">Cancel</button>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {open && (
                    <div className="px-4 pb-4 pl-[64px]">
                      <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted mb-1.5">Versions</div>
                      <div className="border border-[#E9E7E4] rounded-xl divide-y divide-[#EBEAE7] bg-white">
                        {d.versions.map((v) => {
                          const vt = typeOf(v);
                          return (
                            <div key={v.id} className="flex items-center gap-3 px-4 py-2.5 flex-wrap text-[13px]">
                              <span className="font-medium w-[34px]">v{v.versionNumber}</span>
                              <TypeBadge type={vt} />
                              <span className="flex-1 min-w-[220px] text-muted">
                                {v.note || (v.versionNumber === 1 ? "Original upload" : "Edited")}. {formatWhen(v.createdAt)}
                                {v.createdByEmail ? `, ${v.createdByEmail}` : ""}.{" "}
                                {v.fileModifiedAt ? `File modified ${formatWhen(v.fileModifiedAt)}. ` : ""}
                                {vt === "pdf" && v.pageCount > 0 ? `${v.pageCount} ${v.pageCount === 1 ? "page" : "pages"}, ` : ""}
                                {formatSize(v.sizeBytes)}
                              </span>
                              {(vt === "pdf" || vt === "docx") && (
                                <button
                                  onClick={() => setPreview({ doc: d, versionId: v.id, versionNumber: v.versionNumber })}
                                  className="text-[12.5px] font-medium text-muted hover:text-ink underline underline-offset-2"
                                >
                                  Preview
                                </button>
                              )}
                              {vt === "pdf" && (
                                <Link
                                  href={`/dashboard/power-pdf/${d.id}?version=${v.id}`}
                                  className="text-[12.5px] font-medium text-muted hover:text-ink underline underline-offset-2"
                                >
                                  Open
                                </Link>
                              )}
                              {vt === "docx" && (
                                <button
                                  onClick={() => setConverting({ doc: d, version: v })}
                                  className="text-[12.5px] font-medium text-muted hover:text-ink underline underline-offset-2"
                                >
                                  Convert to PDF
                                </button>
                              )}
                              <button
                                onClick={() => download(v)}
                                className="text-muted hover:text-ink"
                                aria-label={`Download version ${v.versionNumber}`}
                                title="Download"
                              >
                                <Download size={14} strokeWidth={1.75} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      <button
                        onClick={() => {
                          versionTarget.current = d;
                          versionInput.current?.click();
                        }}
                        disabled={working}
                        className={`${beigeBtn} mt-3`}
                      >
                        {working ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} strokeWidth={2} />}
                        Upload new version
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {adding && (
        <AddDocumentModal
          matters={matters}
          mattersLoaded={mattersLoaded}
          fixedMatterId={fixedMatterId}
          initialMatterId={matterFilter}
          folderId={folderAt}
          folderName={folderAt ? folders.find((f) => f.id === folderAt)?.name ?? null : null}
          onClose={() => setAdding(false)}
        />
      )}
      {creating && fixedMatterId && matters.find((m) => m.id === fixedMatterId) && (
        <CreateDocumentModal
          matter={matters.find((m) => m.id === fixedMatterId)!}
          matters={matters}
          onClose={() => setCreating(false)}
          onCreated={() => void reload()}
        />
      )}
      {preview && (
        <PdfPreview
          documentId={preview.doc.id}
          versionId={preview.versionId}
          title={preview.doc.title}
          subtitle={`${preview.doc.matterTitle ?? ""}${preview.doc.matterTitle ? " · " : ""}version ${preview.versionNumber} of ${preview.doc.versions.length}`}
          word={(() => {
            const v = preview.doc.versions.find((x) => x.id === preview.versionId);
            if (!v || typeOf(v) !== "docx") return undefined;
            return { onConvert: () => (setPreview(null), setConverting({ doc: preview.doc, version: v })) };
          })()}
          onClose={() => setPreview(null)}
        />
      )}
      {secureFor && (() => {
        const m = matters.find((x) => x.id === secureFor.matterId);
        const c = clientOfDoc(secureFor);
        if (!m) return null;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={() => setSecureFor(null)}>
            <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Send securely" className="bg-cream rounded-3xl w-full max-w-[640px] max-h-[90vh] overflow-y-auto p-4">
              <div className="flex items-center justify-between px-1 pb-3">
                <div className="text-[15px] font-semibold">Send securely to {c?.name ?? "client"}</div>
                <button onClick={() => setSecureFor(null)} aria-label="Close" className="text-muted hover:text-ink">
                  <X size={18} strokeWidth={1.75} />
                </button>
              </div>
              <SecureMessages matter={m} client={c} preselect={[secureFor.id]} compact />
            </div>
          </div>
        );
      })()}
      {signing && (
        <SendForSignature
          documentId={signing.doc.id}
          versionId={signing.version.id}
          title={signing.doc.title}
          matterId={signing.doc.matterId}
          defaultSigner={signerFor(signing.doc)}
          onClose={() => {
            setSigning(null);
            setSignTick((n) => n + 1);
            reload();
          }}
          onSent={() => setSignTick((n) => n + 1)}
        />
      )}
      {converting && (
        <ConvertModal
          title={converting.doc.title}
          fromVersion={converting.version.versionNumber}
          nextVersion={(converting.doc.versions[0]?.versionNumber ?? 0) + 1}
          onClose={() => setConverting(null)}
          onConvert={() => convert(converting.doc, converting.version)}
        />
      )}
    </div>
  );
}

// ── Add document ──────────────────────────────────────────────────────────

type Pending = { file: File; status: "waiting" | "uploading" | "done" | "error"; error?: string };

function AddDocumentModal({
  matters,
  mattersLoaded,
  fixedMatterId,
  initialMatterId,
  folderId,
  folderName,
  onClose,
}: {
  matters: { id: string; title: string }[];
  mattersLoaded: boolean;
  fixedMatterId?: string;
  initialMatterId: string;
  folderId?: string | null; // the folder open in the Documents tab (uploads go in it)
  folderName?: string | null;
  onClose: () => void;
}) {
  const [matterId, setMatterId] = useState(fixedMatterId ?? initialMatterId);
  const [files, setFiles] = useState<Pending[]>([]);
  const running = false; // uploads now run in the background (see BackgroundUploads)
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !running && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, onClose]);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const incoming = [...list].map((file) => ({ file, status: "waiting" as const }));
    setFiles((cur) => [...cur.filter((p) => p.status !== "done"), ...incoming]);
    if (input.current) input.current.value = "";
  }

  // Hands the files over to the background uploader and closes, so you can
  // keep working; a small panel at the bottom right shows the progress.
  function upload() {
    if (!matterId) {
      setError("Choose the matter these documents belong to.");
      return;
    }
    const title = matters.find((m) => m.id === matterId)?.title ?? "Matter";
    enqueueUploads(matterId, title, files.filter((p) => p.status !== "done").map((p) => p.file), fixedMatterId ? folderId ?? null : null);
    onClose();
  }

  const waiting = files.filter((p) => p.status !== "done").length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 py-8" onClick={() => !running && onClose()}>
      <div className="bg-cream rounded-2xl w-full max-w-[540px] p-7 " onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-5">
          <div>
            <h2 className="text-[20px] font-semibold">Add documents</h2>
            <p className="text-[13px] text-muted mt-0.5">
              {ACCEPTED_SUMMARY}.{fixedMatterId && folderName ? <> They go into the folder <b className="text-ink font-medium">{folderName}</b>.</> : null}
            </p>
          </div>
          <button onClick={onClose} disabled={running} className="text-muted hover:text-ink disabled:opacity-40" aria-label="Close">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        {!fixedMatterId && (
          <div className="mb-4">
            <div className="text-[13px] font-medium mb-1.5">Matter</div>
            <SelectBox label="Matter" value={matterId} onChange={setMatterId}>
              <option value="">{mattersLoaded && matters.length === 0 ? "No matters yet" : "Choose a matter"}</option>
              {matters.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </SelectBox>
            {mattersLoaded && matters.length === 0 && (
              <div className="text-[12.5px] text-muted mt-1.5">
                Every document is stored on a matter.{" "}
                <Link href="/dashboard/matters" className="underline underline-offset-2 hover:text-ink">
                  Create a matter first
                </Link>
              </div>
            )}
          </div>
        )}

        <input ref={input} type="file" multiple accept={ACCEPT_ATTR} className="hidden" onChange={(e) => addFiles(e.target.files)} />
        <button
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addFiles(e.dataTransfer.files);
          }}
          disabled={running}
          className={`w-full border-2 border-dashed rounded-xl py-8 flex flex-col items-center gap-2 transition-colors ${
            dragging ? "border-ink bg-chip" : "border-line bg-white/60 hover:bg-chip/60"
          }`}
        >
          <FileUp size={22} strokeWidth={1.5} className="text-muted" />
          <span className="text-[14px] font-medium">Drop files here or click to choose</span>
          <span className="text-[12.5px] text-muted">You can add several at once</span>
        </button>

        {files.length > 0 && (
          <div className="mt-4 border border-line rounded-xl divide-y divide-line bg-white/60 max-h-[240px] overflow-y-auto">
            {files.map((p, i) => (
              <div key={`${p.file.name}-${i}`} className="px-3.5 py-2.5 text-[13px]">
                <div className="flex items-center gap-2.5">
                  <span className="flex-1 truncate">{p.file.name}</span>
                  <span className="text-muted text-[12px] flex-shrink-0">{formatSize(p.file.size)}</span>
                  {p.status === "uploading" && <Loader2 size={14} className="animate-spin text-muted" />}
                  {p.status === "done" && <Check size={14} strokeWidth={2} className="text-green-700" />}
                  {(p.status === "waiting" || p.status === "error") && !running && (
                    <button
                      onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}
                      className="text-muted hover:text-ink"
                      aria-label={`Remove ${p.file.name}`}
                    >
                      <X size={14} strokeWidth={1.75} />
                    </button>
                  )}
                </div>
                {p.error && <div className="text-[12px] text-red-700 mt-1">{p.error}</div>}
              </div>
            ))}
          </div>
        )}

        {error && <div className="mt-3 text-[13px] text-red-700">{error}</div>}

        <div className="flex justify-end gap-2 mt-6">
          <button onClick={onClose} disabled={running} className="bg-chip hover:bg-btn px-4 py-2 rounded-full text-[13.5px] font-medium transition-colors disabled:opacity-50">
            Cancel
          </button>
          <button
            onClick={upload}
            disabled={running || waiting === 0}
            className="bg-btn text-ink px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-1.5 hover:bg-btn-hover transition-colors disabled:opacity-50"
          >
            {running ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} strokeWidth={2} />}
            {waiting > 1 ? `Add ${waiting} documents` : "Add document"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Convert Word to PDF ───────────────────────────────────────────────────

function ConvertModal({
  title,
  fromVersion,
  nextVersion,
  onClose,
  onConvert,
}: {
  title: string;
  fromVersion: number;
  nextVersion: number;
  onClose: () => void;
  onConvert: () => Promise<void>;
}) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setRunning(true);
    setError(null);
    try {
      await onConvert();
    } catch (e) {
      setError(e instanceof UploadError ? e.message : "The conversion failed. Please try again.");
      setRunning(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 py-8" onClick={() => !running && onClose()}>
      <div className="bg-cream rounded-2xl w-full max-w-[500px] p-7 " onClick={(e) => e.stopPropagation()}>
        <h2 className="text-[20px] font-semibold mb-2">Convert to PDF</h2>
        <p className="text-[14px] text-muted mb-3">
          A PDF copy of <span className="text-ink font-medium">{title}</span> is saved as version {nextVersion} and opened in Power PDF,
          where you can edit and sign it. The Word file stays as version {fromVersion}.
        </p>
        <p className="text-[13px] text-muted mb-5">
          Text, headings, lists, tables and images are kept. Word’s exact fonts, colors, alignment, headers and footers aren’t. For an exact
          copy, use Save as PDF in Word and upload that PDF instead.
        </p>
        {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-700">{error}</div>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} disabled={running} className="bg-chip hover:bg-btn px-4 py-2 rounded-full text-[13.5px] font-medium transition-colors disabled:opacity-50">
            Cancel
          </button>
          <button
            onClick={go}
            disabled={running}
            className="bg-btn text-ink px-4 py-2 rounded-full text-[13.5px] font-medium flex items-center gap-1.5 hover:bg-btn-hover transition-colors disabled:opacity-60"
          >
            {running ? <Loader2 size={14} className="animate-spin" /> : <FileOutput size={14} strokeWidth={2} />}
            {running ? "Converting…" : "Convert and open in Power PDF"}
          </button>
        </div>
      </div>
    </div>
  );
}
