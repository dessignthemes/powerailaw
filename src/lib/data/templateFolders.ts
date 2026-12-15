import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Folders and subfolders on AI Templates, for document templates ("doc") and
// workflow checklists ("workflow"). See migration 0094.

export type TemplateFolder = { id: string; parentId: string | null; name: string; position: number };
export type TemplateFolderData = { folders: TemplateFolder[]; placed: { doc: Record<string, string>; workflow: Record<string, string> } };

export class TemplateFolderError extends Error {
  constructor(public status: 400 | 404 | 503, message: string) {
    super(message);
  }
}

const db = () => createAdminClient();
const SETUP = "Template folders need a one-time database update: run supabase/migrations/0094_template_folders.sql in the Supabase SQL editor, then refresh.";
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /template_folder/.test(e.message ?? ""));
function check<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) {
    if (missing(r.error)) throw new TemplateFolderError(503, SETUP);
    throw r.error;
  }
  return r.data;
}
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const MAX_DEPTH = 4;

const cleanName = (v: unknown) => {
  const name = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (!name) throw new TemplateFolderError(400, "Give the folder a name.");
  return name;
};

type Row = { id: string; parent_id: string | null; name: string; position: number };
async function rows(orgId: string): Promise<Row[]> {
  return check(await db().from("template_folders").select("id, parent_id, name, position").eq("org_id", orgId).order("position").order("name").limit(1000)) as Row[];
}

export async function listTemplateFolders(orgId: string): Promise<TemplateFolderData> {
  const folders = (await rows(orgId)).map((r) => ({ id: r.id, parentId: r.parent_id, name: r.name, position: r.position }));
  const items = check(await db().from("template_folder_items").select("kind, item_id, folder_id").eq("org_id", orgId).limit(5000)) as { kind: "doc" | "workflow"; item_id: string; folder_id: string }[];
  const placed: TemplateFolderData["placed"] = { doc: {}, workflow: {} };
  for (const it of items) if (it.kind === "doc" || it.kind === "workflow") placed[it.kind][it.item_id] = it.folder_id;
  return { folders, placed };
}

// How deep a folder is (top level = 1).
function depthOf(all: Row[], id: string | null): number {
  let d = 0;
  let cur = id;
  while (cur && d < 50) {
    d++;
    cur = all.find((r) => r.id === cur)?.parent_id ?? null;
  }
  return d;
}

export async function createTemplateFolders(orgId: string, names: unknown, parentId: unknown) {
  const all = await rows(orgId);
  const parent = parentId == null || parentId === "" ? null : uuid(parentId) && all.some((r) => r.id === parentId) ? parentId : undefined;
  if (parent === undefined) throw new TemplateFolderError(404, "That folder wasn't found. Refresh the page.");
  if (depthOf(all, parent) >= MAX_DEPTH) throw new TemplateFolderError(400, `Folders can go ${MAX_DEPTH} levels deep.`);
  const list = (Array.isArray(names) ? names : [names]).map(cleanName).slice(0, 30);
  const siblings = all.filter((r) => r.parent_id === parent);
  const fresh = list.filter((n) => !siblings.some((s) => s.name.toLowerCase() === n.toLowerCase()));
  if (!fresh.length) {
    if (list.length === 1) throw new TemplateFolderError(400, "There's already a folder with that name here.");
    return;
  }
  const start = siblings.reduce((m, s) => Math.max(m, s.position), -1) + 1;
  check(await db().from("template_folders").insert(fresh.map((name, i) => ({ org_id: orgId, parent_id: parent, name, position: start + i }))).select("id"));
}

export async function renameTemplateFolder(orgId: string, id: string, name: unknown) {
  if (!uuid(id)) throw new TemplateFolderError(404, "That folder wasn't found.");
  const row = check(await db().from("template_folders").update({ name: cleanName(name) }).eq("org_id", orgId).eq("id", id).select("id").maybeSingle());
  if (!row) throw new TemplateFolderError(404, "That folder wasn't found. Refresh the page.");
}

export async function deleteTemplateFolder(orgId: string, id: string) {
  if (!uuid(id)) throw new TemplateFolderError(404, "That folder wasn't found.");
  check(await db().from("template_folders").delete().eq("org_id", orgId).eq("id", id));
}

// Put a template in a folder (folderId null = take it out of its folder).
export async function placeTemplate(orgId: string, kind: unknown, itemId: unknown, folderId: unknown) {
  if (kind !== "doc" && kind !== "workflow") throw new TemplateFolderError(400, "Nothing to move.");
  const item = typeof itemId === "string" ? itemId.trim().slice(0, 100) : "";
  if (!item) throw new TemplateFolderError(400, "Nothing to move.");
  if (folderId == null || folderId === "") {
    check(await db().from("template_folder_items").delete().eq("org_id", orgId).eq("kind", kind).eq("item_id", item));
    return;
  }
  if (!uuid(folderId)) throw new TemplateFolderError(404, "That folder wasn't found.");
  const f = check(await db().from("template_folders").select("id").eq("org_id", orgId).eq("id", folderId).maybeSingle());
  if (!f) throw new TemplateFolderError(404, "That folder wasn't found. Refresh the page.");
  check(await db().from("template_folder_items").upsert({ org_id: orgId, kind, item_id: item, folder_id: folderId }, { onConflict: "org_id,kind,item_id" }));
}
