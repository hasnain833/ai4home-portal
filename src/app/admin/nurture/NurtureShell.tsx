"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Megaphone, Route } from "lucide-react";
import AutoNurtureWorkflow from "@/components/sales/AutoNurtureWorkflow";
import CampaignsView from "@/components/admin/CampaignsView";

const VIEWS = [
  { id: "nurture", label: "Nurture", icon: Route },
  { id: "campaigns", label: "Campaigns", icon: Megaphone },
] as const;

export default function NurtureShell() {
  const router = useRouter();
  const view = useSearchParams().get("view") === "campaigns" ? "campaigns" : "nurture";

  return (
    <div className="space-y-[22px]">
      <div>
        <div role="tablist" aria-label="Nurture or campaigns" className="inline-flex flex-wrap gap-0.5 rounded-xl bg-[#e3eff5] p-1 dark:bg-white/5">
          {VIEWS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => router.replace(id === "nurture" ? "/admin/nurture" : "/admin/nurture?view=campaigns", { scroll: false })}
            className={`flex items-center gap-[7px] rounded-[9px] px-[13px] py-[7px] text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] ${
              view === id ? "bg-card text-[#00729e] shadow-[0_1px_3px_rgba(14,36,56,.15)] dark:bg-white/10 dark:text-[#90e0ef]" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="h-[15px] w-[15px]" aria-hidden="true" /> {label}
          </button>
          ))}
        </div>
      </div>
      {view === "nurture" ? <AutoNurtureWorkflow variant="b2b" /> : <CampaignsView />}
    </div>
  );
}
