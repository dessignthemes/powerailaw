import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkPdf, pdfProblemMessages } from "@/lib/pdfValidation";
import { FILE_TYPES, MAX_DOCUMENT_BYTES, checkFileBytes, fileProblemMessages, fileTypeFromName, isFileType, nameWithExtension, type FileType } from "@/lib/documents/fileTypes";
import { DOCUMENTS_BUCKET, createDocumentFromUpload, createUploadUrl, newStoragePath, type MatterDocument } from "@/lib/data/documents";
import { cleanCode } from "@/lib/matters/numbering";
import type { LibraryFolder, LibraryItem } from "@/lib/library/types";

// The firm's document library (Documents page): standard files (intake forms,
// retainers, letters…) uploaded once and reused, plus the fill-in templates
// from AI Templates, in folders and tagged by matter type (REP, RES…).

export class LibraryError extends Error {
  constructor(public status: 400 | 403 | 404 | 422 | 503, message: string) {
    super(message);
  }
}

const db = () => createAdminClient();
const SETUP = "The firm library needs a one-time database update (migration 0081). Please ask whoever manages LawPower to run it.";
const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || e.code === "PGRST204" || /library_|matter_types/.test(e.message ?? ""));
function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    if (missing(r.error)) throw new LibraryError(503, SETUP);
    throw r.error;
  }
  return r.data;
}
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

// The folders a new library starts with (renamed or removed as the firm likes).
const DEFAULT_FOLDERS = ["Intake & client forms", "Engagement & retainer agreements", "Letters", "Closing documents", "Court & government forms", "Other"];

export function cleanTypes(v: unknown): string[] {
  const list = Array.isArray(v) ? v : [];
  return [...new Set(list.map(cleanCode).filter((c) => c.length >= 2))].slice(0, 20);
}

type FileRow = { id: string; folder_id: string | null; name: string; description: string; file_type: string; size_bytes: number; matter_types: string[] | null; updated_at: string };
type TemplateRow = { id: string; name: string; description: string; category: string; format?: string | null; library_folder_id: string | null; matter_types: string[] | null; updated_at: string };

export async function listLibrary(orgId: string): Promise<{ folders: LibraryFolder[]; items: LibraryItem[] }> {
  let folders = check(await db().from("library_folders").select("id, name, position").eq("org_id", orgId).order("position").order("name")) as LibraryFolder[];
  if (!folders.length) {
    // A new library: start with the usual folders.
    folders = check(
      await db()
        .from("library_folders")
        .insert(DEFAULT_FOLDERS.map((name, position) => ({ org_id: orgId, name, position })))
        .select("id, name, position")
    ) as LibraryFolder[];
    folders.sort((a, b) => a.position - b.position);
  }
  const files = check(await db().from("library_files").select("id, folder_id, name, description, file_type, size_bytes, matter_types, updated_at").eq("org_id", orgId).order("name").limit(2000)) as FileRow[];
  const { data: tpl, error } = await db().from("doc_templates").select("id, name, description, category, format, library_folder_id, matter_types, updated_at").eq("org_id", orgId).order("name").limit(1000);
  if (error && !missing(error)) throw error;
  if (error) throw new LibraryError(503, SETUP);
  const items: LibraryItem[] = [
    ...files.map((f) => ({
      id: f.id,
      kind: "file" as const,
      name: f.name,
      description: f.description,
      folderId: f.folder_id,
      matterTypes: f.matter_types ?? [],
      fileType: f.file_type,
      sizeBytes: Number(f.size_bytes) || 0,
      updatedAt: f.updated_at,
    })),
    ...((tpl ?? []) as TemplateRow[]).map((t) => ({
      id: t.id,
      kind: "template" as const,
      name: t.name,
      description: t.description || t.category,
      folderId: t.library_folder_id,
      matterTypes: t.matter_types ?? [],
      fileType: t.format === "docx" ? "docx" : "template",
      sizeBytes: 0,
      updatedAt: t.updated_at,
    })),
  ];
  return { folders, items };
}

