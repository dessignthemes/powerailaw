import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/auth";
import { checkPdf, pdfProblemMessages, type PdfProblem } from "@/lib/pdfValidation";
import {
  FILE_TYPES,
  checkFileBytes,
  fileProblemMessages,
  isFileType,
  nameWithExtension,
  type FileProblem,
  type FileType,
} from "@/lib/documents/fileTypes";

export const DOCUMENTS_BUCKET = "matter-documents";

export type DocumentVersion = {
  id: string;
  fileType: FileType;
  versionNumber: number;
  sizeBytes: number;
  pageCount: number;
  hasFormFields: boolean;
  note: string;
  createdByEmail: string | null;
  createdAt: string;
  fileModifiedAt: string | null; // "Date modified" of the file on the computer it came from
};

export type MatterDocument = {
  id: string;
  matterId: string;
  matterTitle: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
  folderId: string | null; // the folder it's in (null = top level)
  versions: DocumentVersion[]; // newest first
};

export class AccessError extends Error {
  constructor(public status: 401 | 403 | 404, message: string) {
    super(message);
  }
}

export class PdfRejectedError extends Error {
  constructor(public problem: PdfProblem) {
    super(pdfProblemMessages[problem]);
  }
}

export class FileRejectedError extends Error {
  constructor(public problem: FileProblem) {
    super(fileProblemMessages[problem]);
  }
}

// Thrown when a feature needs a migration that hasn't been run yet.
export class MigrationRequiredError extends Error {
  constructor(public migration: string, message: string) {
    super(message);
  }
}

export const FILE_TYPES_MIGRATION = "0013_document_file_types.sql";

function isMissingColumn(error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === "42703" || e?.code === "PGRST204" || /file_type|mime_type/.test(e?.message ?? "");
}

// Whether migration 0013 (file types on versions) has been run. Only a
// positive answer is cached, so running the migration takes effect at once.
let fileTypesReady = false;
export async function hasFileTypes(): Promise<boolean> {
  if (fileTypesReady) return true;
  const { error } = await createAdminClient().from("document_versions").select("file_type").limit(1);
  if (!error) fileTypesReady = true;
  else if (!isMissingColumn(error)) throw error;
  return fileTypesReady;
}

// Whether migration 0068 (file dates on versions) has been run. Only a
// positive answer is cached, so running the migration takes effect at once.
let fileDatesReady = false;
export async function hasFileDates(): Promise<boolean> {
  if (fileDatesReady) return true;
  const { error } = await createAdminClient().from("document_versions").select("file_modified_at").limit(1);
  if (!error) fileDatesReady = true;
  return fileDatesReady;
}

// A folder that belongs to this matter (so a document can't be put in another matter's folder).
async function folderOnMatter(orgId: string, matterId: string, folderId: string) {
  const { data } = await createAdminClient().from("document_folders").select("id").eq("id", folderId).eq("org_id", orgId).eq("matter_id", matterId).maybeSingle();
  return !!data;
}

// Whether migration 0071 (document folders) has been run.
let foldersReady = false;
export async function hasFolders(): Promise<boolean> {
  if (foldersReady) return true;
  const { error } = await createAdminClient().from("documents").select("folder_id").limit(1);
  if (!error) foldersReady = true;
  return foldersReady;
}

// A file date the browser sent: a real time, not in the future, not before 1990.
export function cleanFileDate(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t < Date.UTC(1990, 0, 1) || t > Date.now() + 5 * 60_000) return null;
  return new Date(t).toISOString();
}

async function fileDateColumns(fileModifiedAt: string | null | undefined) {
  const v = cleanFileDate(fileModifiedAt);
  return v && (await hasFileDates()) ? { file_modified_at: v } : {};
}

export async function requireFileTypes() {
  if (!(await hasFileTypes())) {
    throw new MigrationRequiredError(
      FILE_TYPES_MIGRATION,
      `Word and other files need a database update. Run supabase/migrations/${FILE_TYPES_MIGRATION} in the Supabase SQL editor, then try again. PDFs work already.`
    );
  }
}

type VersionRow = {
  id: string;
  file_type?: string | null;
  version_number: number;
  size_bytes: number;
  page_count: number;
  has_form_fields: boolean;
  note: string;
  created_by_email: string | null;
  created_at: string;
  file_modified_at?: string | null;
};

function toVersion(v: VersionRow): DocumentVersion {
  return {
    id: v.id,
    fileType: isFileType(v.file_type) ? v.file_type : "pdf",
    versionNumber: v.version_number,
    sizeBytes: Number(v.size_bytes),
    pageCount: v.page_count,
    hasFormFields: v.has_form_fields,
    note: v.note,
    createdByEmail: v.created_by_email,
    createdAt: v.created_at,
    fileModifiedAt: v.file_modified_at ?? null,
  };
}

