"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// Pages call tourDone() after a setup action saves, so the tour and checklist refresh at once.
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

/** Company.setupStep value for a skipped tour; 1 means the tour shows. */
export const TOUR_DONE = 99;

export type Workspace = "warranty" | "sales";
export type SetupItem = {
  id: string;
  workspace: Workspace;
  /** Main feature: part of the guided tour. Others are checklist extras. */
  essential?: boolean;
  title: string;
  text: string;
  path: string;
  /** CSS selector of the control the tour spotlights. */
  target?: string;
  feature?: string;
  /** Nothing to save: done when the user clicks Got it. */
  info?: boolean;
  /** The control to point at once the step's dialog is open. */
  inside?: { target: string; text: string };
};

export const SETUP_ITEMS: SetupItem[] = [
  { id: "brand", workspace: "warranty", essential: true, path: "/warranty/company", target: '[data-tour="company-logo"]', title: "Brand your portal", text: "Upload your logo, add your phone number and save. Homeowners see them in every email and in their portal." },
  { id: "train", workspace: "warranty", essential: true, path: "/warranty/knowledge-base", target: '[data-tour="kb-upload"]', feature: "warranty.knowledgeBase", title: "Train your AI on your warranty", text: "Upload your warranty document. The AI reads it, then ask it a question in AI Assistant to check its answer." },
  { id: "x-comm", workspace: "warranty", essential: true, path: "/warranty/communities", target: '[data-tour="community-name"]:placeholder-shown || [data-tour="community-add"]', title: "Add a community", text: "Type the community name, pick its type and click Add community." },
  { id: "homeowners", workspace: "warranty", essential: true, path: "/warranty/properties", target: '[data-tour="homes-csv"]', feature: "warranty.properties", title: "Import your homes and homeowners", text: "Upload a spreadsheet of homes with each homeowner's email. Each homeowner gets a welcome email to sign in to their portal." },
  { id: "tickets", workspace: "warranty", essential: true, path: "/warranty/tickets", target: '[data-tour="ticket-dispatch"]', title: "Handle a warranty ticket", text: "The AI sorts each request a homeowner sends. Open a ticket, check it and dispatch it to a trade." },
  { id: "embed", workspace: "warranty", essential: true, path: "/warranty/chat", target: '[data-tour="widget-embed"]', feature: "warranty.aiAgent", title: "Put the AI chat on your website", text: "Click Embed Widget and copy the code into your website. Homeowners can then ask questions and report issues there.", inside: { target: '[data-tour="widget-copy"]', text: "Click Copy Script, then paste it into your website before the closing </body> tag." } },
  { id: "x-trades", workspace: "warranty", path: "/warranty/trades", target: '[data-tour="trade-add"]', title: "Add your trades", text: "Click Add Trade, enter the contractor's name, email and trade, and save. Tickets can then be dispatched to them." },
  { id: "x-team", workspace: "warranty", path: "/warranty/team", target: '[data-tour="team-add"]', title: "Invite your team", text: "Click Add Staff Member, enter their name and email, and save. They get an email to sign in." },

  { id: "homes", workspace: "sales", essential: true, path: "/sales/homes", target: '[data-tour="homes-import"]', feature: "sales.homes", title: "Import your homes", text: "Upload a spreadsheet of homes for sale. The AI sales agent shows them to buyers and answers questions about them." },
  { id: "strain", workspace: "sales", essential: true, path: "/sales/knowledge-base", target: '[data-tour="skb-upload"]', title: "Train your sales AI", text: "Upload brochures, price sheets and floor plans. The AI answers buyers from them." },
  { id: "leads", workspace: "sales", essential: true, path: "/sales/leads", target: '[data-tour="leads-table"]', info: true, title: "See your AI qualify and book buyers", text: "When a buyer chats on your website, the AI answers, qualifies them and books a visit. Each lead lands here with the whole conversation." },
  { id: "cal", workspace: "sales", essential: true, path: "/sales/scheduling", target: '[data-tour="availability"]', title: "Set when buyers can book", text: "Open Availability Settings and set your visiting hours. The AI only books buyers into free times." },
  { id: "nurture", workspace: "sales", essential: true, path: "/sales/campaigns", target: '[data-tour="nurture-toggle"]', feature: "sales.nurture", title: "Switch on the 180-day nurture", text: "One switch. Every new lead gets a 6-month series of emails and texts until they book or reply." },
  { id: "x-scomm", workspace: "sales", path: "/sales/communities", target: '[data-tour="community-name"]:placeholder-shown || [data-tour="community-add"]', title: "Add a community", text: "Type the community name, pick its type and click Add community." },
  { id: "x-book", workspace: "sales", path: "/sales/settings", target: '[data-tour="booking-email"]:placeholder-shown || [data-tour="outreach-save"] || [data-tour="outreach-tab"]', title: "Choose where bookings go", text: "Open Outreach & Compliance, enter the email that gets new bookings, then click Save rules." },
  { id: "x-sf", workspace: "sales", path: "/sales/settings", target: '[data-tour="sf-connect"]', feature: "sales.salesforce", title: "Connect Salesforce", text: "Pick Live Salesforce or Test, click Connect with Salesforce and sign in. Leads and visits then sync to your CRM." },
  { id: "x-leads", workspace: "sales", path: "/sales/leads", target: '[data-tour="leads-import"]', title: "Import your leads", text: "Click Import CSV and upload a spreadsheet of buyers." },
  { id: "x-ann", workspace: "sales", path: "/sales/announcements", target: '[data-tour="ann-send"] || [data-tour="ann-create"]', feature: "sales.announcements", title: "Send an announcement", text: "Click Create Broadcast, write your message, choose who gets it and click Send broadcast now." },
  { id: "x-coach", workspace: "sales", path: "/sales/coach", target: '[data-tour="coach-start"]', feature: "sales.coach", info: true, title: "Practise with the Sales Coach", text: "Pick a scenario under Practise next to role-play a homebuyer conversation and get a score." },
];

