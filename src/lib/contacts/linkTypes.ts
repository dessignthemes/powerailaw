// Kinds of links between two contacts. A row (A → B, type) reads "B is A's <type>";
// the same link is stored the other way round with the opposite type.
export type LinkType = "spouse" | "partner" | "parent" | "child" | "sibling" | "business_partner" | "assistant" | "assists" | "other";

export const LINK_TYPES: { type: LinkType; label: string }[] = [
  { type: "spouse", label: "Spouse" },
  { type: "partner", label: "Partner" },
  { type: "parent", label: "Parent" },
  { type: "child", label: "Child" },
  { type: "sibling", label: "Sibling" },
  { type: "business_partner", label: "Business partner" },
  { type: "assistant", label: "Assistant" },
  { type: "assists", label: "Works for (as assistant)" },
  { type: "other", label: "Other" },
];
export const LINK_LABEL = Object.fromEntries(LINK_TYPES.map((t) => [t.type, t.label])) as Record<LinkType, string>;
export const INVERSE: Record<LinkType, LinkType> = {
  spouse: "spouse",
  partner: "partner",
  parent: "child",
  child: "parent",
  sibling: "sibling",
  business_partner: "business_partner",
  assistant: "assists",
  assists: "assistant",
  other: "other",
};
export const isLinkType = (v: unknown): v is LinkType => typeof v === "string" && v in INVERSE;