// ── Access ────────────────────────────────────────────────────────────────
// The app's permission model today: a signed-in user can see the matters
// that belong to their organization (profiles.org_id). Every document
// operation goes through one of these checks before touching data or files.

export async function requireUserOrg() {
  const user = await getSessionUser();
  if (!user) throw new AccessError(401, "Please sign in again.");

  const supabase = createAdminClient();
  const { data: profile } = await supabase.from("profiles").select("org_id").eq("id", user.id).maybeSingle();
  if (!profile) throw new AccessError(403, "Your account isn't linked to a firm yet.");

  return { user, orgId: profile.org_id as string };
}

export async function requireMatterAccess(matterId: string) {
  const ctx = await requireUserOrg();
  const supabase = createAdminClient();
  const { data: matter } = await supabase
    .from("matters")
    .select("id, title")
    .eq("id", matterId)
    .eq("org_id", ctx.orgId)
    .maybeSingle();
  if (!matter) throw new AccessError(404, "Matter not found, or you don't have access to it.");
  return { ...ctx, matter: matter as { id: string; title: string } };
}

export async function requireDocumentAccess(documentId: string) {
  const ctx = await requireUserOrg();
  const supabase = createAdminClient();
  const { data: doc } = await supabase
    .from("documents")
    .select("id, matter_id, title")
    .eq("id", documentId)
    .eq("org_id", ctx.orgId)
    .maybeSingle();
  if (!doc) throw new AccessError(404, "Document not found, or you don't have access to it.");
  return { ...ctx, document: doc as { id: string; matter_id: string; title: string } };
}

// ── Storage paths ─────────────────────────────────────────────────────────
// {org}/{matter}/{random}.{ext} — the prefix is re-checked when a client
// hands a path back, so nobody can attach a file from another matter. The
// extension is chosen by the server from the allowed list.

export function newStoragePath(orgId: string, matterId: string, type: FileType = "pdf") {
  return `${orgId}/${matterId}/${crypto.randomUUID()}.${FILE_TYPES[type].exts[0]}`;
}

function assertPathBelongs(path: string, orgId: string, matterId: string): FileType {
  const prefix = `${orgId}/${matterId}/`;
  const m = path.match(/^[0-9a-f/-]+\.([a-z]+)$/i);
  const ext = m?.[1].toLowerCase();
  const type = ext && isFileType(ext) && FILE_TYPES[ext].exts[0] === ext ? ext : null;
  if (!path.startsWith(prefix) || path.includes("..") || !type) {
    throw new AccessError(403, "That upload doesn't belong to this matter.");
  }
  return type;
}