// ── Folders ─────────────────────────────────────────────────────────────────────
const folderName = (v: unknown) => {
  const name = typeof v === "string" ? v.trim().slice(0, 120) : "";
  if (!name) throw new LibraryError(400, "Give the folder a name.");
  return name;
};
export async function createFolder(orgId: string, rawName: unknown) {
  const name = folderName(rawName);
  const existing = check(await db().from("library_folders").select("position").eq("org_id", orgId).order("position", { ascending: false }).limit(1)) as { position: number }[];
  check(await db().from("library_folders").insert({ org_id: orgId, name, position: (existing[0]?.position ?? -1) + 1 }).select("id").single());
}
export async function renameFolder(orgId: string, id: string, rawName: unknown) {
  const name = folderName(rawName);
  const row = check(await db().from("library_folders").update({ name }).eq("org_id", orgId).eq("id", id).select("id").maybeSingle());
  if (!row) throw new LibraryError(404, "That folder wasn't found. Reload the page.");
}
// The documents in it are kept (they move to "Not in a folder").
export async function deleteFolder(orgId: string, id: string) {
  check(await db().from("library_folders").delete().eq("org_id", orgId).eq("id", id));
}

async function folderInOrg(orgId: string, folderId: unknown): Promise<string | null> {
  if (!uuid(folderId)) return null;
  const row = check(await db().from("library_folders").select("id").eq("org_id", orgId).eq("id", folderId).maybeSingle()) as { id: string } | null;
  return row?.id ?? null;
}

// ── Files ───────────────────────────────────────────────────────────────────────
// Library files are kept with the matter documents, under {org}/library/.
const libraryPrefix = (orgId: string) => `${orgId}/library/`;

export async function libraryUploadUrl(orgId: string, fileName: unknown, size: unknown) {
  const type = typeof fileName === "string" ? fileTypeFromName(fileName) : null;
  if (!type) throw new LibraryError(422, fileProblemMessages.unsupported);
  if (typeof size !== "number" || size <= 0) throw new LibraryError(422, fileProblemMessages.empty);
  if (size > MAX_DOCUMENT_BYTES) throw new LibraryError(422, fileProblemMessages.too_large);
  return createUploadUrl(`${libraryPrefix(orgId)}${crypto.randomUUID()}.${FILE_TYPES[type].exts[0]}`);
}

export async function addLibraryFile(orgId: string, userId: string, input: { path?: unknown; name?: unknown; folderId?: unknown; matterTypes?: unknown; description?: unknown }) {
  const path = typeof input.path === "string" ? input.path : "";
  const ext = path.match(/^[0-9a-f/-]+\/library\/[0-9a-f-]+\.([a-z]+)$/i)?.[1]?.toLowerCase();
  if (!path.startsWith(libraryPrefix(orgId)) || path.includes("..") || !ext || !isFileType(ext)) throw new LibraryError(403, "That upload doesn't belong to your firm.");
  const type = ext as FileType;
  // Check what was uploaded; a bad file is removed.
  const { data, error } = await db().storage.from(DOCUMENTS_BUCKET).download(path);
  if (error || !data) throw new LibraryError(422, fileProblemMessages.mismatch);
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (type === "pdf") {
    const c = await checkPdf(bytes);
    if (!c.ok) {
      await db().storage.from(DOCUMENTS_BUCKET).remove([path]);
      throw new LibraryError(422, pdfProblemMessages[c.problem]);
    }
  } else {
    const c = checkFileBytes(type, bytes);
    if (!c.ok) {
      await db().storage.from(DOCUMENTS_BUCKET).remove([path]);
      throw new LibraryError(422, fileProblemMessages[c.problem]);
    }
  }
  const name = (typeof input.name === "string" ? input.name.trim() : "").slice(0, 200) || nameWithExtension("Untitled", type);
  const { error: insError } = await db()
    .from("library_files")
    .insert({
      org_id: orgId,
      folder_id: await folderInOrg(orgId, input.folderId),
      name,
      description: typeof input.description === "string" ? input.description.trim().slice(0, 600) : "",
      storage_path: path,
      file_type: type,
      size_bytes: bytes.byteLength,
      matter_types: cleanTypes(input.matterTypes),
      created_by: userId,
    });
  if (insError) {
    await db().storage.from(DOCUMENTS_BUCKET).remove([path]);
    check({ data: null, error: insError });
  }
}

