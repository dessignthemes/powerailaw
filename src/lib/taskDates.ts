import type { BoardTask } from "@/components/NewTaskModal";

export type DueRange = "today" | "week" | "nextweek" | "month";

// Due dates are stored as "YYYY-MM-DD" (from <input type="date">), so all
// comparisons use local calendar dates in that same format.
export function ymd(d: Date) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function rangeBounds(range: DueRange) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (today.getDay() + 6) % 7; // Monday = 0
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - dow);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  const todayStr = ymd(today);

  if (range === "today") return { start: todayStr, end: todayStr, includeOverdue: true, today: todayStr };
  if (range === "week") return { start: todayStr, end: ymd(weekEnd), includeOverdue: true, today: todayStr };
  if (range === "month") {
    // The whole calendar month (tasks from earlier this month count as overdue).
    const first = new Date(today.getFullYear(), today.getMonth(), 1);
    const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return { start: ymd(first), end: ymd(last), includeOverdue: true, today: todayStr };
  }

  const nextStart = new Date(weekStart);
  nextStart.setDate(weekStart.getDate() + 7);
  const nextEnd = new Date(nextStart);
  nextEnd.setDate(nextStart.getDate() + 6);
  return { start: ymd(nextStart), end: ymd(nextEnd), includeOverdue: false, today: todayStr };
}

// Snoozed: a follow-up date still to come. Until then the task isn't due or
// overdue anywhere (it's off the daily email too).
export function isSnoozed(t: BoardTask) {
  return t.status !== "done" && !!t.followUpDate && t.followUpDate > ymd(new Date());
}

// Its follow-up day has come (or passed): it counts as due today.
export function followUpDue(t: BoardTask) {
  return t.status !== "done" && !!t.followUpDate && t.followUpDate <= ymd(new Date());
}

// Open (not done) tasks due in the range. "today" and "week" also include
// anything overdue, since that still needs doing, and follow-ups that are due.
export function isDueIn(t: BoardTask, range: DueRange) {
  if (t.status === "done" || isSnoozed(t)) return false;
  const b = rangeBounds(range);
  if (b.includeOverdue && followUpDue(t)) return true;
  if (!t.dueDate) return false;
  return (t.dueDate >= b.start && t.dueDate <= b.end) || (b.includeOverdue && t.dueDate < b.today);
}

export function isOverdue(t: BoardTask) {
  return t.status !== "done" && !isSnoozed(t) && !!t.dueDate && t.dueDate < ymd(new Date());
}
