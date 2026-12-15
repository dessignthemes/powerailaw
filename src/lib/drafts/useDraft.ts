"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Drafts saved as you type (about 1.5 s after you stop), and when the window
// closes, so nothing is lost; Save draft saves straight away. Each person's
// drafts are their own (see lib/data/drafts.ts, migration 0095).

export type DraftKind = "email" | "portal" | "text" | "document";

// A short, safe draft key: kind:matter:context (long ids like an email's are hashed).
export function draftKey(kind: DraftKind, matterId: string | null | undefined, context = "new") {
  let h = 2166136261;
  for (let i = 0; i < context.length; i++) h = Math.imul(h ^ context.charCodeAt(i), 16777619);
  const ctx = /^[A-Za-z0-9_-]{1,40}$/.test(context) ? context : `h${(h >>> 0).toString(36)}`;
  return `${kind}:${matterId || "none"}:${ctx}`;
}

export const savedTime = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

type Opts<T> = {
  key: string | null; // null: no drafts here
  kind: DraftKind;
  matterId?: string | null;
  title: string; // shown in the drafts list
  data: T;
  empty: boolean; // nothing worth keeping (the draft is removed)
  paused?: boolean; // not saving for now (e.g. not on the writing screen)
  onLoad: (data: T | null, savedAt: string | null) => void; // the saved draft for this key (null: none)
};

export function useDraft<T>({ key, kind, matterId, title, data, empty, paused = false, onLoad }: Opts<T>) {
  const [status, setStatus] = useState<"off" | "loading" | "idle" | "saving" | "saved" | "error">(key ? "loading" : "off");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [setup, setSetup] = useState<string | null>(null);
  const loadRef = useRef(onLoad);
  useEffect(() => {
    loadRef.current = onLoad;
  });
  // What's on screen, and what was last saved, for this key.
  const now = useRef({ key, kind, matterId, title, data, empty });
  useEffect(() => {
    now.current = { key, kind, matterId, title, data, empty };
  });
  const ready = useRef<string | null>(null); // the key whose draft has been loaded
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  });
  const last = useRef<string>(""); // the last saved (or loaded) content
  const exists = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const snapshot = (c: typeof now.current) => JSON.stringify({ t: c.title, d: c.data });

  const write = useCallback(async (c: typeof now.current, keepalive = false): Promise<boolean> => {
    if (!c.key) return false;
    const snap = snapshot(c);
    try {
      if (c.empty) {
        if (!exists.current) return true;
        await fetch(`/api/drafts?key=${encodeURIComponent(c.key)}`, { method: "DELETE", keepalive });
        exists.current = false;
        last.current = snap;
        setSavedAt(null);
        setStatus("idle");
        return true;
      }
      if (!keepalive) setStatus("saving");
      const r = await fetch("/api/drafts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: c.key, kind: c.kind, matterId: c.matterId ?? null, title: c.title, data: c.data }),
        keepalive,
      });
      const d = (await r.json().catch(() => ({}))) as { updatedAt?: string; error?: string; code?: string };
      if (!r.ok) {
        if (d.code === "setup_required") setSetup(d.error ?? "Drafts need a database update (0095).");
        setStatus("error");
        return false;
      }
      exists.current = true;
      last.current = snap;
      setSavedAt(d.updatedAt ?? new Date().toISOString());
      setStatus("saved");
      return true;
    } catch {
      setStatus("error");
      return false;
    }
  }, []);

  // Load this key's draft; on leaving the key (or closing), save what's pending.
  useEffect(() => {
    if (!key) return;
    let live = true;
    ready.current = null;
    exists.current = false;
    fetch(`/api/drafts?key=${encodeURIComponent(key)}`)
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as { draft?: { title: string; data: T; updatedAt: string } | null; error?: string; code?: string };
        if (!live) return;
        if (d.code === "setup_required") {
          setSetup(d.error ?? "Drafts need a database update (0095).");
          setStatus("off");
          loadRef.current(null, null);
          return;
        }
        const draft = r.ok ? d.draft ?? null : null;
        exists.current = !!draft;
        loadRef.current(draft ? draft.data : null, draft ? draft.updatedAt : null);
        setSavedAt(draft?.updatedAt ?? null);
        // Remember the loaded content (as the component will show it) once it has re-rendered.
        setTimeout(() => {
          if (!live) return;
          last.current = snapshot(now.current);
          ready.current = key;
          setStatus(draft ? "saved" : "idle");
        }, 0);
      })
      .catch(() => {
        if (!live) return;
        loadRef.current(null, null);
        ready.current = key;
        setStatus("idle");
      });
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
      const c = { ...now.current, key };
      if (ready.current === key && !pausedRef.current && snapshot(c) !== last.current) void write(c, true);
      ready.current = null;
    };
  }, [key, write]);

  // Save about 1.5 s after the last change.
  const snap = JSON.stringify({ t: title, d: data });
  useEffect(() => {
    if (!key || ready.current !== key || setup) return;
    if (snap === last.current) return;
    // Pausing (e.g. leaving the writing screen): save what's pending now.
    if (paused) {
      void write(now.current);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void write(now.current), 1500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [snap, key, setup, paused, write]);

  // Save draft: straight away.
  const saveNow = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    return write({ ...now.current, empty: false });
  }, [write]);

  // Sent (or thrown away): the draft is removed.
  const discard = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    const k = now.current.key;
    ready.current = null; // nothing more is saved for this key
    if (!k) return;
    exists.current = false;
    setSavedAt(null);
    setStatus("idle");
    await fetch(`/api/drafts?key=${encodeURIComponent(k)}`, { method: "DELETE" }).catch(() => undefined);
    // The box (cleared after sending) can start a new draft.
    setTimeout(() => {
      if (now.current.key !== k) return;
      last.current = snapshot(now.current);
      ready.current = k;
    }, 0);
  }, []);

  return { status, savedAt, setup, saveNow, discard };
}
