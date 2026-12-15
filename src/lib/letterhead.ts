import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { DOCUMENTS_BUCKET } from "@/lib/data/documents";
import { checkLetterheadDocx } from "@/lib/docTemplates/letterheadDocx";

// The firm's letterhead (AI Templates → Letterhead): the firm's own Word file
// (its header, footer and page layout are used as they are) or a picture (PNG or
// JPG) put at the top of Word documents made from the templates ticked for it, and of new
// blank / AI-written documents when that's ticked. Kept in storage with a small
// settings file beside it, so no database change is needed.

export type LetterheadSettings = {
  path: string | null; // the Word file or picture in storage
  type: "png" | "jpg" | "docx";
  fileName: string; // as uploaded (Word letterheads)
  width: number; // pixels
  height: number;
  pages: "first" | "all"; // first page only, or every page
  templates: string[]; // template ids that use it
  newDocs: boolean; // new blank and AI-written documents use it
  updatedAt: string | null;
};

export class LetterheadError extends Error {
  constructor(public status: 400 | 413, message: string) {
    super(message);
  }
}

const db = () => createAdminClient();
const settingsPath = (orgId: string) => `${orgId}/firm/letterhead.json`;
const EMPTY: LetterheadSettings = { path: null, type: "png", fileName: "", width: 0, height: 0, pages: "first", templates: [], newDocs: false, updatedAt: null };
const MAX_BYTES = 5 * 1024 * 1024;

export async function getLetterhead(orgId: string): Promise<LetterheadSettings> {
  const { data, error } = await db().storage.from(DOCUMENTS_BUCKET).download(settingsPath(orgId));
  if (error || !data) return { ...EMPTY };
  try {
    const s = JSON.parse(await data.text()) as Partial<LetterheadSettings>;
    return {
      path: typeof s.path === "string" && s.path.startsWith(`${orgId}/firm/`) ? s.path : null,
      type: s.type === "jpg" ? "jpg" : s.type === "docx" ? "docx" : "png",
      fileName: typeof s.fileName === "string" ? s.fileName.slice(0, 200) : "",
      width: Number(s.width) || 0,
      height: Number(s.height) || 0,
      pages: s.pages === "all" ? "all" : "first",
      templates: Array.isArray(s.templates) ? s.templates.filter((t): t is string => typeof t === "string" && /^[0-9a-f-]{36}$/i.test(t)).slice(0, 2000) : [],
      newDocs: !!s.newDocs,
      updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : null,
    };
  } catch {
    return { ...EMPTY };
  }
}

async function save(orgId: string, s: LetterheadSettings) {
  // Saved as plain text: the documents storage only takes document and picture types.
  const body = new Blob([JSON.stringify({ ...s, updatedAt: new Date().toISOString() })], { type: "text/plain" });
  const { error } = await db().storage.from(DOCUMENTS_BUCKET).upload(settingsPath(orgId), body, { upsert: true, contentType: "text/plain" });
  if (error) throw error;
}

// Width and height of a PNG or JPEG.
function imageSize(b: Uint8Array): { type: "png" | "jpg"; width: number; height: number } | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { type: "png", width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: "jpg", height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}

export async function uploadLetterhead(orgId: string, bytes: Uint8Array, fileName = "") {
  const before = await getLetterhead(orgId);
  // A Word file (.docx is a zip: "PK").
  if (bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    if (bytes.byteLength > 10 * 1024 * 1024) throw new LetterheadError(413, "The Word file is larger than 10 MB. Remove large pictures from it and try again.");
    try {
      checkLetterheadDocx(bytes);
    } catch (e) {
      throw new LetterheadError(400, (e as Error).message);
    }
    const path = `${orgId}/firm/letterhead-${Date.now()}.docx`;
    const { error } = await db().storage.from(DOCUMENTS_BUCKET).upload(path, bytes, { contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", upsert: false });
    if (error) throw error;
    await save(orgId, { ...before, path, type: "docx", fileName: fileName.slice(0, 200) || "Letterhead.docx", width: 0, height: 0 });
    if (before.path) await db().storage.from(DOCUMENTS_BUCKET).remove([before.path]);
    return;
  }
  if (bytes.byteLength > MAX_BYTES) throw new LetterheadError(413, "The picture is larger than 5 MB. Save a smaller PNG or JPG and try again.");
  const size = imageSize(bytes);
  if (!size || !size.width || !size.height) throw new LetterheadError(400, "Use a Word file (.docx) with the letterhead, or a PNG or JPG picture of it.");
  const path = `${orgId}/firm/letterhead-${Date.now()}.${size.type}`;
  const { error } = await db().storage.from(DOCUMENTS_BUCKET).upload(path, bytes, { contentType: size.type === "png" ? "image/png" : "image/jpeg", upsert: false });
  if (error) throw error;
  await save(orgId, { ...before, path, fileName: fileName.slice(0, 200), ...size });
  if (before.path) await db().storage.from(DOCUMENTS_BUCKET).remove([before.path]);
}

export async function removeLetterhead(orgId: string) {
  const before = await getLetterhead(orgId);
  if (before.path) await db().storage.from(DOCUMENTS_BUCKET).remove([before.path]);
  await save(orgId, { ...before, path: null, fileName: "", width: 0, height: 0 });
}

export async function updateLetterhead(orgId: string, input: { pages?: unknown; templates?: unknown; newDocs?: unknown; template?: unknown; on?: unknown }) {
  const s = await getLetterhead(orgId);
  if (input.pages === "first" || input.pages === "all") s.pages = input.pages;
  if (typeof input.newDocs === "boolean") s.newDocs = input.newDocs;
  if (typeof input.template === "string" && /^[0-9a-f-]{36}$/i.test(input.template)) {
    s.templates = input.on ? [...new Set([...s.templates, input.template])] : s.templates.filter((t) => t !== input.template);
  }
  await save(orgId, s);
}

export async function letterheadUrl(orgId: string, s: LetterheadSettings): Promise<string | null> {
  if (!s.path) return null;
  const { data } = await db().storage.from(DOCUMENTS_BUCKET).createSignedUrl(s.path, 600, s.type === "docx" ? { download: s.fileName || "Letterhead.docx" } : undefined);
  return data?.signedUrl ?? null;
}

export type LetterheadImage = { data: Uint8Array; type: "png" | "jpg" | "docx"; width: number; height: number; pages: "first" | "all" };

// The letterhead for a document made from this template (or a new blank / AI-written one), if it uses one.
export async function letterheadFor(orgId: string, templateId: string | null, isNew: boolean): Promise<LetterheadImage | null> {
  const s = await getLetterhead(orgId);
  if (!s.path) return null;
  const wanted = templateId ? s.templates.includes(templateId) : isNew && s.newDocs;
  if (!wanted) return null;
  const { data, error } = await db().storage.from(DOCUMENTS_BUCKET).download(s.path);
  if (error || !data) return null;
  return { data: new Uint8Array(await data.arrayBuffer()), type: s.type, width: s.width, height: s.height, pages: s.pages };
}
