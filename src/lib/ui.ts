// Shared look for page buttons, so every section stays consistent.
// Top-right page buttons (e.g. "+ New template", "+ Add matter"): light blue pill, darker blue-grey on hover.
export const pageBtn =
  "bg-chip hover:bg-btn text-ink px-3.5 py-2 rounded-full text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors";
// Same button while its menu is open.
export const pageBtnOpen =
  "bg-btn text-ink px-3.5 py-2 rounded-full text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors";
// Dropdown menus: white panel with the grey-blue ring (same as the AI Templates "New template" menu).
export const menuPanel =
  "bg-white rounded-2xl shadow-[0_0_0_6px_#F3F2F0,0_0_0_7px_#E8E6E2] p-1.5";
export const menuItem = "w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] font-medium hover:bg-[#F3F2F0] transition-colors text-left";
// Widget frame (outer grey-blue) and its white inner panel.
export const frameOuter =
  "bg-[#F3F2F0] rounded-[22px] border border-[#E8E6E2] p-1.5 ";
export const frameInner = "bg-white rounded-2xl border border-[#E9E7E4] ";
export const frameTitle = "font-mono text-[11px] uppercase tracking-[0.12em] text-muted flex items-center gap-2";
// Trial (Nov 2026): the same buttons with a 1px border in the hover colour.
// Used on AI Templates, Client Intake, Matters and Contacts. If it stays, fold the border into pageBtn above.
export const pageBtnB = `${pageBtn} border border-btn`;
export const pageBtnOpenB = `${pageBtnOpen} border border-btn`;
// Small buttons inside rows/panels: same bordered look, smaller.
export const smallBtnB =
  "bg-chip hover:bg-btn border border-btn text-ink px-3 py-1.5 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50";
// Light rows inside white panels.
export const rowLight = "bg-[#F3F2F0] border border-[#EBEAE7] rounded-xl";
// A single white panel drawn with the widget frame around it (grey-blue ring), for blocks without a title.
export const framedPanel =
  "bg-white border border-[#E9E7E4] rounded-2xl m-[7px] shadow-[0_0_0_6px_#F3F2F0,0_0_0_7px_#E8E6E2]";
// Dropdown in the widget style: grey-blue frame with a small mono title, white panel inside.
export const popFrame =
  "bg-[#F3F2F0] border border-[#E8E6E2] rounded-[22px] p-1.5 ";
export const popTitle = "flex items-center justify-between gap-2 px-3 pt-2 pb-2.5 font-mono text-[11px] uppercase tracking-[0.12em] text-muted";
export const popInner = "bg-white border border-[#E9E7E4] rounded-2xl ";
export const popHeading = "px-2.5 pt-2.5 pb-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted";

// Coloured bubbles for kinds of contacts, the same everywhere:
// clients green, vendors blue, government red, companies yellow, trusts &
// estates pink, matters white, people purple.
export type ChipTone = "client" | "vendor" | "government" | "company" | "estate" | "matter" | "person" | "plain";
export const chipTone: Record<ChipTone, string> = {
  client: "bg-[#E8F6EE] border-[#B9D6B2] text-[#1F7A4D]",
  vendor: "bg-[#EAF0FB] border-[#C5D3EE] text-[#2D4F8A]",
  government: "bg-[#FDECEC] border-[#F3C2C2] text-[#B42318]",
  company: "bg-[#FFF8DB] border-[#EED98A] text-[#7A5D00]",
  estate: "bg-[#FCE8F2] border-[#F1C2DA] text-[#9D2C63]",
  matter: "bg-white border-[#E8E6E2] text-ink",
  person: "bg-[#F1ECFB] border-[#D9CCF2] text-[#5B3FA0]",
  plain: "bg-white border-[#E8E6E2] text-ink",
};
// The bubble for a contact's kind (Client, Company, Trust, Estate, Matter, Person)…
export function kindTone(kind: string): ChipTone {
  if (kind === "client") return "client";
  if (kind === "company") return "company";
  if (kind === "trust" || kind === "estate") return "estate";
  if (kind === "matter") return "matter";
  if (kind === "person") return "person";
  return "plain";
}
// …and for its group (Client, Vendor, Government).
export function groupTone(category: string | null | undefined): ChipTone {
  return category === "client" ? "client" : category === "vendor" ? "vendor" : category === "government" ? "government" : "plain";
}