export async function createUploadUrl(path: string) {
  const supabase = createAdminClient();
  const { data, error } = await supabase.storage.from(DOCUMENTS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw error ?? new Error("Could not create upload URL");
  return { path: data.path, token: data.token };
}

// Download what the browser uploaded, validate it, and delete it if it's bad.
async function validateUploaded(path: string, type: FileType = "pdf") {
  const supabase = createAdminClient();
  const { data, error } = await supabase.storage.from(DOCUMENTS_BUCKET).download(path);
  if (error || !data) {
    if (type === "pdf") throw new PdfRejectedError("damaged");
    throw new FileRejectedError("mismatch");
  }
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (type === "pdf") {
    const check = await checkPdf(bytes);
    if (!check.ok) {
      await supabase.storage.from(DOCUMENTS_BUCKET).remove([path]);
      throw new PdfRejectedError(check.problem);
    }
    return { pageCount: check.pageCount, hasFormFields: check.hasFormFields, sizeBytes: bytes.byteLength };
  }
  const check = checkFileBytes(type, bytes);
  if (!check.ok) {
    await supabase.storage.from(DOCUMENTS_BUCKET).remove([path]);
    throw new FileRejectedError(check.problem);
  }
  return { pageCount: 0, hasFormFields: false, sizeBytes: bytes.byteLength };
}

// Columns for a new version row; file type columns only once 0013 has run.
async function typeColumns(type: FileType) {
  if (!(await hasFileTypes())) {
    if (type !== "pdf") await requireFileTypes();
    return {};
  }
  return { file_type: type, mime_type: FILE_TYPES[type].mime };
}

// ── Queries ───────────────────────────────────────────────────────────────

type DocRow = {
  id: string;
  matter_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  matters: { title: string } | null;
  folder_id?: string | null;
  document_versions: VersionRow[];
};

function toDocument(row: DocRow): MatterDocument {
  return {
    id: row.id,
    matterId: row.matter_id,
    matterTitle: row.matters?.title ?? null,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    folderId: row.folder_id ?? null,
    versions: [...(row.document_versions ?? [])]
      .sort((a, b) => b.version_number - a.version_number)
      .map(toVersion),
  };
}

const VERSION_FIELDS = "id, version_number, size_bytes, page_count, has_form_fields, note, created_by_email, created_at";

async function docSelect() {
  let fields = (await hasFileTypes()) ? `${VERSION_FIELDS}, file_type` : VERSION_FIELDS;
  if (await hasFileDates()) fields += ", file_modified_at";
  return `id, matter_id, title, created_at, updated_at, ${(await hasFolders()) ? "folder_id, " : ""}matters(title), document_versions(${fields})`;
}

// first: just the most recent few (the Documents page shows these at once, then loads the rest).
export async function listDocuments(orgId: string, matterId?: string, first?: number): Promise<MatterDocument[]> {
  const supabase = createAdminClient();
  const select = await docSelect();
  const base = () => {
    let q = supabase.from("documents").select(select).eq("org_id", orgId);
    if (matterId) q = q.eq("matter_id", matterId);
    return q.order("updated_at", { ascending: false }).order("id");
  };
  if (first) {
    const { data, error } = await base().limit(first);
    if (error) throw error;
    return (data as unknown as DocRow[]).map(toDocument);
  }
  // At most 1000 rows come back at a time: read all the pages at once.
  let countQ = supabase.from("documents").select("id", { count: "exact", head: true }).eq("org_id", orgId);
  if (matterId) countQ = countQ.eq("matter_id", matterId);
  const { count, error: countError } = await countQ;
  if (countError) throw countError;
  const pages = Math.min(100, Math.ceil(((count ?? 0) + 20) / 1000)) || 1;
  const results = await Promise.all(Array.from({ length: pages }, (_, i) => base().range(i * 1000, i * 1000 + 999)));
  const out: MatterDocument[] = [];
  const seen = new Set<string>();
  for (const { data, error } of results) {
    if (error) throw error;
    for (const r of data as unknown as DocRow[]) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(toDocument(r));
    }
  }
  return out;
}

export async function getDocument(orgId: string, documentId: string): Promise<MatterDocument> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("documents")
    .select(await docSelect())
    .eq("org_id", orgId)
    .eq("id", documentId)
    .single();
  if (error) throw error;
  return toDocument(data as unknown as DocRow);
}

// ── Mutations ─────────────────────────────────────────────────────────────

// A new name for a document. A name typed without the file ending (".pdf")
// keeps the old one, so the file still opens in the right program.
export async function renameDocument(orgId: string, documentId: string, raw: string): Promise<string> {
  const supabase = createAdminClient();
  const { data: doc } = await supabase.from("documents").select("title").eq("org_id", orgId).eq("id", documentId).maybeSingle();
  if (!doc) throw new AccessError(404, "Document not found.");
  let title = raw.replace(/[\u0000-\u001f/\\]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!title) throw new AccessError(403, "Type a name for the document.");
  const oldExt = (doc as { title: string }).title.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? "";
  if (oldExt && !/\.[a-z0-9]{2,5}$/i.test(title)) title = `${title}${oldExt}`;
  const { error } = await supabase.from("documents").update({ title, updated_at: new Date().toISOString() }).eq("org_id", orgId).eq("id", documentId);
  if (error) throw error;
  return title;
}

export async function createDocumentFromUpload(opts: {
  orgId: string;
  matterId: string;
  userId: string | null; // null = uploaded by a client through the client portal
  userEmail: string | null;
  title: string;
  path: string;
  note?: string;
  fileModifiedAt?: string | null;
  folderId?: string | null;
}): Promise<MatterDocument> {
  const type = assertPathBelongs(opts.path, opts.orgId, opts.matterId);
  const supabase = createAdminClient();
  let cols: Awaited<ReturnType<typeof typeColumns>>;
  try {
    cols = await typeColumns(type);
  } catch (e) {
    await supabase.storage.from(DOCUMENTS_BUCKET).remove([opts.path]);
    throw e;
  }
  const check = await validateUploaded(opts.path, type);

  const { data: doc, error: docError } = await supabase
    .from("documents")
    .insert({
      org_id: opts.orgId,
      matter_id: opts.matterId,
      title: opts.title.trim().slice(0, 200) || nameWithExtension("Untitled", type),
      created_by: opts.userId,
      ...(opts.folderId && (await hasFolders()) && (await folderOnMatter(opts.orgId, opts.matterId, opts.folderId)) ? { folder_id: opts.folderId } : {}),
    })
    .select("id")
    .single();
  if (docError) throw docError;

  const { error: vError } = await supabase.from("document_versions").insert({
    org_id: opts.orgId,
    document_id: doc.id,
    version_number: 1,
    storage_path: opts.path,
    size_bytes: check.sizeBytes,
    page_count: check.pageCount,
    has_form_fields: check.hasFormFields,
    note: (opts.note ?? "Original upload").slice(0, 300),
    created_by: opts.userId,
    created_by_email: opts.userEmail,
    ...cols,
    ...(await fileDateColumns(opts.fileModifiedAt)),
  });
  if (vError) {
    await supabase.from("documents").delete().eq("id", doc.id);
    throw vError;
  }

  return getDocument(opts.orgId, doc.id);
}

