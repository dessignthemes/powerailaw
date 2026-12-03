import { NextResponse } from "next/server";
import { allSettings, saveSettings, saveRow, deleteRow } from "@/lib/data/acctSettings";
import { who, fail } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET → settings, bank accounts (numbers masked), payment types, codes, and whether you can edit.
export async function GET() {
  try {
    const { orgId, userId } = await who();
    return NextResponse.json(await allSettings(orgId, userId));
  } catch (e) {
    return fail("GET /api/accounting-settings", e);
  }
}

// PATCH { settings: {...} } → saves the general settings (owner / admin).
export async function PATCH(request: Request) {
  try {
    const { orgId, userId } = await who();
    const b = (await request.json().catch(() => ({}))) as { settings?: unknown };
    return NextResponse.json({ settings: await saveSettings(orgId, userId, b.settings) });
  } catch (e) {
    return fail("PATCH /api/accounting-settings", e);
  }
}

// POST { table: "bank" | "payment" | "code", row: {...} } → adds or updates a row (owner / admin).
export async function POST(request: Request) {
  try {
    const { orgId, userId } = await who();
    const b = (await request.json().catch(() => ({}))) as { table?: unknown; row?: Record<string, unknown> };
    await saveRow(orgId, userId, b.table, b.row ?? {});
    return NextResponse.json(await allSettings(orgId, userId));
  } catch (e) {
    return fail("POST /api/accounting-settings", e);
  }
}

// DELETE ?table=…&id=… (a bank account with entries is made inactive instead).
export async function DELETE(request: Request) {
  try {
    const { orgId, userId } = await who();
    const q = new URL(request.url).searchParams;
    const r = await deleteRow(orgId, userId, q.get("table"), q.get("id") ?? "");
    return NextResponse.json({ ...r, ...(await allSettings(orgId, userId)) });
  } catch (e) {
    return fail("DELETE /api/accounting-settings", e);
  }
}
