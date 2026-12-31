import { Inngest } from "inngest";

// Create an Inngest client
export const inngest = new Inngest({ id: "warranty-care-portal", eventKey: process.env.INNGEST_EVENT_KEY || "local" });

// INNGEST_SLOW_JOBS=1 (staging) runs these hourly to stay inside the free plan.
export const everyMinutes = (minutes) =>
  process.env.INNGEST_SLOW_JOBS === "1" ? "0 * * * *" : `*/${minutes} * * * *`;