export async function addVersionFromUpload(opts: {
  orgId: string;
  matterId: string;
  documentId: string;
  userId: string;
  userEmail: string | null;
  path: string;
  basedOnVersionId: string | null;
  note: string;
  fileModifiedAt?: string | null;
}): Promise<MatterDocument> {
  const type = assertPathBelongs(opts.path, opts.orgId, opts.matterId);
  const supabase = createAdminClient();
  let cols: Awaited<ReturnType<typeof typeColumns>>;
  try {
    cols = await typeColumns(type);
  } catch (e) {
    await supabase.storage.from(DOCUMENTS_BUCKET).remove([opts.path]);
    throw e;
  }
  const check = await validateUploaded(opts.path, type);
  const dateCols = await fileDateColumns(opts.fileModifiedAt);

  // Next version number; the unique (document_id, version_number) constraint
  // catches two people saving at the same instant, so retry a couple of times.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: latest } = await supabase
      .from("document_versions")
      .select("version_number")
      .eq("document_id", opts.documentId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    const next = (latest?.version_number ?? 0) + 1;

    const { error } = await supabase.from("document_versions").insert({
      org_id: opts.orgId,
      document_id: opts.documentId,
      version_number: next,
      storage_path: opts.path,
      size_bytes: check.sizeBytes,
      page_count: check.pageCount,
      has_form_fields: check.hasFormFields,
      note: opts.note.trim().slice(0, 500),
      based_on_version_id: opts.basedOnVersionId,
      created_by: opts.userId,
      created_by_email: opts.userEmail,
      ...cols,
      ...dateCols,
    });
    if (!error) {
      await supabase
        .from("documents")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", opts.documentId);
      return getDocument(opts.orgId, opts.documentId);
    }
    if (error.code !== "23505") throw error; // not a unique-violation → real error
  }
  throw new Error("Could not allocate a version number, please try again.");
}

// With asDownload, the browser saves the file under the document's name
// (with the right extension) instead of opening it.
export async function signedDownloadUrl(orgId: string, versionId: string, asDownload = false) {
  const supabase = createAdminClient();
  const { data: v } = await supabase
    .from("document_versions")
    .select("storage_path, version_number, documents(title)")
    .eq("id", versionId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!v) throw new AccessError(404, "Version not found, or you don't have access to it.");
  const path = v.storage_path as string;
  let download: string | undefined;
  if (asDownload) {
    const ext = path.split(".").pop() ?? "pdf";
    const title = (v as unknown as { documents: { title: string } | null }).documents?.title ?? "document";
    const base = nameWithExtension(title, isFileType(ext) ? ext : "pdf").replace(/[\\/:*?"<>|]+/g, "-");
    download = v.version_number > 1 ? base.replace(/(\.[a-z0-9]+)$/i, ` (v${v.version_number})$1`) : base;
  }
  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(path, 120, download ? { download } : undefined);
  if (error || !data) throw error ?? new Error("Could not create download URL");
  return data.signedUrl;
}

// Permanently deletes a document: every version's stored file, the version
// rows, and (via cascades) the AI Agent's search index for those versions.
export async function deleteDocument(orgId: string, documentId: string): Promise<{ versions: number }> {
  const supabase = createAdminClient();
  const { data: versions, error } = await supabase
    .from("document_versions")
    .select("storage_path")
    .eq("document_id", documentId)
    .eq("org_id", orgId);
  if (error) throw error;
  const paths = (versions ?? []).map((v) => v.storage_path as string).filter(Boolean);
  if (paths.length) {
    const { error: rmErr } = await supabase.storage.from(DOCUMENTS_BUCKET).remove(paths);
    if (rmErr) throw rmErr;
  }
  const { error: delErr } = await supabase.from("documents").delete().eq("id", documentId).eq("org_id", orgId);
  if (delErr) throw delErr;
  return { versions: paths.length };
}
