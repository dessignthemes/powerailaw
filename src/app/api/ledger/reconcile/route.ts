import { NextResponse } from "next/server";
import { InvoiceError } from "@/lib/data/invoices";
import { reconPreview, setCleared, saveReconciliation, reopenReconciliation, listReconciliations } from "@/lib/data/ledger";
import { who, fail, isId } from "@/lib/data/invoiceApi";

export const dynamic = "force-dynamic";

// GET ?periodEnd=YYYY-MM-DD&statement=1234.56 → the three-way check for that statement,
// plus the reconciliations already signed off.
export async function GET(request: Request) {
  try {
    const { orgId } = await who();
    const q = new URL(request.url).searchParams;
    const s = q.get("statement");
    const statement = s === null || s === "" || !Number.isFinite(Number(s)) ? null : Number(s);
    const [preview, history] = await Promise.all([q.get("periodEnd") ? reconPreview(orgId, q.get("periodEnd")!, statement) : Promise.resolve(null), listReconciliations(orgId)]);
    return NextResponse.json({ preview, history });
  } catch (e) {
    return fail("GET /api/ledger/reconcile", e);
  }
}

// POST { action: "clear", ids, on } · { action: "save", periodEnd, statementBalance, notes } · { action: "reopen", id }
export async function POST(request: Request) {
  try {
    const { orgId, userId } = await who();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "clear") {
      await setCleared(orgId, Array.isArray(b.ids) ? b.ids.map(String) : [], typeof b.on === "string" ? b.on : null);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "save") return NextResponse.json({ id: await saveReconciliation(orgId, userId, b) }, { status: 201 });
    if (b.action === "reopen") {
      if (!isId(b.id)) throw new InvoiceError("That reconciliation wasn't found.", 404);
      await reopenReconciliation(orgId, userId, b.id);
      return NextResponse.json({ ok: true });
    }
    throw new InvoiceError("Unknown action.");
  } catch (e) {
    return fail("POST /api/ledger/reconcile", e);
  }
}
