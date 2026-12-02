import { SUGGESTED_CODES } from "@/lib/matters/numbering";

// The firm's document library (shared by the Documents page and the matter's
// "From the firm library" window).

export type LibraryFolder = { id: string; name: string; position: number };
export type LibraryItem = {
  id: string;
  kind: "file" | "template"; // file = an uploaded Word/PDF used as it is; template = a fill-in template (AI Templates)
  name: string;
  description: string;
  folderId: string | null;
  matterTypes: string[]; // REP, RES… (none = every matter type)
  fileType: string; // pdf, docx… ; "template" for a text fill-in template
  sizeBytes: number;
  updatedAt: string;
};

// Matter types to tag with: the usual codes, plus any the firm's matters use.
export function matterTypeOptions(used: (string | null | undefined)[] = []): { code: string; label: string }[] {
  const out = new Map<string, string>();
  for (const list of Object.values(SUGGESTED_CODES)) for (const c of list) if (!out.has(c.code)) out.set(c.code, c.label);
  for (const u of used) {
    const c = (u ?? "").toUpperCase();
    if (/^[A-Z][A-Z0-9]{1,5}$/.test(c) && !out.has(c)) out.set(c, c);
  }
  return [...out.entries()].map(([code, label]) => ({ code, label }));
}

// The matter type of a matter: its code, or the start of its number (REP-2026-0001 → REP).
export function matterTypeOf(m: { matterCode?: string | null; matterNumber?: string | null; title?: string }): string {
  const code = (m.matterCode ?? "").toUpperCase();
  if (code) return code;
  const n = m.matterNumber ?? m.title?.toUpperCase().match(/\b([A-Z][A-Z0-9]{1,5})-\d{4}-\d{3,}\b/)?.[0] ?? "";
  return n.split("-")[0]?.toUpperCase() ?? "";
}

// Fits this matter type (untagged documents fit every matter).
export const fitsType = (item: LibraryItem, type: string) => !item.matterTypes.length || (!!type && item.matterTypes.includes(type));
