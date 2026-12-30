/** Shared by the trade portal pages. */

export interface TradeJob {
  id: string;
  ref: string;
  issueType: string;
  ticketType: string | null;
  description: string | null;
  priority: string;
  isEmergency: boolean;
  status: "DISPATCHED" | "RESOLVED";
  dispatchNotes: string | null;
  workDoneAt: string | null;
  workDoneNotes: string | null;
  createdAt: string;
  companyName: string | null;
  companyPhone: string | null;
  address: string | null;
  homeowner: { name: string | null; phone: string | null; email: string | null };
  nextVisit: { scheduledAt: string; durationMinutes: number } | null;
}

export const formatVisit = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Where the job stands, from the trade's side. */
export function jobStage(job: TradeJob) {
  if (job.status === "RESOLVED") return { label: "Closed", className: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground" };
  if (job.workDoneAt) return { label: "Done, awaiting sign-off", className: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300" };
  if (job.nextVisit) return { label: "Visit booked", className: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]" };
  return { label: "Waiting for homeowner to book", className: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300" };
}
