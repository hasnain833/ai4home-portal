export type Limits = { teamSeats: number | null; kbDocuments: number | null; nurturedLeads: number | null; homes?: number | null; activeLeads?: number | null; campaigns?: number | null; monthlyCreditsMicros: number; yearlyMonthlyCreditsMicros?: number; emailsPerDay?: number; smsSegmentsPerDay?: number; aiCallsPerDay?: number };

// Yearly plans give fewer credits a month than monthly ones.
export const creditsPerMonth = (limits: Limits, yearly: boolean) => (yearly && limits.yearlyMonthlyCreditsMicros) || limits.monthlyCreditsMicros;