export const tourVideo = (id: string) => `/tour/${id}.webm`;

// Browser-side marks: steps the server can't see (Got it, Do it later).
const read = (key: string): string[] => {
  try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch { return []; }
};
const add = (key: string, id: string) => localStorage.setItem(key, JSON.stringify([...new Set([...read(key), id])]));
export const SEEN = "tour:seen";
export const LATER = "tour:later";
export const laterIds = () => read(LATER);
export function markSeen(id: string) { add(SEEN, id); window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: id })); }
export function doLater(id: string) { add(LATER, id); window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: id })); }
/** "Resume setup": steps put off with Do it later come back. */
export const clearLater = () => localStorage.removeItem(LATER);
/** The admin ticks an item done by hand (or unticks it); saved for the whole company. */
export async function markDone(id: string, done: boolean) {
  await api.put(`/api/company/setup/${id}`, { done });
  window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: id }));
}
/** "Show me" on the checklist: the tour shows this step next. */
export function showStep(id: string) {
  localStorage.setItem(LATER, JSON.stringify(read(LATER).filter((x) => x !== id)));
  sessionStorage.setItem("tour:focus", id);
  window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: id }));
}
export const focusId = () => (typeof window === "undefined" ? null : sessionStorage.getItem("tour:focus"));

/** Done state of every setup item: real data from the server plus browser marks. */
export function useSetupStatus(enabled: boolean) {
  const [done, setDone] = useState<Record<string, boolean> | null>(null);
  const [manual, setManual] = useState<string[]>([]);
  const load = useCallback(() => {
    api.get<{ done: Record<string, boolean>; manual?: string[] }>("/api/company/setup")
      .then((r) => {
        const seen = Object.fromEntries(read(SEEN).map((id) => [id, true]));
        setDone({ ...r.done, ...seen });
        setManual(r.manual ?? []);
      })
      .catch((e) => console.warn("[Setup] Progress not loaded:", e));
  }, []);
  useEffect(() => {
    if (!enabled) return;
    load();
    const onEvent = (e: Event) => {
      if ((e as CustomEvent).detail === "widget-copied") add(SEEN, "embed");
      load();
    };
    window.addEventListener(TOUR_EVENT, onEvent);
    return () => window.removeEventListener(TOUR_EVENT, onEvent);
  }, [enabled, load]);
  // Show the tick at once; the server's answer follows.
  const mark = useCallback(async (id: string, next: boolean) => {
    setDone((d) => ({ ...d, [id]: next }));
    setManual((m) => (next ? [...m, id] : m.filter((x) => x !== id)));
    try { await markDone(id, next); } catch (e) { load(); throw e; }
  }, [load]);
  return { done, manual, mark, reload: load };
}
