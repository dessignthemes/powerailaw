"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, LayoutList, Settings } from "lucide-react";
import HeaderActions from "@/components/layout/HeaderActions";

// AI Accountant's own sections, in the top bar: the books, the Accounting menu
// (every action in one place) and Settings.
const LINKS = [
  { href: "/dashboard/ai-accountant", label: "Books", icon: BookOpen, exact: true },
  { href: "/dashboard/ai-accountant/menu", label: "Accounting menu", icon: LayoutList },
  { href: "/dashboard/ai-accountant/settings", label: "Settings", icon: Settings },
];

export default function AiAccountantLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <>
      <HeaderActions>
        <nav className="inline-flex bg-chip rounded-full p-1" aria-label="AI Accountant">
          {LINKS.map((l) => {
            const on = l.exact ? path === l.href : path.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors ${on ? "bg-white text-ink" : "text-muted hover:text-ink"}`}
              >
                <l.icon size={13} strokeWidth={1.75} /> {l.label}
              </Link>
            );
          })}
        </nav>
      </HeaderActions>
      {children}
    </>
  );
}
