import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentOrgId } from "@/lib/data/org";
import type { Client } from "@/components/NewClientModal";

type ClientRow = {
  id: string;
  name: string;
  description: string | null;
  status: Client["status"];
  type: Client["type"];
  email: string | null;
  phone: string | null;
  address: string | null;
  updated_at: string;
  created_at?: string;
};

function toClient(row: ClientRow): Client {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? "",
    status: row.status,
    type: row.type,
    email: row.email,
    phone: row.phone,
    address: row.address,
    matterCount: 0, // computed client-side from the matters list, not stored here
    updatedAt: row.updated_at,
    createdAt: row.created_at,
  };
}

export async function listClients(): Promise<Client[]> {
  const supabase = createAdminClient();
  const orgId = await getCurrentOrgId();

  // Supabase returns at most 1000 rows at a time: read the pages all at once
  // (firms have thousands of clients, e.g. after the Cards import).
  const { count, error: countError } = await supabase.from("clients").select("id", { count: "exact", head: true }).eq("org_id", orgId);
  if (countError) throw countError;
  const pages = Math.min(100, Math.ceil(((count ?? 0) + 50) / 1000)) || 1;
  const results = await Promise.all(
    Array.from({ length: pages }, (_, i) =>
      supabase
        .from("clients")
        .select("*")
        .eq("org_id", orgId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(i * 1000, i * 1000 + 999)
    )
  );
  const rows: ClientRow[] = [];
  const seen = new Set<string>();
  for (const { data, error } of results) {
    if (error) throw error;
    for (const r of (data ?? []) as ClientRow[]) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      rows.push(r);
    }
  }
  return rows.map(toClient);
}

export async function createClientRow(client: Client): Promise<Client> {
  const supabase = createAdminClient();
  const orgId = await getCurrentOrgId();

  const { data, error } = await supabase
    .from("clients")
    .insert({
      id: client.id,
      org_id: orgId,
      name: client.name,
      description: client.description,
      status: client.status,
      type: client.type,
      email: client.email,
      phone: client.phone,
      address: client.address,
    })
    .select("*")
    .single();

  if (error) throw error;
  return toClient(data as ClientRow);
}

export async function updateClientRow(id: string, client: Client): Promise<Client> {
  const supabase = createAdminClient();
  const orgId = await getCurrentOrgId();

  const { data, error } = await supabase
    .from("clients")
    .update({
      name: client.name,
      description: client.description,
      status: client.status,
      type: client.type,
      email: client.email,
      phone: client.phone,
      address: client.address,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("org_id", orgId)
    .select("*")
    .single();

  if (error) throw error;
  return toClient(data as ClientRow);
}

export async function deleteClientRows(ids: string[]): Promise<void> {
  const supabase = createAdminClient();
  const orgId = await getCurrentOrgId();

  const { error } = await supabase.from("clients").delete().eq("org_id", orgId).in("id", ids);
  if (error) throw error;
}
