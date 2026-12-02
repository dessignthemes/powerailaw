import { NextResponse } from "next/server";
import { getAiCtx } from "@/lib/ai/store";
import { aiError } from "@/lib/ai/api";
import { rewriteMessage, RewriteError, type RewriteKind, type RewriteMode } from "@/lib/ai/rewrite";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST { text, kind: "email" | "sms", mode: "improve" | "translate", language? } → { text }
// The draft rewritten by the AI. Nothing is sent or saved.
export async function POST(request: Request) {
  try {
    const ctx = await getAiCtx();
    const b = (await request.json().catch(() => ({}))) as { text?: string; kind?: string; mode?: string; language?: string };
    const kind: RewriteKind = b.kind === "sms" ? "sms" : "email";
    const mode: RewriteMode = b.mode === "translate" ? "translate" : "improve";
    const text = await rewriteMessage(ctx, { text: String(b.text ?? ""), kind, mode, language: b.language });
    return NextResponse.json({ text });
  } catch (e) {
    if (e instanceof RewriteError) return NextResponse.json({ error: e.message }, { status: e.status });
    return aiError("POST /api/ai/rewrite", e);
  }
}
