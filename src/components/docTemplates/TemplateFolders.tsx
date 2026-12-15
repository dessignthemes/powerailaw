"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderOpen, FolderPlus, FolderInput, Check, Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import ClickAway from "@/components/ClickAway";
import { matterTypeOptions } from "@/lib/library/types";

// Folders and subfolders on AI Templates (RES → Closing letters…), holding
// document templates and workflow checklists. Each template's menu also says
// which matter types it's offered in (the firm library's tags: a RES-tagged
// template is the one a RES matter is offered under Create document).

export type FolderNode = { id: string; parentId: string | null; name: string; position: number };
type Data = { folders: FolderNode[]; placed: { doc: Record<string, string>; workflow: Record<string, string> } };
type Kind = "doc" | "workflow";

const readJson = async (r: Response) => {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error || "Something went wrong. Please try again.");
  return d;
};

export function useTemplateFolders(reload: number, usedTypes: string[]) {
  const [data, setData] = useState<Data | null>(null);
  const [setup, setSetup] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tags, setTags] = useState<Record<string, string[]> | null>(null); // doc template → matter types

  useEffect(() => {
    let live = true;
    fetch("/api/template-folders")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!live) return;
        if (r.status === 503) setSetup((d as { error?: string }).error ?? "Template folders need a one-time database update (0094).");
        else if (r.ok) {
          setData(d as Data);
          setSetup(null);
        }
      })
      .catch(() => {});
    fetch("/api/library")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: { id: string; kind: string; matterTypes?: string[] }[] } | null) => {
        if (!live || !d) return;
        const map: Record<string, string[]> = {};
        for (const it of d.items ?? []) if (it.kind === "template") map[it.id] = it.matterTypes ?? [];
        setTags(map);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [reload]);

  const options = useMemo(() => matterTypeOptions(usedTypes), [usedTypes]);

  const call = useCallback(async (url: string, method: string, body?: unknown) => {
    setError(null);
    try {
      const d = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(readJson);
      setData(d as Data);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }, []);

  const place = useCallback(
    (kind: Kind, id: string, folderId: string | null) => {
      // Shown straight away; saved behind.
      setData((d) => {
        if (!d) return d;
        const list = { ...d.placed[kind] };
        if (folderId) list[id] = folderId;
        else delete list[id];
        return { ...d, placed: { ...d.placed, [kind]: list } };
      });
      return call("/api/template-folders", "POST", { action: "place", kind, id, folderId });
    },
    [call]
  );

  const setMatterTypes = useCallback(
    async (id: string, next: string[]) => {
      if (!tags) return;
      const before = tags[id] ?? [];
      setTags({ ...tags, [id]: next });
      try {
        await fetch(`/api/library/items/template/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ matterTypes: next }) }).then(readJson);
      } catch (e) {
        setTags((t) => (t ? { ...t, [id]: before } : t));
        setError((e as Error).message);
      }
    },
    [tags]
  );

  return { data, setup, error, setError, call, place, tags, setMatterTypes, options, usedTypes };
}
export type FoldersCtx = ReturnType<typeof useTemplateFolders>;

// Folders in tree order, with their depth (for menus).
function flatTree(folders: FolderNode[]): { f: FolderNode; depth: number }[] {
  const out: { f: FolderNode; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const f of folders.filter((x) => x.parentId === parent).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))) {
      out.push({ f, depth });
      if (depth < 10) walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// The folder button on a template: move it to a folder; for document templates, the matter types it's offered in.
export function Mover({ ctx, kind, id, name }: { ctx: FoldersCtx; kind: Kind; id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const { data, tags, options } = ctx;
  if (!data && !(kind === "doc" && tags)) return null;
  const inFolder = data?.placed[kind][id] ?? null;
  const types = tags?.[id] ?? [];
  return (
    <div className="relative flex-shrink-0">
      <button
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        title="Move to a folder"
        aria-label={`Move ${name} to a folder`}
        className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-ink hover:bg-[#E6E4E0] transition-colors"
      >
        <FolderInput size={14} />
      </button>
      {open && (
        <>
          <ClickAway onClose={() => setOpen(false)} />
          <div className="absolute right-0 top-8 z-50 w-[250px] max-h-[380px] overflow-y-auto bg-white border border-[#E3E0DB] rounded-xl shadow-lg p-1.5">
            {data && (
              <>
                <div className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted">Move to folder</div>
                {data.folders.length === 0 && <div className="px-2.5 pb-2 text-[12.5px] text-muted">No folders yet. Use New folder above.</div>}
                {flatTree(data.folders).map(({ f, depth }) => (
                  <button
                    key={f.id}
                    onClick={() => (void ctx.place(kind, id, f.id), setOpen(false))}
                    style={{ paddingLeft: 10 + depth * 14 }}
                    className="w-full flex items-center gap-2 pr-2.5 py-1.5 rounded-lg hover:bg-[#F3F2F0] text-[13px] text-left"
                  >
                    {inFolder === f.id ? <FolderOpen size={13} className="text-ink" /> : <Folder size={13} className="text-muted" />}
                    <span className={`truncate ${inFolder === f.id ? "font-semibold" : ""}`}>{f.name}</span>
                    {inFolder === f.id && <Check size={12} className="ml-auto" />}
                  </button>
                ))}
                {inFolder && (
                  <button onClick={() => (void ctx.place(kind, id, null), setOpen(false))} className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[#F3F2F0] text-[12.5px] text-muted text-left">
                    Take out of its folder
                  </button>
                )}
              </>
            )}
            {kind === "doc" && tags && (
              <>
                <div className="px-2.5 pt-2.5 pb-1 mt-1 border-t border-[#EFEDEA] text-[11.5px] font-semibold uppercase tracking-wide text-muted">Offer in these matters</div>
                <div className="px-2.5 pb-1.5 text-[11.5px] text-muted">None ticked = every matter type.</div>
                {options.map((o) => {
                  const on = types.includes(o.code);
                  return (
                    <button
                      key={o.code}
                      onClick={() => void ctx.setMatterTypes(id, on ? types.filter((c) => c !== o.code) : [...types, o.code])}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#F3F2F0] text-[13px] text-left"
                    >
                      <span className={`w-4 h-4 rounded border flex items-center justify-center ${on ? "bg-ink border-ink text-white" : "border-[#CFCBC4]"}`}>{on && <Check size={11} />}</span>
                      <span className="font-medium">{o.code}</span>
                      {o.label !== o.code && <span className="text-muted truncate">{o.label}</span>}
                    </button>
                  );
                })}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

type Item = { kind: Kind; id: string; name: string; node: React.ReactNode };

// The folder tree with the templates in each folder.
export function FolderTree({ ctx, items, filtering }: { ctx: FoldersCtx; items: Item[]; filtering: boolean }) {
  const { data, options } = ctx;
  const [closed, setClosed] = useState<string[]>([]);
  const [menu, setMenu] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ mode: "new" | "rename"; id: string | null; value: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (ctx.setup) {
    return <div className="text-[12px] text-muted bg-[#FFF8EE] border border-[#F6D4A6] rounded-lg px-3 py-2 mb-3">{ctx.setup}</div>;
  }
  if (!data) return null;

  const inFolder = (folderId: string) => items.filter((it) => data.placed[it.kind][it.id] === folderId);
  // A folder counts the templates in it and in its subfolders.
  const countIn = (folderId: string): number => inFolder(folderId).length + data.folders.filter((f) => f.parentId === folderId).reduce((n, f) => n + countIn(f.id), 0);

  async function save() {
    if (!edit || !edit.value.trim() || busy) return;
    setBusy(true);
    const ok =
      edit.mode === "new"
        ? await ctx.call("/api/template-folders", "POST", { action: "create", names: edit.value.trim(), parentId: edit.id })
        : await ctx.call(`/api/template-folders/${edit.id}`, "PATCH", { name: edit.value.trim() });
    setBusy(false);
    if (ok) {
      if (edit.mode === "new" && edit.id) setClosed((c) => c.filter((x) => x !== edit.id));
      setEdit(null);
    }
  }
  async function remove(f: FolderNode) {
    const subs = data!.folders.some((x) => x.parentId === f.id);
    if (!window.confirm(`Delete the folder "${f.name}"${subs ? " and its subfolders" : ""}? The templates in it are kept; they just won't be in a folder.`)) return;
    await ctx.call(`/api/template-folders/${f.id}`, "DELETE");
  }

  const nameInput = (
    <div className="flex items-center gap-1.5 py-1">
      <input
        autoFocus
        value={edit?.value ?? ""}
        onChange={(e) => setEdit((x) => (x ? { ...x, value: e.target.value } : x))}
        onKeyDown={(e) => {
          if (e.key === "Enter") void save();
          if (e.key === "Escape") setEdit(null);
        }}
        placeholder={edit?.mode === "new" ? "Folder name" : ""}
        aria-label="Folder name"
        maxLength={120}
        className="flex-1 min-w-0 bg-white border border-[#D1CDC6] rounded-lg px-2.5 py-1.5 text-[13px] outline-none"
      />
      <button onClick={() => void save()} disabled={busy || !edit?.value.trim()} className="px-2.5 py-1.5 rounded-lg bg-ink text-white text-[12.5px] font-medium disabled:opacity-50">
        {busy ? <Loader2 size={13} className="animate-spin" /> : "Save"}
      </button>
      <button onClick={() => setEdit(null)} className="px-2 py-1.5 rounded-lg text-[12.5px] text-muted hover:text-ink">
        Cancel
      </button>
    </div>
  );

  const renderFolder = (f: FolderNode, depth: number): React.ReactNode => {
    const subs = data.folders.filter((x) => x.parentId === f.id).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
    const here = inFolder(f.id);
    const total = countIn(f.id);
    if (filtering && total === 0) return null;
    const isClosed = closed.includes(f.id) && !filtering;
    return (
      <div key={f.id}>
        {edit?.mode === "rename" && edit.id === f.id ? (
          nameInput
        ) : (
          <div className="group flex items-center gap-1 rounded-lg hover:bg-[#F3F2F0]">
            <button onClick={() => setClosed((c) => (c.includes(f.id) ? c.filter((x) => x !== f.id) : [...c, f.id]))} className="flex-1 min-w-0 flex items-center gap-1.5 px-1 py-1 text-[13px] font-semibold text-left">
              {isClosed ? <ChevronRight size={13} className="text-muted flex-shrink-0" /> : <ChevronDown size={13} className="text-muted flex-shrink-0" />}
              {isClosed ? <Folder size={13} className="text-muted flex-shrink-0" /> : <FolderOpen size={13} className="text-muted flex-shrink-0" />}
              <span className="truncate">{f.name}</span>
              <span className="ml-auto text-[12px] font-normal text-muted">{total}</span>
            </button>
            <div className="relative">
              <button onClick={() => setMenu(menu === f.id ? null : f.id)} aria-label={`Folder options for ${f.name}`} className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-ink">
                <MoreHorizontal size={14} />
              </button>
              {menu === f.id && (
                <>
                  <ClickAway onClose={() => setMenu(null)} />
                  <div className="absolute right-0 top-8 z-50 w-[190px] bg-white border border-[#E3E0DB] rounded-xl shadow-lg p-1.5">
                    {depth < 3 && (
                      <button onClick={() => (setMenu(null), setEdit({ mode: "new", id: f.id, value: "" }))} className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#F3F2F0] text-[13px] text-left">
                        <FolderPlus size={13} /> New subfolder
                      </button>
                    )}
                    <button onClick={() => (setMenu(null), setEdit({ mode: "rename", id: f.id, value: f.name }))} className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#F3F2F0] text-[13px] text-left">
                      <Pencil size={13} /> Rename
                    </button>
                    <button onClick={() => (setMenu(null), void remove(f))} className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#FDECEC] text-[13px] text-[#9F1D1D] text-left">
                      <Trash2 size={13} /> Delete folder
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        {!isClosed && (
          <div className="ml-3.5 pl-2 border-l border-[#ECEAE6] flex flex-col gap-1.5 mt-1 mb-1.5">
            {edit?.mode === "new" && edit.id === f.id && nameInput}
            {subs.map((s) => renderFolder(s, depth + 1))}
            {here.map((it) => (
              <div key={`${it.kind}:${it.id}`} className="flex items-center gap-1">
                <div className="flex-1 min-w-0">{it.node}</div>
                <Mover ctx={ctx} kind={it.kind} id={it.id} name={it.name} />
              </div>
            ))}
            {!subs.length && !here.length && !(edit?.mode === "new" && edit.id === f.id) && <div className="text-[12px] text-muted px-1 py-0.5">Empty. Use the folder button on a template to put it here.</div>}
          </div>
        )}
      </div>
    );
  };

  const top = data.folders.filter((f) => !f.parentId).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  // The matter types the firm's matters use (else the usual real estate and probate ones).
  const used = options.filter((o) => ctx.usedTypes.includes(o.code));
  const starter = used.length ? used : options.filter((o) => ["REP", "RES", "PRO"].includes(o.code));

  return (
    <div className="mb-4">
      <div className="flex items-center justify-between mb-1.5">
        <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">Folders</div>
        <button onClick={() => setEdit({ mode: "new", id: null, value: "" })} className="flex items-center gap-1 text-[12px] font-medium text-muted hover:text-ink">
          <FolderPlus size={13} /> New folder
        </button>
      </div>
      {ctx.error && <div className="text-[12.5px] text-[#9F1D1D] bg-[#FDECEC] rounded-lg px-3 py-2 mb-2">{ctx.error}</div>}
      {edit?.mode === "new" && edit.id === null && nameInput}
      {top.length === 0 && !(edit?.mode === "new") && (
        <div className="text-[12.5px] text-muted py-1">
          No folders yet.{" "}
          {starter.length > 0 && (
            <button
              onClick={() => void ctx.call("/api/template-folders", "POST", { action: "create", names: starter.map((o) => (o.label !== o.code ? `${o.code} · ${o.label}` : o.code)) })}
              className="underline hover:text-ink"
            >
              Make one for each matter type ({starter.map((o) => o.code).join(", ")})
            </button>
          )}
        </div>
      )}
      <div className="flex flex-col gap-0.5">{top.map((f) => renderFolder(f, 0))}</div>
    </div>
  );
}
