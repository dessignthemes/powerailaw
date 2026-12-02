import { NextResponse } from "next/server";
import { listContacts, createContact } from "@/lib/data/contacts";
import { contactError } from "./errors";

export const dynamic = "force-dynamic";

// GET (all contacts) or GET ?first=50 (just the most recent, for a quick first view).
export async function GET(request: Request) {
  try {
    const first = Number(new URL(request.url).searchParams.get("first"));
    return NextResponse.json(await listContacts(Number.isInteger(first) && first > 0 ? Math.min(first, 500) : undefined));
  } catch (error) {
    return contactError("GET /api/contacts", error);
  }
}

export async function POST(request: Request) {
  try {
    const contact = await createContact(await request.json());
    return NextResponse.json({ contact }, { status: 201 });
  } catch (error) {
    return contactError("POST /api/contacts", error);
  }
}
