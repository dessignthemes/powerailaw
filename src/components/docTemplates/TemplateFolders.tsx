"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderInput, Check, Loader2 } from "lucide-react";
import ClickAway from "@/components/ClickAway";
import { matterTypeOptions } from "@/lib/library/types";
import type { DocTemplate } from "@/lib/docTemplates/format";

// "Your templates" on AI Templates, in folders by matter type (RES, REP, PRO…).
// A template's folders are its matter types in the firm library, so a template
// in the RES folder is also the one offered first in RES matters ("From the firm
// library"). A template can sit in several folders; one with none is under
// "Every matter type". Before the library's database update (0081) the list is
// shown without folders.

type Props = {
  templates: DocTemplate[]; // already filtered by search / category
  usedTypes: string[]; // matter types the firm's matters use (REP, RES…)
  reload: number; // changes when the templates were reloaded
  row: (t: DocTemplate) => React.ReactNode;
};

const NONE = "";

export default function TemplateFolders({ templates, usedTypes, reload, row }: Props) {
  const [types, setTypes] = useState<Record<string, string[]> | null>(null);
  const [failed, setFailed] = useState(false);
  const [closed, setClosed] = useState<string[]>([]); // folders folded shut
  const [menu, setMenu] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/library")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("library"))))
      .then((d: { items?: { id: string; kind: string; matterTypes?: string[] }[] }) => {
        if (!live) return;
        const map: Record<string, string[]> = {};
        for (const it of d.items ?? []) if (it.kind === "template") map[it.id] = it.matterTypes ?? [];
        setTypes(map);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [reload]);

  const options = useMemo(() => matterTypeOptions(usedTypes), [usedTypes]);
  const labelOf = (code: string) => {
    const o = options.find((x) => x.code === code);
    return o && o.label !== code ? `${code} · ${o.label}` : code;
  };

  // Folders that have templates, in the usual order (REP, RES, …), then "Every matter type".
  const groups = useMemo(() => {
    if (!types) return [];
    const by = new Map<string, DocTemplate[]>();
    for (const t of templates) {
      const list = types[t.id]?.length ? types[t.id] : [NONE];
      for (const code of list) by.set(code, [...(by.get(code) ?? []), t]);
    }
    const order = options.map((o) => o.code);
    return [...by.entries()].sort(([a], [b]) => {
      if (a === NONE) return 1;
      if (b === NONE) return -1;
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
    });
  }, [types, templates, options]);

  const toggleOpen = (code: string) => setClosed((c) => (c.includes(code) ? c.filter((x) => x !== code) : [...c, code]));

  async function setFolders(id: string, next: string[]) {
    if (!types) return;
    const before = types[id] ?? [];
    setTypes({ ...types, [id]: next });
    setSaving(id);
    setError(null);
    try {
      const r = await fetch(`/api/library/items/template/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matterTypes: next }),
      });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || "The folder couldn't be changed.");
    } catch (e) {
      setTypes((t) => (t ? { ...t, [id]: before } : t));
      setError((e as Error).message);
    } finally {
      setSaving(null);
    }
  }

  // Without the library (not set up yet), the plain list.
  if (failed || !types) {
    return (
      <div className="flex flex-col gap-1.5 mb-4">
        {templates.map((t) => (
          <div key={t.id}>{row(t)}</div>
        ))}
      </div>
    );
  }

  const mover = (t: DocTemplate, groupKey: string) => {
    const mine = types[t.id] ?? [];
    const key = `${groupKey}:${t.id}`;
    return (
      <div className="relative flex-shrink-0">
        <button
          onClick={(e) => {
            e.stopPropagation();
            setMenu(menu === key ? null : key);
          }}
          title="Choose this template's folders"
          aria-label={`Folders for ${t.name}`}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-ink hover:bg-[#E6E4E0] transition-colors"
        >
          {saving === t.id ? <Loader2 size={13} className="animate-spin" /> : <FolderInput size={14} />}
        </button>
        {menu === key && (
          <>
            <ClickAway onClose={() => setMenu(null)} />
            <div className="absolute right-0 top-8 z-50 w-[230px] max-h-[320px] overflow-y-auto bg-white border border-[#E3E0DB] rounded-xl shadow-lg p-1.5">
              <div className="px-2.5 pt-1 pb-1.5 text-[11.5px] text-muted">Show in these folders (and in these matters):</div>
              {options.map((o) => {
                const on = mine.includes(o.code);
                return (
                  <button
                    key={o.code}
                    onClick={() => void setFolders(t.id, on ? mine.filter((c) => c !== o.code) : [...mine, o.code])}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#F3F2F0] text-[13px] text-left"
                  >
                    <span className={`w-4 h-4 rounded border flex items-center justify-center ${on ? "bg-ink border-ink text-white" : "border-[#CFCBC4]"}`}>{on && <Check size={11} />}</span>
                    <span className="font-medium">{o.code}</span>
                    {o.label !== o.code && <span className="text-muted truncate">{o.label}</span>}
                  </button>
                );
              })}
              {mine.length > 0 && (
                <button onClick={() => void setFolders(t.id, [])} className="w-full px-2.5 py-1.5 mt-1 rounded-lg hover:bg-[#F3F2F0] text-[12.5px] text-muted text-left border-t border-[#EFEDEA]">
                  Remove from all folders (every matter type)
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-2 mb-4">
      {error && <div className="text-[12.5px] text-[#9F1D1D] bg-[#FDECEC] rounded-lg px-3 py-2">{error}</div>}
      {groups.map(([code, list]) => {
        const isClosed = closed.includes(code || "_none");
        return (
          <div key={code || "_none"}>
            <button
              onClick={() => toggleOpen(code || "_none")}
              className="w-full flex items-center gap-1.5 px-1 py-1 rounded-lg hover:bg-[#F3F2F0] text-[13px] font-semibold text-left"
            >
              {isClosed ? <ChevronRight size={13} className="text-muted" /> : <ChevronDown size={13} className="text-muted" />}
              <Folder size={13} className="text-muted" />
              <span className="truncate">{code ? labelOf(code) : "Every matter type"}</span>
              <span className="ml-auto text-[12px] font-normal text-muted">{list.length}</span>
            </button>
            {!isClosed && (
              <div className="flex flex-col gap-1.5 mt-1 ml-3">
                {list.map((t) => (
                  <div key={t.id} className="flex items-center gap-1">
                    <div className="flex-1 min-w-0">{row(t)}</div>
                    {mover(t, code || "_none")}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <p className="text-[11.5px] text-muted px-1">
        Use <FolderInput size={11} className="inline -mt-0.5" /> to put a template in the RES, REP… folders. A matter is offered the templates in its type&apos;s folder.
      </p>
    </div>
  );
}
