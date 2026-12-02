// Time from activities: the kinds of billable activity and LawPower's standard
// times (minutes, in tenths of an hour). The firm can change them (Activities →
// Standard times). Shared by the server and the matter's Activities tab.

export type BillableKind = "email" | "document" | "revision" | "task" | "step" | "taskCreated";

export const BILLABLE_KINDS: { kind: BillableKind; label: string; hint: string; minutes: number }[] = [
  { kind: "email", label: "Email sent", hint: "An email sent from LawPower on the matter", minutes: 6 },
  { kind: "document", label: "Document added / reviewed", hint: "A document added to the matter (several added together count once)", minutes: 12 },
  { kind: "revision", label: "Document revised", hint: "A new version of a document saved", minutes: 12 },
  { kind: "task", label: "Task completed", hint: "A task on the matter marked done", minutes: 18 },
  { kind: "step", label: "Workflow step completed", hint: "A step ticked on the matter's workflow checklist", minutes: 6 },
  { kind: "taskCreated", label: "Task created", hint: "Usually not billed; set a time to suggest it", minutes: 0 },
];

export type ActivityTimes = Record<BillableKind, number>;

export const DEFAULT_TIMES: ActivityTimes = Object.fromEntries(BILLABLE_KINDS.map((k) => [k.kind, k.minutes])) as ActivityTimes;

export function cleanTimes(raw: unknown): ActivityTimes {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_TIMES };
  for (const k of BILLABLE_KINDS) {
    const v = Number(r[k.kind]);
    if (Number.isFinite(v) && v >= 0 && v <= 480) out[k.kind] = Math.round(v);
  }
  return out;
}

// 18 → "0.3 h"
export const hoursText = (minutes: number) => `${(Math.round((minutes / 60) * 10) / 10).toFixed(1)} h`;

export type TimeSuggestion = {
  id: string;
  matterId: string;
  userId: string | null;
  activityKey: string;
  activityIds: string[];
  activityAt: string;
  kind: BillableKind;
  description: string;
  minutes: number;
  status: "pending" | "approved" | "dismissed";
  timeEntryId: string | null;
  canDecide: boolean;
};
