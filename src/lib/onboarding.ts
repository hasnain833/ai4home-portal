// Pages call tourDone() after a setup action saves, so the onboarding tour
// advances only on success. Names: see the steps in OnboardingTour.tsx.
export const TOUR_EVENT = "onboarding:done";

export type TourAction =
  | "company-logo"
  | "company-info"
  | "kb-upload"
  | "widget-copied"
  | "homes-imported"
  | "outreach-saved";

export function tourDone(action: TourAction) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: action }));
}

/** Company.setupStep value for a finished or skipped tour. */
export const TOUR_DONE = 99;
