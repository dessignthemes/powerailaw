"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";

// Links in LawPower's emails carry who they're for (?for=donna@firm.com). Opened
// in a browser signed in as someone else (a shared computer, say), this says so
// and offers to sign in as the right person, coming back to the same page.
function Check() {
  const params = useSearchParams();
  const { meEmail } = useWorkspaceData();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const forEmail = (params.get("for") ?? "").trim().toLowerCase();
  const me = (meEmail ?? "").toLowerCase();
  if (!forEmail || !me || forEmail === me || dismissed === forEmail) return null;

  async function switchAccount() {
    const url = new URL(window.location.href);
    document.cookie = `post_auth_next=${encodeURIComponent(url.pathname + url.search)}; path=/; max-age=900; samesite=lax`;
    await createClient().auth.signOut();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full navigation so the sign-in starts clean
    window.location.href = "/login";
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 px-4">
      <div role="dialog" aria-label="Wrong account" className="bg-cream rounded-3xl w-full max-w-[440px] p-7 text-center">
        <UserRound size={24} strokeWidth={1.5} className="mx-auto mb-3 text-muted" />
        <h2 className="text-[19px] font-semibold mb-2">This link is for someone else</h2>
        <p className="text-[14px] text-muted mb-6">
          It was sent to <span className="text-ink font-medium">{forEmail}</span>, but LawPower in this browser is signed in as{" "}
          <span className="text-ink font-medium">{meEmail}</span>. Sign in as {forEmail} to open it (pick that account when Microsoft or Google asks).
        </p>
        <button onClick={() => void switchAccount()} className="w-full bg-btn text-ink py-3 rounded-full text-[14.5px] font-medium hover:bg-btn-hover mb-2">
          Sign in as {forEmail}
        </button>
        <button onClick={() => setDismissed(forEmail)} className="w-full py-2.5 rounded-full text-[13.5px] text-muted hover:text-ink">
          Stay signed in as {meEmail}
        </button>
      </div>
    </div>
  );
}

export default function AccountCheck() {
  return (
    <Suspense fallback={null}>
      <Check />
    </Suspense>
  );
}