async function fileRow(orgId: string, id: string) {
  if (!uuid(id)) throw new LibraryError(404, "That document wasn't found.");
  const row = check(await db().from("library_files").select("id, name, storage_path, file_type").eq("org_id", orgId).eq("id", id).maybeSingle()) as { id: string; name: string; storage_path: string; file_type: string } | null;
  if (!row) throw new LibraryError(404, "That document wasn't found. Reload the page.");
  return row;
}

// kind "file" = an uploaded document; "template" = a fill-in template from AI Templates.
export async function updateLibraryItem(orgId: string, kind: string, id: string, input: { name?: unknown; folderId?: unknown; matterTypes?: unknown; description?: unknown }) {
  if (!uuid(id)) throw new LibraryError(404, "That document wasn't found.");
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if ("folderId" in input) patch[kind === "template" ? "library_folder_id" : "folder_id"] = await folderInOrg(orgId, input.folderId);
  if ("matterTypes" in input) patch.matter_types = cleanTypes(input.matterTypes);
  if (kind === "file") {
    if (typeof input.name === "string" && input.name.trim()) patch.name = input.name.trim().slice(0, 200);
    if (typeof input.description === "string") patch.description = input.description.trim().slice(0, 600);
  }
  const table = kind === "template" ? "doc_templates" : kind === "file" ? "library_files" : null;
  if (!table) throw new LibraryError(400, "Nothing to change.");
  const row = check(await db().from(table).update(patch).eq("org_id", orgId).eq("id", id).select("id").maybeSingle());
  if (!row) throw new LibraryError(404, "That document wasn't found. Reload the page.");
}

export async function deleteLibraryFile(orgId: string, id: string) {
  const row = await fileRow(orgId, id);
  check(await db().from("library_files").delete().eq("org_id", orgId).eq("id", id));
  await db().storage.from(DOCUMENTS_BUCKET).remove([row.storage_path]);
}

export async function libraryFileUrl(orgId: string, id: string, asDownload: boolean) {
  const row = await fileRow(orgId, id);
  const type = isFileType(row.file_type) ? row.file_type : "pdf";
  const download = asDownload ? nameWithExtension(row.name, type).replace(/[\\/:*?"<>|]+/g, "-") : undefined;
  const { data, error } = await db().storage.from(DOCUMENTS_BUCKET).createSignedUrl(row.storage_path, 120, download ? { download } : undefined);
  if (error || !data) throw error ?? new Error("Could not create download URL");
  return data.signedUrl;
}

// A library file copied into a matter's Documents (the library copy stays as it is).
export async function copyToMatter(orgId: string, user: { id: string; email: string | null }, id: string, matterId: unknown): Promise<MatterDocument> {
  const row = await fileRow(orgId, id);
  if (!uuid(matterId)) throw new LibraryError(400, "Pick a matter.");
  const { data: m } = await db().from("matters").select("id").eq("org_id", orgId).eq("id", matterId).maybeSingle();
  if (!m) throw new LibraryError(404, "That matter wasn't found.");
  const type = isFileType(row.file_type) ? row.file_type : "pdf";
  const to = newStoragePath(orgId, matterId, type);
  const { error } = await db().storage.from(DOCUMENTS_BUCKET).copy(row.storage_path, to);
  if (error) throw error;
  return createDocumentFromUpload({ orgId, matterId, userId: user.id, userEmail: user.email, title: nameWithExtension(row.name, type), path: to, note: "From the firm library" });
}
