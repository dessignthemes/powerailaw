"use client";

// Small pieces shared by the client / contact card editor and its sections.

export function Heading({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 mt-7 mb-3 first:mt-0">
      <span className="text-[12px] font-semibold uppercase tracking-wide text-muted whitespace-nowrap">{children}</span>
      <span className="h-px bg-line flex-1" />
    </div>
  );
}

export function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`grid grid-cols-[130px_1fr] items-center gap-3 min-w-0 ${wide ? "@3xl:col-span-2" : ""}`}>
      <span className="text-[13.5px] text-muted">{label}</span>
      {children}
    </label>
  );
}

export const input = "w-full border border-line rounded-lg px-3 py-2 text-[14px] bg-white outline-none focus:border-ink placeholder:text-muted/70";
export const smallSelect = "border border-line rounded-lg px-2.5 py-2 text-[13.5px] bg-white outline-none focus:border-ink";

export async function readJson(res: Response) {
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d?.error ?? `Request failed (${res.status})`), { code: d?.code });
  return d;
}
