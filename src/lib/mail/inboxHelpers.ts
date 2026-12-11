import type { MailFolder, MailProvider, MailSummary } from "@/lib/mail/types";

// The Inbox's little helpers: choices remembered in this browser (favourite folders,
// emails opened here, the folder list), and how dates and sizes are written.

export const favKey = (p: MailProvider) => `lawpower.inbox.favorites.${p}`;
export function readPref(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // private mode etc.: preference just won't persist
  }
}

// Emails opened here are remembered in this browser too, so they stay read
// straight away (the server also records them once migration 0016 has run).
export const openedKey = (p: MailProvider) => `lawpower.inbox.opened.${p}`;
export function openedIds(p: MailProvider): Set<string> {
  try {
    return new Set(JSON.parse(readPref(openedKey(p)) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
export function rememberOpened(p: MailProvider, id: string) {
  const ids = [...openedIds(p)].filter((x) => x !== id);
  ids.push(id);
  writePref(openedKey(p), JSON.stringify(ids.slice(-1500)));
}
// "Mark as unread": this browser forgets it was opened too.
export function forgetOpened(p: MailProvider, id: string) {
  writePref(openedKey(p), JSON.stringify([...openedIds(p)].filter((x) => x !== id)));
}
// syncs: the mailbox keeps read / unread itself (Outlook / Gmail is the source of truth).
export function withOpened(p: MailProvider, list: MailSummary[], syncs = false) {
  if (syncs) return list;
  const opened = openedIds(p);
  return opened.size ? list.map((m) => (m.unread && opened.has(m.id) ? { ...m, unread: false } : m)) : list;
}

// The last folder list is kept for this browser session, so it shows at once
// when you come back and stays visible if Outlook or Gmail is slow to answer.
export const foldersKey = (p: MailProvider) => `lawpower.inbox.folders.${p}`;
export function cachedFolders(p: MailProvider | null): MailFolder[] {
  if (!p || typeof window === "undefined") return [];
  try {
    return JSON.parse(window.sessionStorage.getItem(foldersKey(p)) ?? "[]") as MailFolder[];
  } catch {
    return [];
  }
}
export function cacheFolders(p: MailProvider, folders: MailFolder[]) {
  try {
    window.sessionStorage.setItem(foldersKey(p), JSON.stringify(folders));
  } catch {
    // storage full or blocked: the list just loads fresh next time
  }
}

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.error ?? "Something went wrong."), { code: data?.code });
  return data as T;
}

export function when(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function sizeLabel(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

