/** The sales agent's scores on a lead, worked out by server/src/lib/lead-qualification.js. */
export type Qualification = {
  readiness: number;
  confidence: number;
  salespersonFlag: boolean;
  reason: string | null;
  collected: string[];
  unknown: string[];
};

export const FLAG_HINT = "Readiness is 8 or higher and confidence is 60% or higher.";
